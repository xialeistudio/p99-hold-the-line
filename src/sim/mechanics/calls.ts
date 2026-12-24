import type { Mechanic } from '../mechanic';
import { TICK_SEC, type Sim } from '../sim';
import type { Batch, NodeState } from '../types';
import { noteFresh } from './retry';
import { below, capDelay, effectiveTimeout, isCaller, propagates } from './stay';

/**
 * Call sites. A caller component (params.caller) makes a downstream call for every request that
 * still has stages left, once it has served it:
 * - timeout (config `timeoutMs`): calls slower than the timeout fail fast (`deadline-exceeded`)
 *   and free the worker. Without `propagateDeadline` the abandoned call keeps running downstream
 *   (wasted work, a background batch); with it the remaining end-to-end budget caps the timeout
 *   and the call is cancelled.
 * - circuit breaker (config `breaker`): tracks the share of failed calls; above 50% it opens and
 *   fails calls fast (`circuit-open`) for a few seconds, then lets a small probe through (half-open).
 * - fallback (config `fallback`): a failed or skipped call is answered with a degraded default
 *   (`degraded`, a small budget cost and half the income) instead of an error.
 * Retried calls (meta.rt) re-enter here, see retry.ts.
 */
interface Breaker {
  state: 'closed' | 'open' | 'half';
  /** Decayed call and failure counts (window of a few seconds). */
  calls: number;
  fails: number;
  openUntil: number;
  probes: number;
  probeFails: number;
}

interface CallsState {
  brk: Breaker;
  /** Timeline markers already emitted this wave. */
  seen: Record<string, true>;
  /** Failed calls (timeout or fast-fail) in the last second, for the inspector. */
  failTick: number;
  failRate: number;
}

const DECAY = 0.7;
const MIN_VOLUME = 5;
const FAIL_THRESHOLD = 0.5;
const OPEN_SEC = 5;
const PROBE_SHARE = 0.05;
const PROBE_MIN = 3;
const DEGRADED_INCOME = 0.5;

function state(node: NodeState): CallsState {
  let st = node.ext.calls as CallsState | undefined;
  if (!st) {
    st = { brk: { state: 'closed', calls: 0, fails: 0, openUntil: 0, probes: 0, probeFails: 0 }, seen: {}, failTick: 0, failRate: 0 };
    node.ext.calls = st;
  }
  return st;
}

function once(sim: Sim, node: NodeState, kind: string, value?: number): void {
  const st = state(node);
  if (st.seen[kind]) return;
  st.seen[kind] = true;
  sim.timeline(kind, node.id, undefined, value);
}

/** Answer `count` requests with a degraded default instead of failing them. */
export function degrade(sim: Sim, node: NodeState, b: Batch, count: number): void {
  if (count <= 1e-12) return;
  sim.bad(node.id, count, 'degraded');
  sim.earn(count * sim.content.traffic[b.type]!.price * DEGRADED_INCOME);
  once(sim, node, 'degraded');
}

/**
 * The call a caller makes for a served batch. Returns the batches to route on (successful calls,
 * plus abandoned calls that keep running downstream as background work).
 */
export function issueCall(sim: Sim, node: NodeState, b: Batch): Batch[] {
  const tr = sim.content.traffic[b.type]!;
  const meta = { ...b.meta, cl: node.id, cs: b.stage };
  const st = state(node);
  const fresh = b.meta?.att === undefined;
  const fallback = node.config.fallback === true;
  const brkOn = node.config.breaker === true;
  const brk = st.brk;

  // Circuit breaker: calls skipped while open (all) or half-open (all but a probe).
  let attempt = b.count;
  let skipped = 0;
  if (brkOn && brk.state !== 'closed') {
    attempt = brk.state === 'open' ? 0 : b.count * PROBE_SHARE;
    skipped = b.count - attempt;
  }
  if (skipped > 0) {
    if (fallback) degrade(sim, node, b, skipped);
    else sim.bad(node.id, skipped, 'circuit-open', { ...b, count: skipped, meta });
    st.failTick += skipped;
  }
  if (attempt <= 1e-12) return [];

  // Timeout: the share of calls whose downstream time exceeds it.
  const spent = b.latencyMs + b.jitterMs;
  const timeout = effectiveTimeout(sim, node, tr, spent);
  const d = below(sim, node, tr, b.stage);
  const { fail } = capDelay(d, timeout);
  const failed = attempt * fail;
  const ok = attempt - failed;
  if (fresh) noteFresh(node, ok + failed);
  const out: Batch[] = [];
  if (ok > 1e-12) out.push({ ...b, count: ok, meta });
  if (failed > 1e-12) {
    st.failTick += failed;
    if (Number.isFinite(timeout)) once(sim, node, 'call-timeout', Math.round(timeout));
    if (fallback) degrade(sim, node, b, failed);
    else sim.bad(node.id, failed, 'deadline-exceeded', { ...b, count: failed, latencyMs: b.latencyMs + (Number.isFinite(timeout) ? timeout : 0), meta });
    // The caller gave up, but unless the deadline is propagated the dependency still does the work.
    if (!propagates(sim, node)) {
      out.push({ ...b, count: failed, latencyMs: 0, jitterMs: 0, hot: null, hotMs: 0, meta: { ...meta, background: true, zombie: true } });
    }
  }
  // Breaker bookkeeping.
  if (brkOn) {
    if (brk.state === 'half') {
      brk.probes += attempt;
      brk.probeFails += failed;
    } else {
      brk.calls += attempt;
      brk.fails += failed;
    }
  }
  return out;
}

export const calls: Mechanic = {
  id: 'calls',
  causes: ['deadline-exceeded', 'circuit-open', 'degraded'],
  causeWeights: { degraded: 0.03 },
  nonErrorCauses: ['degraded'],
  timelineKinds: ['call-timeout', 'breaker-open', 'breaker-close', 'degraded'],
  onWaveStart(sim) {
    for (const n of sim.state.nodes) delete n.ext.calls;
  },
  beforeServe(sim, node) {
    if (!isCaller(sim, node)) return;
    const st = state(node);
    st.failRate = st.failRate * 0.8 + (st.failTick / TICK_SEC) * 0.2;
    st.failTick = 0;
    if (node.config.breaker !== true) return;
    const b = st.brk;
    const tick = sim.state.tick;
    if (b.state === 'closed') {
      b.calls *= DECAY;
      b.fails *= DECAY;
      if (b.calls >= MIN_VOLUME && b.fails / b.calls >= FAIL_THRESHOLD) {
        b.state = 'open';
        b.openUntil = tick + Math.round(OPEN_SEC / TICK_SEC);
        sim.timeline('breaker-open', node.id);
      }
    } else if (b.state === 'open') {
      if (tick >= b.openUntil) {
        b.state = 'half';
        b.probes = 0;
        b.probeFails = 0;
      }
    } else if (b.probes >= PROBE_MIN) {
      if (b.probeFails / b.probes < FAIL_THRESHOLD) {
        b.state = 'closed';
        b.calls = 0;
        b.fails = 0;
        sim.timeline('breaker-close', node.id);
      } else {
        b.state = 'open';
        b.openUntil = tick + Math.round(OPEN_SEC / TICK_SEC);
      }
      b.probes = 0;
      b.probeFails = 0;
    }
  },
  onServed(sim, node, b) {
    if (!isCaller(sim, node)) return undefined;
    const tr = sim.content.traffic[b.type]!;
    if (b.stage >= tr.stages.length || b.meta?.background === true) return undefined;
    return issueCall(sim, node, b);
  },
  onArrive(sim, node, b) {
    // A retried call re-enters the caller, skips its queue and is issued again.
    if (b.meta?.rt === true && isCaller(sim, node)) {
      const { rt: _rt, ...meta } = b.meta;
      for (const nb of issueCall(sim, node, { ...b, meta })) sim.route(node, nb);
      return null;
    }
    // Abandoned calls (zombies) never get a user-visible failure of their own: drop them when full.
    if (b.meta?.zombie === true) {
      const room = Math.max(0, sim.queueLimit(node) - node.queued);
      const wait = (node.queued / Math.max(1e-9, sim.capacity(node))) * 1000;
      if (room <= 1e-9 || wait + sim.serviceMs(node) > sim.content.traffic[b.type]!.timeoutMs) return null;
      return b.count > room ? { ...b, count: room } : undefined;
    }
    return undefined;
  },
  inspect(sim, node) {
    if (!isCaller(sim, node)) return undefined;
    const out = [];
    const st = state(node);
    if (node.config.breaker === true) out.push({ key: `inspect.breaker.${st.brk.state}` });
    return out;
  },
  nodeInfo(sim, node) {
    if (!isCaller(sim, node) || sim.state.phase !== 'wave' || node.config.breaker !== true) return undefined;
    const s = state(node).brk.state;
    return s === 'closed' ? undefined : { key: `info.breaker.${s}` };
  },
};
