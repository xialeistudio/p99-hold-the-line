import type { Mechanic } from '../mechanic';
import type { Sim } from '../sim';
import type { Batch, NodeState, Scalar } from '../types';
import { amplified } from './amplify';

type P = Record<string, Scalar> | undefined;
const tp = (sim: Sim, b: Batch): P => sim.content.traffic[b.type]?.params;
const cp = (sim: Sim, n: NodeState | undefined): P => (n ? sim.comp(n).params : undefined);

/** Whether this shard takes far more traffic than its siblings while they still have headroom. */
function skewed(sim: Sim, node: NodeState): boolean {
  const sibs = sim.state.nodes.filter((n) => n !== node && n.component === node.component);
  if (sibs.length === 0) return false;
  const meanRate = sibs.reduce((a, n) => a + n.arrivalRate, 0) / sibs.length;
  const meanLoad = sibs.reduce((a, n) => a + n.load, 0) / sibs.length;
  return node.arrivalRate > 1.6 * Math.max(meanRate, 1) && meanLoad < 0.9;
}

/** Recent arrivals at a shard: all of them, and those that belong to scattered queries. */
interface ShardMix {
  all: number;
  scan: number;
}
const MIX_DECAY = 0.95;
/** Scattered queries are the main story once they are this share of a shard's load. */
const SCAN_SHARE = 0.4;

const isScan = (b: Batch) => Number(b.meta?.fan ?? 0) > 1;

/**
 * Sharding. A router (`params.router`) in front of shard nodes (`params.shard`) decides where a
 * request goes from the traffic's `by` attribute (user-id, order-id) or `op: write`, and the
 * router's config:
 * - `shardKey`: created-at = range by time, every write lands on the newest shard (last link);
 *   user-id / order-id = hash, even spread. A read by an attribute other than the shard key cannot
 *   be targeted and scatters to every shard (load x N, tail = slowest shard).
 * - `idScheme`: auto-increment gives each shard its own sequence, so with N > 1 shards a fraction
 *   `idCollide` of writes produce duplicate global IDs (id-conflict). snowflake is coordination-free.
 * - `hotTenants` (traffic `skew` = share of requests that belong to one huge tenant): hash puts them
 *   on one shard; dedicated pins them to the last shard; salted spreads their writes over all
 *   shards (their reads then scatter).
 * A shard that is saturated while its siblings idle reports hot-shard instead of generic overload.
 * Slow requests are named the same way: hot-shard-slow, or cross-shard-slow when scattered queries
 * make up much of the shard's load (they also slow down the targeted requests next to them).
 */
export const sharding: Mechanic = {
  id: 'sharding',
  causes: ['hot-shard', 'id-conflict', 'cross-shard-scan', 'hot-shard-slow', 'cross-shard-slow'],
  slowCauses: ['hot-shard-slow', 'cross-shard-slow'],
  causeWeights: { 'id-conflict': 3 },
  onWaveStart(sim) {
    for (const n of sim.state.nodes) delete n.ext.shardMix;
  },
  preTick(sim) {
    for (const n of sim.state.nodes) {
      const mix = n.ext.shardMix as ShardMix | undefined;
      if (!mix) continue;
      mix.all *= MIX_DECAY;
      mix.scan *= MIX_DECAY;
    }
  },
  onArrive(sim, node, b) {
    if (!cp(sim, node)?.shard) return undefined;
    const mix = (node.ext.shardMix ??= { all: 0, scan: 0 }) as ShardMix;
    mix.all += b.count;
    if (isScan(b)) mix.scan += b.count;
    return undefined;
  },
  slowCauseOf(sim, nodeId, b) {
    const node = sim.node(nodeId);
    if (!node || !cp(sim, node)?.shard) return undefined;
    const mix = node.ext.shardMix as ShardMix | undefined;
    if (isScan(b) || (mix && mix.scan > SCAN_SHARE * mix.all)) return 'cross-shard-slow';
    return skewed(sim, node) ? 'hot-shard-slow' : undefined;
  },
  onServed(sim, node, b, stageId) {
    if (!cp(sim, node)?.router || stageId === undefined || b.meta?.routed) return undefined;
    const t = tp(sim, b);
    if (!t || (t.op === undefined && t.by === undefined)) return undefined;
    const n = sim.outLinks(node.id).filter((l) => cp(sim, sim.node(l.to))?.shard).length;
    if (n === 0) return undefined;
    const key = String(node.config.shardKey ?? 'user-id');
    const policy = String(node.config.hotTenants ?? 'hash');
    const tag = (count: number, route: string): Batch => ({ ...b, count, meta: { ...b.meta, routed: 1, route } });
    let count = b.count;
    if (t.op === 'write' && n > 1 && node.config.idScheme === 'auto-increment') {
      const lost = count * Number(t.idCollide ?? 0) * ((n - 1) / n);
      if (lost > 1e-9) {
        sim.bad(node.id, lost, 'id-conflict', b);
        count -= lost;
      }
    }
    if (t.op === 'write' && key === 'created-at') return [tag(count, 'newest')];
    const targeted = t.op === 'write' || t.by === undefined || t.by === key;
    if (!targeted) return n > 1 ? [amplified({ ...b, count }, n, 'even')] : [tag(count, 'even')];
    const skew = Number(t.skew ?? 0);
    if (skew <= 0 || n < 2) return [tag(count, 'even')];
    const hot = count * skew;
    const rest = count - hot;
    if (policy === 'dedicated') return [tag(hot, 'last'), tag(rest, 'except-last')];
    if (policy === 'salted') {
      if (t.op === 'write') return [tag(count, 'even')];
      return [amplified({ ...b, count: hot }, n, 'even'), tag(rest, 'even')];
    }
    return [tag(hot, 'first'), tag(rest, 'even')];
  },
  weights(sim, node, links, b) {
    const route = b.meta?.route;
    if (!cp(sim, node)?.router || typeof route !== 'string') return undefined;
    const n = links.length;
    const w = links.map((_, i) => {
      switch (route) {
        case 'newest':
          return n === 1 ? 1 : i === n - 1 ? 0.9 : 0.1 / (n - 1);
        case 'first':
          return i === 0 ? 1 : 0;
        case 'last':
          return i === n - 1 ? 1 : 0;
        case 'except-last':
          return i === n - 1 ? 0 : 1;
        default:
          return 1;
      }
    });
    return w.some((x) => x > 0) ? w : w.map(() => 1);
  },
  interceptBad(sim, nodeId, count, cause, b) {
    if (cause !== 'queue-full' && cause !== 'timeout') return 0;
    const node = sim.node(nodeId);
    if (!node || !cp(sim, node)?.shard) return 0;
    if (isScan(b)) {
      sim.bad(nodeId, count, 'cross-shard-scan', b);
      return count;
    }
    if (skewed(sim, node)) {
      sim.bad(nodeId, count, 'hot-shard', b);
      return count;
    }
    return 0;
  },
  inspect(sim, node) {
    if (!cp(sim, node)?.shard) return undefined;
    const sibs = sim.state.nodes.filter((n) => n.component === node.component);
    const total = sibs.reduce((a, n) => a + n.arrivalRate, 0);
    return [{ key: 'ch6.inspect.shard-share', params: { pct: total > 0 ? Math.round((node.arrivalRate / total) * 100) : 0 } }];
  },
};
