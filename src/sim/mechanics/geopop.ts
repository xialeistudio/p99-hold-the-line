import type { Mechanic } from '../mechanic';
import type { Sim } from '../sim';
import type { Batch, NodeState } from '../types';

const cacheable = (sim: Sim, b: Batch) => Number(sim.content.traffic[b.type]?.params?.edgeCacheable ?? 0);

/**
 * Whether the user's connection ends at this node. Global services only answer lookups, and a point of
 * presence in `static-only` mode does not proxy dynamic requests: those still need a connection to
 * whatever is behind it.
 */
export function terminates(sim: Sim, node: NodeState, b: Batch): boolean {
  const p = sim.comp(node).params;
  if (p?.global === true) return false;
  return !(p?.pop && node.config.popMode === 'static-only' && cacheable(sim, b) === 0);
}

/**
 * Point of presence (component `params.pop`): answers cacheable requests (traffic `edgeCacheable`, the
 * cacheable fraction) with the tier's hit ratio. The rest goes on to a node in its own region if one
 * is linked and alive, otherwise to the origin. Config `popMode`: static-only | full-site, see `terminates`.
 */
export const geopop: Mechanic = {
  id: 'geopop',
  onServed(sim, node, b) {
    const def = sim.comp(node);
    if (!def.params?.pop) return undefined;
    const hit = (def.tiers[node.tier]!.hitRatio ?? 0) * cacheable(sim, b);
    if (hit <= 0) return undefined;
    const done = { ...b, count: b.count * hit, stage: sim.content.traffic[b.type]!.stages.length };
    return hit < 1 ? [done, { ...b, count: b.count * (1 - hit) }] : [done];
  },
  filterTargets(sim, node, links) {
    if (!sim.comp(node).params?.pop || links.length < 2) return undefined;
    const here = sim.regionOf(node);
    const alive = links.filter((l) => !sim.node(l.to)?.down);
    const local = alive.filter((l) => sim.regionOf(sim.node(l.to)!) === here);
    return local.length ? local : alive.length ? alive : undefined;
  },
};
