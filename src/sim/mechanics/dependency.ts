import type { Mechanic } from '../mechanic';
import { TICK_SEC } from '../sim';

/**
 * Dependency faults, as wave events on a target node (`target` is a node id or a component id):
 * - 'dependency-slow' (params.factor): the target's service time is multiplied for `duration`
 *   seconds. Workers are held for the service time, so the dependency also loses capacity
 *   (see workers.ts).
 * - 'dependency-errors' (params.pct): the target fails `pct` percent of arriving requests fast
 *   (5xx, `dependency-error`), the kind of failure a retry can mask.
 */
interface Fault {
  kind: 'slow' | 'errors';
  target: string;
  value: number;
  until: number;
}

function faults(sim: { state: { ext: Record<string, unknown> } }): Fault[] {
  const ext = sim.state.ext;
  return (ext.dep as Fault[] | undefined) ?? (ext.dep = [] as Fault[]);
}

const hits = (f: Fault, node: { id: string; component: string }) => f.target === node.id || f.target === node.component;

export const dependency: Mechanic = {
  id: 'dep',
  eventKinds: ['dependency-slow', 'dependency-errors'],
  causes: ['dependency-error'],
  timelineKinds: ['dep-slow', 'dep-errors', 'dep-recover'],
  onWaveStart(sim) {
    sim.state.ext.dep = [];
  },
  preTick(sim) {
    const list = faults(sim);
    for (let i = list.length - 1; i >= 0; i--) {
      if (sim.state.tick >= list[i]!.until) {
        const f = list.splice(i, 1)[0]!;
        sim.timeline('dep-recover', f.target);
      }
    }
  },
  onEvent(sim, ev) {
    if (ev.kind !== 'dependency-slow' && ev.kind !== 'dependency-errors') return false;
    const slow = ev.kind === 'dependency-slow';
    const value = Number(slow ? (ev.params?.factor ?? 5) : (ev.params?.pct ?? 10));
    const target = ev.target ?? '';
    faults(sim).push({ kind: slow ? 'slow' : 'errors', target, value, until: sim.state.tick + Math.round((ev.duration ?? 0) / TICK_SEC) });
    sim.timeline(slow ? 'dep-slow' : 'dep-errors', target, undefined, value);
    return true;
  },
  serviceMs(sim, node) {
    let f = 1;
    for (const x of faults(sim)) if (x.kind === 'slow' && hits(x, node)) f *= x.value;
    return f === 1 ? undefined : sim.comp(node).serviceMs * f;
  },
  onArrive(sim, node, b) {
    if (b.meta?.background === true) return undefined;
    let pct = 0;
    for (const x of faults(sim)) if (x.kind === 'errors' && hits(x, node)) pct = Math.max(pct, x.value);
    if (pct <= 0) return undefined;
    const failed = (b.count * pct) / 100;
    sim.bad(node.id, failed, 'dependency-error', { ...b, count: failed });
    return { ...b, count: b.count - failed };
  },
};
