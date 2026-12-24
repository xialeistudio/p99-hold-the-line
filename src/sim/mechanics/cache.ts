import type { Mechanic } from '../mechanic';

/**
 * Cache-aside: a component with `cacheFor: <stage>` answers that stage for tier.hitRatio of
 * requests; misses continue downstream to the backing store.
 */
export const cache: Mechanic = {
  id: 'cache',
  onServed(sim, node, b, stageId) {
    const def = sim.comp(node);
    const hit = def.tiers[node.tier]!.hitRatio ?? 0;
    if (stageId === undefined || def.cacheFor !== stageId || hit <= 0) return undefined;
    const out = [{ ...b, count: b.count * hit, stage: b.stage + 1 }];
    if (hit < 1) out.push({ ...b, count: b.count * (1 - hit) });
    return out;
  },
};
