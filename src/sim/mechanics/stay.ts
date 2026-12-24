import { TICK_SEC, type Sim } from '../sim';
import type { NodeState, TrafficTypeDef } from '../types';
import { stageOnly } from './stageroute';

// Shared helpers for the stability mechanics (workers, calls, retry): estimating how long a
// request will stay downstream of a node. This is what makes slow dependencies hold workers.

/** A delay as a deterministic part plus the mean of an exponential tail, both in ms. */
export interface Delay {
  det: number;
  rnd: number;
}

const ZERO: Delay = { det: 0, rnd: 0 };
const MAX_DEPTH = 5;

/** Mean of min(D + X, T) and P(D + X > T) for D deterministic and X ~ Exp(mean rnd). */
export function capDelay(d: Delay, timeoutMs: number): { mean: number; fail: number } {
  if (!Number.isFinite(timeoutMs)) return { mean: d.det + d.rnd, fail: 0 };
  if (d.det >= timeoutMs) return { mean: Math.max(0, timeoutMs), fail: 1 };
  if (d.rnd <= 1e-9) return { mean: d.det, fail: 0 };
  const e = Math.exp(-(timeoutMs - d.det) / d.rnd);
  return { mean: d.det + d.rnd * (1 - e), fail: e };
}

/** Time a request currently spends at one node: service plus backlog plus random queueing. */
export function localDelay(sim: Sim, n: NodeState): Delay {
  const cap = sim.capacity(n);
  // Backlog beyond what this tick will serve (arrivals of the current tick are not yet served).
  const backlog = cap > 0 ? (Math.max(0, n.queued - cap * TICK_SEC) / cap) * 1000 : 0;
  return { det: sim.serviceMs(n) + backlog, rnd: Math.max(0, n.waitMs - backlog) };
}

/** Call timeout configured on a node (config `timeoutMs`), or Infinity when it has none. */
export function callTimeout(node: NodeState): number {
  const t = node.config.timeoutMs;
  return typeof t === 'number' ? t : Infinity;
}

/** Whether the node is a caller that gives up on slow downstream calls (has a timeout config). */
export function isCaller(sim: Sim, node: NodeState): boolean {
  return sim.comp(node).params?.caller === true;
}

/** Whether calls from this node carry the remaining deadline (config `propagateDeadline` or params.propagate). */
export function propagates(sim: Sim, node: NodeState): boolean {
  return node.config.propagateDeadline === true || sim.comp(node).params?.propagate === true;
}

/**
 * Effective timeout of a call made at `node` for a request that has already spent
 * `spentMs`: with deadline propagation the remaining end-to-end budget caps it.
 */
export function effectiveTimeout(sim: Sim, node: NodeState, tr: TrafficTypeDef, spentMs: number): number {
  const t = callTimeout(node);
  return propagates(sim, node) ? Math.min(t, Math.max(0, tr.timeoutMs - spentMs)) : t;
}

/** Share of downstream calls a circuit breaker on this node currently skips (open = 1, half-open = most). */
export function breakerSkip(node: NodeState): number {
  const c = node.ext.calls as { brk?: { state: string } } | undefined;
  const s = c?.brk?.state;
  return s === 'open' ? 1 : s === 'half' ? 0.95 : 0;
}

/** Index of the first stage of `tr` that `node` provides, or -1. */
export function stageIndex(sim: Sim, node: NodeState, tr: TrafficTypeDef): number {
  const provides = sim.comp(node).provides;
  return tr.stages.findIndex((s) => provides.includes(s));
}

/**
 * Expected time from leaving `node` until the request's remaining stages (from `stage` on) are
 * done downstream, averaged over the node's downstream links. Callers further down cap their own
 * subtree with their call timeout (the caller gives up and frees its worker).
 */
export function below(sim: Sim, node: NodeState, tr: TrafficTypeDef, stage: number, depth = 0): Delay {
  if (stage >= tr.stages.length || depth > MAX_DEPTH) return ZERO;
  let det = 0;
  let rnd = 0;
  let wsum = 0;
  const links = sim.outLinks(node.id);
  const flowSum = links.reduce((a, l) => a + l.flow, 0);
  for (const l of links) {
    const k = sim.node(l.to);
    if (!k || k.down) continue;
    const kd = sim.comp(k);
    const want = tr.stages[stage]!;
    let d: Delay | undefined;
    if (kd.provides.includes(want)) {
      d = through(sim, k, tr, stage + 1, depth, 1);
    } else if (kd.provides.length === 0) {
      const only = kd.cacheFor ?? stageOnly(kd.params);
      if (only !== undefined && only !== want) continue;
      const absent = tr.params?.cacheKey === 'absent';
      const miss = only === want && !absent ? 1 - (kd.tiers[k.tier]!.hitRatio ?? 0) : 1;
      d = through(sim, k, tr, stage, depth, miss);
    }
    if (!d) continue;
    const w = flowSum > 0 ? l.flow + 1e-3 : 1;
    det += d.det * w;
    rnd += d.rnd * w;
    wsum += w;
  }
  return wsum > 0 ? { det: det / wsum, rnd: rnd / wsum } : ZERO;
}

function through(sim: Sim, k: NodeState, tr: TrafficTypeDef, nextStage: number, depth: number, passShare: number): Delay {
  const here = localDelay(sim, k);
  let rest = below(sim, k, tr, nextStage, depth + 1);
  // A rate limiter turns away the excess at once: only the admitted share goes on to wait downstream.
  if (sim.comp(k).params?.limiter === true && typeof k.config.limitQps === 'number') {
    passShare *= Math.min(1, k.config.limitQps / Math.max(1e-9, k.arrivalRate));
  }
  if (isCaller(sim, k) && (rest.det > 0 || rest.rnd > 0)) {
    const c = capDelay(rest, effectiveTimeout(sim, k, tr, here.det + here.rnd));
    rest = { det: c.mean, rnd: 0 };
  }
  return { det: here.det + rest.det * passShare, rnd: here.rnd + rest.rnd * passShare };
}
