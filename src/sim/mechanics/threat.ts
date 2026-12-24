import type { Mechanic } from '../mechanic';
import { isHostile, rateAt, TICK_SEC, type Sim } from '../sim';
import type { Batch, NodeState, Scalar } from '../types';

/**
 * Filtering unwanted traffic, and what happens where it is not filtered.
 *
 * Filters. Which share of a traffic type a filter flags is data on the type (never a dice roll):
 * - IP rate limiter (`params.ipLimiter`, config `ipLimitLevel`): drops traffic params
 *   `ipLoose` / `ipStrict` of a type.
 * - Risk gate (`params.riskGate`, config `riskThreshold` and `riskAction`): flags `risk<threshold>`
 *   of a type (linear in between). Flagged requests are blocked, or challenged: some people give up
 *   (`challenge-abandoned`) and some bots get through.
 * - Purchase limit (config `purchaseLimit`): drops `limited` of a type, and costs `purchaseLimitMs`
 *   (component params) per request for the lookup.
 * - Edge scrubbing (`params.scrubber`): drops volumetric floods (traffic `volumetric`).
 * A person dropped by the limiter or a block is a `false-positive`. A second filter of the same kind
 * judges a request the same way, so it only stops what its stricter setting flags in addition.
 *
 * Damage. A `scalper` type that completes bought an item a customer wanted (`scalped`). A
 * volumetric flood is absorbed by the first node that is no scrubber, after using its capacity.
 *
 * Level params `fairAdmit`: a node that gets more than it can serve admits the same share of every
 * request type, so the outcome does not depend on the order of streams in the level file. A
 * rate limiter first cuts all types of the same priority by the same share (`shed` would serve them
 * in arrival order).
 *
 * Attribution: while attack traffic is a large part of what reaches a node, requests lost there are
 * `ingress-saturated` (volumetric flood) or `attack-overload` (application-layer flood), and slow
 * ones `attack-slow`, instead of the generic causes. That includes requests a rate limiter turns away
 * because a flood uses up its limit: they are no deliberate, cheap rejections.
 */
interface Mix {
  /** Smoothed arrivals per tick: people, application-layer attack, volumetric flood. */
  user: number;
  app: number;
  vol: number;
  /** Smoothed arrivals per tick by priority (for a rate limiter). */
  hi: number;
  low: number;
}

interface ThreatState extends Mix {
  now: Mix;
  /** Attack requests stopped here: this tick, and smoothed per second. */
  blockedTick: number;
  blocked: number;
}

const ALPHA = 0.3;
/** Attack traffic above this share of a node's arrivals is the main reason for losses there. */
const ATTACK_SHARE = 0.4;
/** Streams above this rate get a timeline entry. */
const ATTACK_MIN_QPS = 10;
const CHALLENGE_ABANDON = 0.1;
const CHALLENGE_BOT_PASS = 0.1;

const zero = (): Mix => ({ user: 0, app: 0, vol: 0, hi: 0, low: 0 });

function state(n: NodeState): ThreatState {
  return (n.ext.threat ??= { ...zero(), now: zero(), blockedTick: 0, blocked: 0 }) as ThreatState;
}

const num = (v: Scalar | undefined, dflt = 0): number => (typeof v === 'number' ? v : dflt);

/** Share of a type the risk gate flags at `threshold`, linear between the levels given in params. */
export function flagged(params: Record<string, Scalar> | undefined, threshold: number): number {
  const points = Object.keys(params ?? {})
    .filter((k) => /^risk\d+$/.test(k))
    .map((k) => [Number(k.slice(4)), num(params![k])] as const)
    .sort((a, b) => a[0] - b[0]);
  return points.length ? rateAt(points, threshold) : 0;
}

/** Whether this level or node is any of this mechanic's business. */
const tracked = (sim: Sim) => sim.level.params?.fairAdmit === true;

/** Drop `count` of a batch at a filter: a stopped attack, or a person wrongly turned away. */
function drop(sim: Sim, node: NodeState, b: Batch, count: number, cause: string): void {
  if (count <= 0) return;
  if (isHostile(sim.content, b.type)) state(node).blockedTick += count;
  else sim.bad(node.id, count, cause, { ...b, count });
}

/**
 * Share of batch `b` stopped by a filter that flags `share` of its type and stops `rate` of those.
 * Filters of the same `kind` in a row flag the same requests: `meta` remembers the share already
 * judged and the share of the original requests that is left.
 */
function judge(b: Batch, kind: string, share: number, rate: number): { stop: number; meta: Record<string, Scalar> } {
  const left = num(b.meta?.[`${kind}Left`], 1);
  const seen = num(b.meta?.[`${kind}Seen`]);
  const stopped = Math.max(0, share - seen) * rate;
  return { stop: left > 1e-9 ? Math.min(1, stopped / left) : 0, meta: { ...b.meta, [`${kind}Seen`]: Math.max(seen, share), [`${kind}Left`]: Math.max(0, left - stopped) } };
}

function attack(node: NodeState | undefined): 'vol' | 'app' | undefined {
  const st = node?.ext.threat as ThreatState | undefined;
  if (!st) return undefined;
  const all = st.user + st.app + st.vol;
  if (all <= 1e-9 || (st.app + st.vol) / all < ATTACK_SHARE) return undefined;
  return st.vol >= st.app ? 'vol' : 'app';
}

export const threat: Mechanic = {
  id: 'threat',
  causes: ['scalped', 'false-positive', 'challenge-abandoned', 'ingress-saturated', 'attack-overload', 'attack-slow'],
  causeWeights: { scalped: 0.1 },
  slowCauses: ['attack-slow'],
  nonErrorCauses: ['scalped'],
  timelineKinds: ['attack-start'],
  onWaveStart(sim) {
    for (const n of sim.state.nodes) delete n.ext.threat;
  },
  preTick(sim) {
    // Announce each attack stream when it reaches most of its peak.
    const t = sim.state.waveTick * TICK_SEC;
    for (const s of sim.waveDef()?.traffic ?? []) {
      if (!isHostile(sim.content, s.type)) continue;
      const peak = Math.max(...s.rate.map((p) => p[1]));
      const key = `attack|${s.type}`;
      if (peak < ATTACK_MIN_QPS || sim.state.stats.seen[key] || rateAt(s.rate, t) < peak * 0.9) continue;
      sim.state.stats.seen[key] = true;
      sim.timeline('attack-start', s.from, undefined, Math.round(peak));
    }
  },
  beforeServe(sim, node) {
    const st = node.ext.threat as ThreatState | undefined;
    if (!st) return;
    for (const k of ['user', 'app', 'vol', 'hi', 'low'] as const) st[k] = st[k] * (1 - ALPHA) + st.now[k] * ALPHA;
    st.now = zero();
    st.blocked = st.blocked * (1 - ALPHA) + (st.blockedTick / TICK_SEC) * ALPHA;
    st.blockedTick = 0;
  },
  onArrive(sim, node, b) {
    if (!tracked(sim) || b.meta?.background === true || sim.comp(node).source) return undefined;
    const tr = sim.content.traffic[b.type]!;
    const st = state(node);
    const hostile = isHostile(sim.content, b.type);
    const low = tr.params?.low === true;
    st.now[hostile ? (tr.params?.volumetric === true ? 'vol' : 'app') : 'user'] += b.count;
    st.now[low ? 'low' : 'hi'] += b.count;
    if (node.down) return undefined;
    let count = b.count;
    // A limiter: cut every type of the same priority by the same share before `shed` sees them.
    if (sim.comp(node).params?.limiter === true) {
      const limit = num(node.config.limitQps, 1e9) * TICK_SEC;
      const prio = node.config.priority === true;
      const share = prio ? (low ? (limit - st.hi) / Math.max(1e-9, st.low) : limit / Math.max(1e-9, st.hi)) : limit / Math.max(1e-9, st.hi + st.low);
      if (share < 1) {
        const cut = count * (1 - Math.max(0, share));
        count -= cut;
        drop(sim, node, b, cut, 'rate-limited');
      }
    }
    // More than the node can take: every type gets the same share of it.
    const cap = sim.capacity(node);
    if (node.arrivalRate > cap && sim.comp(node).params?.limiter !== true) {
      const cut = count * (1 - cap / node.arrivalRate);
      count -= cut;
      if (!hostile) sim.bad(node.id, cut, 'queue-full', { ...b, count: cut });
    }
    return count <= 1e-9 ? null : count < b.count ? { ...b, count } : undefined;
  },
  serviceMs(sim, node) {
    if (node.config.purchaseLimit !== true) return undefined;
    const def = sim.comp(node);
    return def.serviceMs + num(def.params?.purchaseLimitMs);
  },
  onServed(sim, node, b) {
    const def = sim.comp(node);
    if (def.source || b.meta?.background === true) return undefined;
    const tr = sim.content.traffic[b.type]!;
    if (tr.params?.volumetric === true) {
      // Scrubbed at the edge, or a dead end after it has used up this node's capacity.
      if (def.params?.scrubber === true) drop(sim, node, b, b.count, 'false-positive');
      return [];
    }
    let cause = 'false-positive';
    let verdict: ReturnType<typeof judge>;
    if (def.params?.ipLimiter === true) verdict = judge(b, 'ip', num(tr.params?.[node.config.ipLimitLevel === 'strict' ? 'ipStrict' : 'ipLoose']), 1);
    else if (def.params?.riskGate === true) {
      let rate = 1;
      if (node.config.riskAction === 'challenge') {
        rate = isHostile(sim.content, b.type) ? 1 - CHALLENGE_BOT_PASS : CHALLENGE_ABANDON;
        cause = 'challenge-abandoned';
      }
      verdict = judge(b, 'risk', flagged(tr.params, num(node.config.riskThreshold, 50)), rate);
    } else if (node.config.purchaseLimit === true) verdict = judge(b, 'limit', num(tr.params?.limited), 1);
    else return undefined;
    const { stop, meta } = verdict;
    if (stop <= 0) return undefined;
    drop(sim, node, b, b.count * stop, cause);
    return stop < 1 ? [{ ...b, count: b.count * (1 - stop), meta }] : [];
  },
  onComplete(sim, node, b) {
    if (sim.content.traffic[b.type]?.params?.scalper === true) sim.bad(node.id, b.count, 'scalped');
  },
  interceptBad(sim, nodeId, count, cause) {
    if (cause !== 'queue-full' && cause !== 'timeout' && cause !== 'overload' && cause !== 'rate-limited') return 0;
    const kind = attack(sim.node(nodeId));
    if (!kind || (cause === 'rate-limited' && kind !== 'vol')) return 0;
    sim.bad(nodeId, count, kind === 'vol' ? 'ingress-saturated' : 'attack-overload');
    return count;
  },
  slowCauseOf(sim, nodeId) {
    return attack(sim.node(nodeId)) ? 'attack-slow' : undefined;
  },
  nodeInfo(sim, node) {
    const st = node.ext.threat as ThreatState | undefined;
    if (!st || sim.state.phase !== 'wave' || st.blocked < 0.5) return undefined;
    return { key: 'info.blocked', params: { v: Math.round(st.blocked) } };
  },
};
