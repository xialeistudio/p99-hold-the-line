import type { Mechanic } from '../mechanic';
import { TICK_SEC } from '../sim';
import { degrade } from './calls';

/**
 * Load shedding and graceful degradation.
 * - Rate limiter (params.limiter): admits at most config `limitQps` requests per second (token
 *   bucket with a short burst) and rejects the rest right away (`rate-limited`), before they use
 *   any capacity downstream. With config `priority`, traffic flagged params.low (browsing,
 *   recommendations) is shed first: it only gets what the important traffic leaves of the limit.
 * - Degradation switch (config `degrade` on a caller): requests whose traffic type marks its next
 *   stage as optional (params.optionalStage) skip that stage and get a reduced answer
 *   (`degraded`) instead of calling the dependency.
 */
interface LimiterState {
  tokens: number;
  /** Smoothed arrival rate of important (not low-priority) traffic, req/s. */
  hi: number;
  hiTick: number;
  /** Admissions left this tick for low-priority traffic. */
  lowQuota: number;
  rejected: number;
}

const BURST_SEC = 0.3;

function limiterState(node: { ext: Record<string, unknown> }): LimiterState {
  let st = node.ext.shed as LimiterState | undefined;
  if (!st) {
    st = { tokens: 0, hi: 0, hiTick: 0, lowQuota: 0, rejected: 0 };
    node.ext.shed = st;
  }
  return st;
}

const limitOf = (node: { config: Record<string, unknown> }): number => (typeof node.config.limitQps === 'number' ? node.config.limitQps : 1e9);

export const shed: Mechanic = {
  id: 'shed',
  causes: ['rate-limited'],
  causeWeights: { 'rate-limited': 0.1 },
  timelineKinds: ['shed-start'],
  onWaveStart(sim) {
    for (const n of sim.state.nodes) delete n.ext.shed;
  },
  beforeServe(sim, node) {
    if (sim.comp(node).params?.limiter !== true) return;
    const st = limiterState(node);
    const limit = limitOf(node);
    st.hi = st.hi * 0.8 + (st.hiTick / TICK_SEC) * 0.2;
    st.hiTick = 0;
    st.tokens = Math.min(limit * BURST_SEC, st.tokens + limit * TICK_SEC);
    st.lowQuota = Math.max(0, limit - st.hi) * TICK_SEC;
  },
  onArrive(sim, node, b) {
    if (sim.comp(node).params?.limiter !== true || b.meta?.background === true) return undefined;
    const st = limiterState(node);
    const tr = sim.content.traffic[b.type]!;
    const low = tr.params?.low === true;
    if (!low) st.hiTick += b.count;
    // Before the first refill the bucket starts full.
    if (sim.state.waveTick <= 1) st.tokens = limitOf(node) * BURST_SEC;
    let room = st.tokens;
    // Low priority may only use what important traffic leaves, wherever it arrives in the tick.
    if (low && node.config.priority === true) room = Math.max(0, Math.min(room - st.hi * TICK_SEC * 1.3, st.lowQuota));
    const admit = Math.max(0, Math.min(b.count, room));
    st.tokens -= admit;
    if (low) st.lowQuota = Math.max(0, st.lowQuota - admit);
    if (admit < b.count - 1e-9) {
      st.rejected += b.count - admit;
      sim.bad(node.id, b.count - admit, 'rate-limited', { ...b, count: b.count - admit });
      if (st.rejected > 20) {
        st.rejected = -1e9;
        sim.timeline('shed-start', node.id, undefined, Math.round(limitOf(node)));
      }
    }
    if (admit <= 1e-9) return null;
    return admit < b.count ? { ...b, count: admit } : undefined;
  },
  onServed(sim, node, b) {
    if (node.config.degrade !== true) return undefined;
    const tr = sim.content.traffic[b.type]!;
    const opt = tr.params?.optionalStage;
    if (typeof opt !== 'string' || tr.stages[b.stage] !== opt || b.meta?.background === true) return undefined;
    degrade(sim, node, b, b.count);
    return [];
  },
  inspect(sim, node) {
    if (sim.comp(node).params?.limiter !== true || sim.state.phase !== 'wave') return undefined;
    return [{ key: 'inspect.limiter', params: { limit: Math.round(limitOf(node)) } }];
  },
  nodeInfo(sim, node) {
    if (sim.comp(node).params?.limiter !== true) return undefined;
    return { key: 'info.limiter', params: { limit: Math.round(limitOf(node)) } };
  },
};
