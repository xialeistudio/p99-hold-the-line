import type { Mechanic } from '../mechanic';
import type { Scalar } from '../types';

/** The single stage a forwarder handles (params.cacheStage or params.onlyStage), if it has one. */
export function stageOnly(params: Record<string, Scalar> | undefined): string | undefined {
  const s = params?.cacheStage ?? params?.onlyStage;
  return typeof s === 'string' ? s : undefined;
}

/**
 * Stage-aware fan-out: a node with several downstream links sends a request only to targets
 * that can do its next stage (they provide it) or merely forward (provide nothing, like a cache
 * or a load balancer). Lets one service call different dependencies for different request types
 * (orders go to the orders database, reports to the reporting database). If no target matches,
 * routing is left alone.
 */
export const stageroute: Mechanic = {
  id: 'stageroute',
  filterTargets(sim, _node, links, batch) {
    if (links.length < 2) return undefined;
    const tr = sim.content.traffic[batch.type];
    const want = tr?.stages[batch.stage];
    if (want === undefined) return undefined;
    const ok = links.filter((l) => {
      const t = sim.node(l.to);
      if (!t) return false;
      const def = sim.comp(t);
      // A forwarder that only answers one stage (a cache) takes only that stage.
      const only = def.cacheFor ?? stageOnly(def.params);
      if (def.provides.length === 0) return only === undefined || only === want;
      return def.provides.includes(want);
    });
    return ok.length > 0 && ok.length < links.length ? ok : undefined;
  },
};
