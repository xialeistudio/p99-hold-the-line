import type { Mechanic } from '../mechanic';
import type { Sim } from '../sim';
import { TICK_SEC } from '../sim';
import type { Batch, Label, NodeState } from '../types';
import { roleOf } from './queue';

/**
 * Timeouts for reserved resources (chapter 3, DELAY QUEUE).
 *
 * A traffic type with `params.ttlSec` (and `params.closeType`) reserves something when its 'data'
 * stage commits (stock held for an unpaid order). After the TTL a close job must release it:
 * - no scheduler at all: the reservation leaks ('stock-leak');
 * - delay queue (role 'delay-queue'): every reservation is fired exactly at its deadline;
 * - scheduled scan (role 'cron-scan', config `scanIntervalSec`): every interval the job scans the
 *   table of ALL pending reservations (load on the database grows with the pending count) and
 *   closes the expired ones.
 * A reservation released more than level param `slackSec` after its deadline is a 'late-release'.
 * Close and scan jobs are background batches that enter through the scheduler node, so its capacity
 * limits how fast it can work, and their load lands on the node it is linked to (the database).
 * The scan cost is `params.scanCost` database requests per pending row.
 */

interface Pending {
  exp: number;
  count: number;
  closeType: string;
  /** Node that committed the reservation (blamed when it leaks). */
  node: string;
}

export interface TimerState {
  pend: Pending[];
  nextScan: number;
  closed: number;
  fired: number;
  scans: number;
}

export function timerState(sim: Sim): TimerState {
  let s = sim.state.ext.timers as TimerState | undefined;
  if (!s) {
    s = { pend: [], nextScan: 0, closed: 0, fired: 0, scans: 0 };
    sim.state.ext.timers = s;
  }
  return s;
}

const job = (type: string, count: number, meta: Record<string, number>): Batch => ({
  type,
  count,
  stage: 0,
  latencyMs: 0,
  jitterMs: 0,
  hot: null,
  hotMs: 0,
  meta: { background: true, ...meta },
});

function schedulerOf(sim: Sim, role: string): NodeState | undefined {
  return sim.state.nodes.find((n) => roleOf(sim, n) === role && !n.down);
}

export const timers: Mechanic = {
  id: 'timers',
  causes: ['stock-leak', 'late-release'],
  timelineKinds: ['scan'],

  onWaveStart(sim) {
    sim.state.ext.timers = undefined;
    timerState(sim);
  },

  onServed(sim, node, b, stageId) {
    if (stageId !== 'data' || b.meta?.background === true) return undefined;
    const p = sim.content.traffic[b.type]?.params;
    if (typeof p?.ttlSec !== 'number' || typeof p.closeType !== 'string') return undefined;
    const exp = sim.state.tick + Math.round(p.ttlSec / TICK_SEC);
    const s = timerState(sim);
    const last = s.pend[s.pend.length - 1];
    if (last && last.exp === exp && last.node === node.id) last.count += b.count;
    else s.pend.push({ exp, count: b.count, closeType: p.closeType, node: node.id });
    return undefined;
  },

  postTick(sim) {
    const s = timerState(sim);
    const now = sim.state.tick;
    const dq = schedulerOf(sim, 'delay-queue');
    const cron = schedulerOf(sim, 'cron-scan');
    if (dq) {
      // The delay queue fires each deadline on time; its own capacity is the only limit.
      const due = s.pend.filter((p) => p.exp <= now);
      if (due.length) {
        s.pend = s.pend.filter((p) => p.exp > now);
        for (const p of due) {
          s.fired += p.count;
          sim.arrive(dq, job(p.closeType, p.count, { close: 1, due: p.exp }));
        }
      }
    } else if (!cron) {
      const due = s.pend.filter((p) => p.exp <= now);
      if (due.length) {
        s.pend = s.pend.filter((p) => p.exp > now);
        for (const p of due) sim.bad(p.node, p.count, 'stock-leak');
      }
    }
    if (cron && !dq && now >= s.nextScan) {
      const interval = Math.max(1, Math.round(Number(cron.config.scanIntervalSec ?? 5) / TICK_SEC));
      s.nextScan = now + interval;
      let rows = 0;
      for (const p of s.pend) rows += p.count;
      const scanCost = Number(sim.comp(cron).params?.scanCost ?? 0.3);
      if (rows > 0) {
        s.scans++;
        sim.timeline('scan', cron.id, undefined, Math.round(rows));
        sim.arrive(cron, job('scan', rows * scanCost, { scan: 1 }));
      }
      const due = s.pend.filter((p) => p.exp <= now);
      if (due.length) {
        s.pend = s.pend.filter((p) => p.exp > now);
        for (const p of due) {
          s.fired += p.count;
          sim.arrive(cron, job(p.closeType, p.count, { close: 1, due: p.exp }));
        }
      }
    }
  },

  onComplete(sim, node, b) {
    if (b.meta?.background !== true || b.meta.close !== 1) return;
    timerState(sim).closed += b.count;
    // The reservation is released when the close job commits: later than the allowed slack is a late release.
    const late = (sim.state.tick - Number(b.meta.due ?? sim.state.tick)) * TICK_SEC;
    if (late > Number(sim.level.params?.slackSec ?? 3)) sim.bad(node.id, b.count, 'late-release');
  },

  nodeInfo(sim, node): Label | undefined {
    const role = roleOf(sim, node);
    if (role !== 'delay-queue' && role !== 'cron-scan') return undefined;
    let n = 0;
    for (const p of timerState(sim).pend) n += p.count;
    return { key: 'info.timers', params: { n: Math.round(n) } };
  },
};
