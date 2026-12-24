import type { Mechanic } from '../mechanic';
import type { Sim } from '../sim';
import { TICK_SEC } from '../sim';
import type { Label, NodeState, VirtualLink } from '../types';

/**
 * Batch work next to online requests (chapter 7). Wave event 'batch-job' (params: `units`,
 * `deadline` in seconds after the start) hands work to the batch scheduler (`params.batchScheduler`);
 * one unit takes the computing power of one online request.
 * - With a dedicated batch cluster (`params.batchPool`) the work runs there and nowhere else.
 * - Otherwise it runs on the shared clusters (`params.colocate`), by config `batchPolicy`:
 *   none = takes whatever it can (80% of the cluster), quota = at most `batchQuotaPct`,
 *   priority = only what online requests leave free, minus a safety margin; tasks that are pushed
 *   out lose some work and have to redo it.
 * Batch work never enters a request queue: it takes capacity away (capacity hook). Work left at the
 * deadline is reported as batch-overdue. All of it is measured in units per second.
 */
interface Job {
  left: number;
  total: number;
  deadlineTick: number;
}
interface PoolState {
  /** Units per second running here now. */
  batch: number;
  /** Recent peak of online arrivals: rises at once, falls slowly. */
  online: number;
  /** Recent batch share of the cluster (0..1), for blaming slow requests. */
  share: number;
}

const GREEDY = 0.8;
const MARGIN = 0.15;
/** One bad request per this many unfinished units. */
const UNITS_PER_BAD = 4;
/** Part of a pushed-out second of work that has to be done again. */
const REDO = 0.1;
const BLAME_SHARE = 0.05;

const flag = (sim: Sim, n: NodeState, key: string): boolean => !!sim.comp(n).params?.[key];
const tierCap = (sim: Sim, n: NodeState): number => sim.comp(n).tiers[n.tier]!.capacity;
const jobs = (sim: Sim): Job[] => (sim.state.ext.batchJobs ??= []) as Job[];
const pool = (n: NodeState): PoolState => (n.ext.colocation ??= { batch: 0, online: 0, share: 0 } satisfies PoolState) as PoolState;
const scheduler = (sim: Sim): NodeState | undefined => sim.state.nodes.find((n) => flag(sim, n, 'batchScheduler'));

/** Batch work the cluster would run now if there is enough of it. */
function allowance(sim: Sim, n: NodeState): number {
  const cap = tierCap(sim, n);
  switch (n.config.batchPolicy) {
    case 'quota':
      return (cap * Number(n.config.batchQuotaPct ?? 30)) / 100;
    case 'priority':
      return Math.max(0, cap * (1 - MARGIN) - pool(n).online - n.queued);
    default:
      return cap * GREEDY;
  }
}

function blamed(sim: Sim, nodeId: string): boolean {
  const n = sim.node(nodeId);
  return !!n && flag(sim, n, 'colocate') && ((n.ext.colocation as PoolState | undefined)?.share ?? 0) > BLAME_SHARE;
}

export const colocation: Mechanic = {
  id: 'colocation',
  causes: ['batch-interference', 'batch-interference-slow', 'batch-overdue'],
  slowCauses: ['batch-interference-slow'],
  timelineKinds: ['batch-start', 'batch-done'],
  eventKinds: ['batch-job'],

  onWaveStart(sim) {
    delete sim.state.ext.batchJobs;
    for (const n of sim.state.nodes) delete n.ext.colocation;
  },
  onWaveEnd(sim) {
    delete sim.state.ext.batchJobs;
    for (const n of sim.state.nodes) delete n.ext.colocation;
  },
  onEvent(sim, ev) {
    if (ev.kind !== 'batch-job') return false;
    const units = Number(ev.params?.units ?? 0);
    jobs(sim).push({ left: units, total: units, deadlineTick: sim.state.tick + Math.round(Number(ev.params?.deadline ?? 0) / TICK_SEC) });
    const at = scheduler(sim);
    if (at) sim.timeline('batch-start', at.id, undefined, units);
    return true;
  },

  preTick(sim) {
    const list = sim.state.ext.batchJobs as Job[] | undefined;
    const shared = sim.state.nodes.filter((n) => flag(sim, n, 'colocate'));
    for (const n of shared) {
      const p = pool(n);
      p.online = Math.max(n.arrivalRate, p.online * 0.95 + n.arrivalRate * 0.05);
    }
    if (!list) return;
    const at = scheduler(sim)?.id ?? shared[0]?.id ?? '';
    for (const j of list) {
      if (j.left > 0 && sim.state.tick >= j.deadlineTick) {
        sim.bad(at, j.left / UNITS_PER_BAD, 'batch-overdue');
        j.left = 0;
      }
    }
    const dedicated = sim.state.nodes.filter((n) => flag(sim, n, 'batchPool'));
    const runners = dedicated.length ? dedicated : shared;
    for (const n of [...dedicated, ...shared]) {
      const p = pool(n);
      const before = p.batch;
      const left = list.reduce((a, j) => a + j.left, 0);
      const can = !runners.includes(n) || n.down ? 0 : dedicated.length ? tierCap(sim, n) : allowance(sim, n);
      p.batch = Math.min(can, left / TICK_SEC);
      p.share = p.share * 0.9 + (p.batch / Math.max(1, tierCap(sim, n))) * 0.1;
      let done = p.batch * TICK_SEC;
      for (const j of list) {
        const x = Math.min(j.left, done);
        if (x <= 0) continue;
        j.left -= x;
        done -= x;
        if (j.left <= 1e-6) {
          j.left = 0;
          sim.timeline('batch-done', at, undefined, Math.round(j.total));
        }
      }
      // Tasks pushed off the cluster restart elsewhere or later and repeat part of their work.
      const pushed = n.config.batchPolicy === 'priority' ? Math.max(0, before - can) : 0;
      const open = list.find((j) => j.left > 0);
      if (pushed > 0 && open) open.left += pushed * REDO;
    }
  },

  capacity(sim, node) {
    const p = node.ext.colocation as PoolState | undefined;
    return p && p.batch > 0 && flag(sim, node, 'colocate') ? tierCap(sim, node) - p.batch : undefined;
  },
  slowCauseOf(sim, nodeId) {
    return blamed(sim, nodeId) ? 'batch-interference-slow' : undefined;
  },
  interceptBad(sim, nodeId, count, cause) {
    if ((cause !== 'queue-full' && cause !== 'timeout') || !blamed(sim, nodeId)) return 0;
    sim.bad(nodeId, count, 'batch-interference');
    return count;
  },

  virtualLinks(sim): VirtualLink[] | undefined {
    const from = scheduler(sim);
    if (!from || sim.state.phase !== 'wave') return undefined;
    return sim.state.nodes.flatMap((n) => {
      const batch = (n.ext.colocation as PoolState | undefined)?.batch ?? 0;
      return batch > 0 ? [{ from: from.id, to: n.id, labelKey: 'ch7.link.batch', flow: batch }] : [];
    });
  },
  nodeInfo(sim, node): Label | undefined {
    if (flag(sim, node, 'batchScheduler')) {
      const list = (sim.state.ext.batchJobs as Job[] | undefined)?.filter((j) => j.left > 0) ?? [];
      if (list.length === 0) return { key: 'ch7.info.batch-idle' };
      const left = list.reduce((a, j) => a + j.left, 0);
      const sec = Math.max(0, Math.min(...list.map((j) => j.deadlineTick - sim.state.tick)) * TICK_SEC);
      return { key: 'ch7.info.batch-left', params: { left: Math.round(left), sec: Math.ceil(sec) } };
    }
    if (!flag(sim, node, 'colocate') && !flag(sim, node, 'batchPool')) return undefined;
    const p = node.ext.colocation as PoolState | undefined;
    return p && p.batch > 0 ? { key: 'ch7.info.batch-share', params: { pct: Math.round((p.batch / tierCap(sim, node)) * 100) } } : undefined;
  },
};
