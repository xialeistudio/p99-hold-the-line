import type { Mechanic } from '../mechanic';
import type { Sim } from '../sim';
import type { Batch, Label, NodeState } from '../types';

/**
 * Scatter-gather fan-out (ComponentDef.params.fanout = default shard count): every request is
 * sent to ALL shards and completes when the slowest one answers ("The Tail at Scale").
 *
 * The group is one node; a request that hits it
 * - loads every shard with the full request rate (capacity is per shard),
 * - waits for the slowest of N shards: normal queueing jitter grows by jitter x ln N, and with
 *   probability 1-(1-p)^N at least one shard is in its slow tail (params.tailProb, +params.tailMs),
 * - with config `hedgedRequests` on, a request still waiting after params.hedgeAfterMs is re-sent to
 *   another replica (+params.hedgeLoad of extra load); only when both copies are slow does the
 *   request pay the full tail.
 * Config `shardCount` re-partitions the data: fewer shards = less fan-out but more work per shard.
 *
 * A node with params.tracer = true (a tracing collector) makes spans visible in the inspector.
 */

const num = (v: unknown, d: number) => (typeof v === 'number' ? v : d);

const isPool = (sim: Sim, node: NodeState) => typeof sim.comp(node).params?.fanout === 'number';

/** Current shard count of a fan-out node. */
export function shardCount(sim: Sim, node: NodeState): number {
  const base = num(sim.comp(node).params?.fanout, 1);
  const c = node.config.shardCount;
  const n = typeof c === 'string' ? Number(c) : typeof c === 'number' ? c : base;
  return Number.isFinite(n) && n >= 1 ? n : base;
}

const hedgeOn = (node: NodeState) => node.config.hedgedRequests === true;

/** Probability that at least one of n shards is slow (each with probability p). */
export function anySlow(n: number, p: number): number {
  return 1 - Math.pow(1 - p, n);
}

function tracing(sim: Sim): boolean {
  return sim.state.nodes.some((n) => sim.comp(n).params?.tracer === true);
}

/** Mean random queueing delay at a node right now (same formula as the core serve step). */
function randomWaitMs(sim: Sim, node: NodeState): number {
  const cap = sim.capacity(node);
  const rho = Math.min(cap > 0 ? node.arrivalRate / cap : 0, 0.98);
  return sim.serviceMs(node) * sim.comp(node).queueFactor * (rho / (1 - rho));
}

export const fanout: Mechanic = {
  id: 'fanout',
  causes: ['slow-shard'],
  slowCauses: ['slow-shard'],
  timelineKinds: ['tail-fanout'],
  onWaveStart(sim) {
    for (const n of sim.state.nodes) delete n.ext.fanout;
  },
  capacity(sim, node) {
    if (!isPool(sim, node)) return undefined;
    const def = sim.comp(node);
    const scale = shardCount(sim, node) / num(def.params?.fanout, 1);
    const load = hedgeOn(node) ? 1 + num(def.params?.hedgeLoad, 0.05) : 1;
    return (def.tiers[node.tier]!.capacity * scale) / load;
  },
  serviceMs(sim, node) {
    if (!isPool(sim, node)) return undefined;
    const def = sim.comp(node);
    return def.serviceMs * (num(def.params?.fanout, 1) / shardCount(sim, node));
  },
  onServed(sim, node, b: Batch, stageId) {
    if (!isPool(sim, node) || stageId === undefined || !sim.comp(node).provides.includes(stageId)) return undefined;
    const def = sim.comp(node);
    const n = shardCount(sim, node);
    const p = num(def.params?.tailProb, 0.01);
    const tailMs = num(def.params?.tailMs, 100);
    const hedgeMs = num(def.params?.hedgeAfterMs, 10);
    // Waiting for the slowest of n exponential delays shifts the whole distribution by q ln n.
    const shifted = b.latencyMs + randomWaitMs(sim, node) * Math.log(n);
    const slowAll = anySlow(n, p);
    // Hedging: a slow first copy is rescued by the second unless that one is slow too.
    const bothSlow = hedgeOn(node) ? anySlow(n, p * p) : slowAll;
    const rescued = hedgeOn(node) ? slowAll - bothSlow : 0;
    const out: Batch[] = [];
    const fast = 1 - bothSlow - rescued;
    if (fast > 1e-9) out.push({ ...b, count: b.count * fast, latencyMs: shifted });
    if (rescued > 1e-9) out.push({ ...b, count: b.count * rescued, latencyMs: shifted + hedgeMs });
    if (bothSlow > 1e-9) {
      // Blame the slow shard only if the request would have met the SLO without it.
      const slowCause = shifted <= sim.level.slo.latencyMs ? 'slow-shard' : b.slowCause;
      out.push({ ...b, count: b.count * bothSlow, latencyMs: shifted + tailMs, hot: node.id, hotMs: tailMs, slowCause });
    }
    // One postmortem line per wave.
    if (!node.ext.fanout) {
      node.ext.fanout = { logged: true };
      sim.timeline('tail-fanout', node.id, undefined, Math.round(slowAll * 100));
    }
    return out;
  },
  nodeInfo(sim, node) {
    if (!isPool(sim, node) || sim.state.phase === 'wave') return undefined;
    return { key: 'node.shards', params: { n: shardCount(sim, node), cap: Math.round(sim.capacity(node)) } };
  },
  inspect(sim, node) {
    if (!tracing(sim)) return undefined;
    const def = sim.comp(node);
    if (def.source || def.provides.length === 0) return undefined;
    const out: Label[] = [{ key: 'inspect.span', params: { ms: Math.round(sim.serviceMs(node)), q: Math.round(node.waitMs) } }];
    if (isPool(sim, node)) {
      const n = shardCount(sim, node);
      const p = num(def.params?.tailProb, 0.01);
      const slow = hedgeOn(node) ? anySlow(n, p * p) : anySlow(n, p);
      out.push({ key: 'inspect.fanoutTail', params: { n, p: Math.round(p * 1000) / 10, pct: Math.round(slow * 1000) / 10 } });
    }
    return out;
  },
};
