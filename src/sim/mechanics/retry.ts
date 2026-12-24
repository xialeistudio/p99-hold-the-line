import type { Mechanic } from '../mechanic';
import { TICK_SEC } from '../sim';
import type { Batch, NodeState } from '../types';

/**
 * Client-side retries. A caller component with config `retries` > 0 re-sends failed downstream
 * calls (503 from a full dependency queue, call timeouts, connection errors):
 * - Backoff is always exponential with full jitter, like mature client libraries: a retry waits a
 *   random time in [0, min(cap, base * 2^attempt)], split over a few chunks so the retries spread.
 *   Backoff only spreads retries in time; it does not bound how much load they add.
 * - `retryBudget`: retries are limited to 10% of the fresh calls (a token bucket).
 * Retried requests re-enter the caller (meta.rt) and are sent on again, so they show up in the
 * link flow and in the dependency's arrival rate: retries amplify load.
 * A request that fails its last attempt is reported as `retry-exhausted` at the caller.
 */
interface RetryState {
  tokens: number;
  /** Retries issued this tick (req). */
  tick: number;
  /** Smoothed retries per second. */
  rate: number;
  /** Smoothed fresh calls per second. */
  fresh: number;
  freshTick: number;
  warned: boolean;
}

const RETRYABLE = new Set(['deadline-exceeded', 'queue-full', 'node-down', 'dependency-error']);
const BUDGET_RATIO = 0.1;
const BUDGET_CAP = 30;
const BACKOFF_BASE_SEC = 0.2;
const BACKOFF_CAP_SEC = 3;
const JITTER_CHUNKS = 4;

export function retryState(node: NodeState): RetryState {
  let st = node.ext.retry as RetryState | undefined;
  if (!st) {
    st = { tokens: 5, tick: 0, rate: 0, fresh: 0, freshTick: 0, warned: false };
    node.ext.retry = st;
  }
  return st;
}

/** Record fresh (first-attempt) calls leaving a caller: they fill the retry budget. */
export function noteFresh(node: NodeState, count: number): void {
  if (typeof node.config.retries !== 'number' || node.config.retries <= 0) return;
  const st = retryState(node);
  st.freshTick += count;
  st.tokens = Math.min(BUDGET_CAP, st.tokens + count * BUDGET_RATIO);
}

export const retry: Mechanic = {
  id: 'retry',
  causes: ['retry-exhausted', 'slow-retry'],
  slowCauses: ['slow-retry'],
  timelineKinds: ['retry-amp'],
  onWaveStart(sim) {
    for (const n of sim.state.nodes) delete n.ext.retry;
  },
  beforeServe(sim, node) {
    if (typeof node.config.retries !== 'number') return;
    const st = retryState(node);
    st.rate = st.rate * 0.8 + (st.tick / TICK_SEC) * 0.2;
    st.fresh = st.fresh * 0.8 + (st.freshTick / TICK_SEC) * 0.2;
    st.tick = 0;
    st.freshTick = 0;
    if (!st.warned && st.fresh > 5 && st.rate > 0.3 * st.fresh) {
      st.warned = true;
      sim.timeline('retry-amp', node.id, undefined, Math.round(((st.fresh + st.rate) / st.fresh) * 100));
    }
  },
  interceptBad(sim, nodeId, count, cause, b: Batch) {
    const cl = b.meta?.cl;
    if (typeof cl !== 'string' || b.meta?.background === true || !RETRYABLE.has(cause)) return 0;
    const caller = sim.node(cl);
    const max = caller?.config.retries;
    if (!caller || typeof max !== 'number' || max <= 0) return 0;
    const attempt = Number(b.meta?.att ?? 0);
    if (attempt >= max) {
      sim.bad(caller.id, count, 'retry-exhausted');
      return count;
    }
    const st = retryState(caller);
    let take = count;
    if (caller.config.retryBudget === true) take = Math.min(count, st.tokens);
    if (take <= 1e-9) return 0;
    st.tokens -= caller.config.retryBudget === true ? take : 0;
    st.tick += take;
    const ceil = Math.min(BACKOFF_CAP_SEC, BACKOFF_BASE_SEC * 2 ** attempt);
    // Only the first retry is split. Later ones are already spread out, and splitting them again
    // would multiply the number of batches by 4 per attempt (1024x at 5 retries).
    const chunks = attempt === 0 ? JITTER_CHUNKS : 1;
    for (let i = 0; i < chunks; i++) {
      const delaySec = sim.random() * ceil;
      const nb: Batch = {
        ...b,
        count: take / chunks,
        stage: Number(b.meta?.cs ?? b.stage),
        latencyMs: b.latencyMs + Math.max(TICK_SEC, delaySec) * 1000,
        meta: { ...b.meta, att: attempt + 1, rt: true },
      };
      sim.schedule(caller.id, nb, delaySec);
    }
    return take;
  },
  slowCauseOf(sim, nodeId, b) {
    if (Number(b.meta?.att ?? 0) < 1) return undefined;
    // On a busy node the queue is the reason; otherwise it is the failed attempt plus the backoff.
    const node = sim.node(nodeId);
    return node && node.arrivalRate < 0.8 * sim.capacity(node) ? 'slow-retry' : undefined;
  },
  inspect(sim, node) {
    if (typeof node.config.retries !== 'number' || node.config.retries <= 0 || sim.state.phase !== 'wave') return undefined;
    const st = retryState(node);
    return [{ key: 'inspect.retries', params: { v: Math.round(st.rate) } }];
  },
};
