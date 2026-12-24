import type { Mechanic } from '../mechanic';
import type { Batch } from '../types';

/** Harmonic number H(n): expected max of n iid exponential tails is mean × H(n) (Tail at Scale). */
export function harmonic(n: number): number {
  let h = 0;
  for (let i = 1; i <= Math.round(n); i++) h += 1 / i;
  return h;
}

/**
 * Fan-out: one request becomes `amp` parallel sub-requests (scatter-gather, feed pulls). The batch
 * carries `amp` × the requests so every downstream node sees the real load; whoever completes the
 * stage gathers them back with {@link deamp}. `fan` stays on the batch for blame / postmortems.
 */
export function amplified(b: Batch, amp: number, route?: string): Batch {
  const meta = { ...b.meta, amp, fan: amp, ampStage: b.stage, jit0: b.jitterMs, routed: 1, ...(route ? { route } : {}) };
  return { ...b, count: b.count * amp, meta };
}

/** Gather: back to one request, and the tail is the slowest of `amp` sub-requests. */
export function deamp(b: Batch): Batch {
  const amp = Number(b.meta?.amp ?? 1);
  if (!(amp > 1)) return b;
  const { amp: _a, ampStage: _s, jit0, ...meta } = b.meta!;
  // Only queueing met after the fan-out is a max over sub-requests; what came before is paid once.
  const before = Math.min(Number(jit0 ?? 0), b.jitterMs);
  return { ...b, count: b.count / amp, jitterMs: before + (b.jitterMs - before) * harmonic(amp), meta };
}

/** Nodes that complete a stage for an amplified batch gather its sub-requests (count / amp, tail × H(amp)). */
export const amplify: Mechanic = {
  id: 'amplify',
  onServed(sim, node, b, stageId) {
    if (!(Number(b.meta?.amp ?? 1) > 1) || stageId === undefined) return undefined;
    // Only the node that completes the stage the fan-out was made for gathers it.
    const stages = sim.content.traffic[b.type]?.stages ?? [];
    return sim.comp(node).provides.includes(stageId) && stages.indexOf(stageId) === Number(b.meta?.ampStage) ? [deamp(b)] : undefined;
  },
};
