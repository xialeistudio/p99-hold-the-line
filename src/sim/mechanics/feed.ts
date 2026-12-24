import type { Mechanic } from '../mechanic';
import type { Batch, NodeState } from '../types';

/** Per-store runtime state (node.ext.feed): smoothed share of arrivals that are fan-out writes. */
interface FeedExt {
  fanTick: number;
  allTick: number;
  fan: number;
  all: number;
}

function ext(node: NodeState): FeedExt {
  let e = node.ext.feed as FeedExt | undefined;
  if (!e) {
    e = { fanTick: 0, allTick: 0, fan: 0, all: 0 };
    node.ext.feed = e;
  }
  return e;
}

/**
 * Feed fan-out. A feed service (`params.feedService`, config `fanout` = push | pull | hybrid)
 * multiplies the work a request causes in the feed store by the traffic type's amplification
 * `ampPush` / `ampPull` / `ampHybrid` (default 1):
 * - reads (`op: read`) become `amp` store lookups that the store gathers back (pull = merge K
 *   followees' posts at read time),
 * - writes (`op: write`) answer the user at once and enqueue `amp` inbox writes as background
 *   fan-out work (push = write into every follower's inbox).
 * Saturated by fan-out writes, the store reports fanout-overload (delayed or lost deliveries);
 * saturated by amplified reads it reports read-amplification.
 */
export const feed: Mechanic = {
  id: 'feed',
  causes: ['fanout-overload', 'read-amplification'],
  onArrive(sim, node, b) {
    if (!sim.comp(node).params?.feedStore) return undefined;
    const e = ext(node);
    e.allTick += b.count;
    if (b.meta?.fanout) e.fanTick += b.count;
    return undefined;
  },
  beforeServe(sim, node) {
    if (!sim.comp(node).params?.feedStore) return;
    const e = ext(node);
    e.fan = e.fan * 0.8 + e.fanTick * 0.2;
    e.all = e.all * 0.8 + e.allTick * 0.2;
    e.fanTick = 0;
    e.allTick = 0;
  },
  onWaveStart(sim) {
    for (const n of sim.state.nodes) if (sim.comp(n).params?.feedStore) delete n.ext.feed;
  },
  onServed(sim, node, b, stageId) {
    if (!sim.comp(node).params?.feedService || stageId === undefined) return undefined;
    const t = sim.content.traffic[b.type]?.params;
    if (!t) return undefined;
    const mode = String(node.config.fanout ?? 'push');
    const amp = Number(t[`amp${mode.charAt(0).toUpperCase()}${mode.slice(1)}`] ?? 1);
    if (t.op === 'read') {
      return amp > 1 ? [{ ...b, count: b.count * amp, meta: { ...b.meta, amp, fan: amp, ampStage: b.stage, jit0: b.jitterMs } }] : undefined;
    }
    if (t.op === 'write') {
      const link = sim.outLinks(node.id)[0];
      if (link) {
        const work: Batch = {
          type: String(t.fanoutType ?? 'fanout-write'),
          count: b.count * amp,
          stage: 0,
          latencyMs: 0,
          jitterMs: 0,
          hot: null,
          hotMs: 0,
          meta: { background: true, fanout: 1 },
        };
        sim.schedule(link.to, work, 0.1);
      }
    }
    return undefined;
  },
  interceptBad(sim, nodeId, count, cause, b) {
    if (cause !== 'queue-full' && cause !== 'timeout') return 0;
    const node = sim.node(nodeId);
    if (!node || !sim.comp(node).params?.feedStore) return 0;
    const e = ext(node);
    if (b.meta?.fanout || (e.all > 0 && e.fan / e.all > 0.5)) {
      sim.bad(nodeId, count, 'fanout-overload', b);
      return count;
    }
    if (Number(b.meta?.fan ?? 0) > 1) {
      sim.bad(nodeId, count, 'read-amplification', b);
      return count;
    }
    return 0;
  },
  inspect(sim, node) {
    if (!sim.comp(node).params?.feedStore) return undefined;
    const e = ext(node);
    return [{ key: 'ch6.inspect.fanout-share', params: { pct: e.all > 0 ? Math.round((e.fan / e.all) * 100) : 0 } }];
  },
};
