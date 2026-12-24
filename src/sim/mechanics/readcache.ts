import type { Mechanic } from '../mechanic';
import { deamp } from './amplify';

/**
 * Read-through cache for hot reads (component `params.readCache`). Unlike the base cache it only
 * answers reads (traffic `op: read`) and only the share a traffic type declares as `cacheable`
 * (hot rows cache well, long-tail history does not): hit = tier.hitRatio × cacheable. Writes pass
 * through. A hit completes the stage; for fanned-out batches the hit gathers its sub-requests.
 */
export const readcache: Mechanic = {
  id: 'readcache',
  onServed(sim, node, b, stageId) {
    const def = sim.comp(node);
    if (!def.params?.readCache || stageId === undefined) return undefined;
    const t = sim.content.traffic[b.type]?.params;
    const cacheable = Number(t?.cacheable ?? 0);
    if (t?.op !== 'read' || cacheable <= 0) return undefined;
    const hit = (def.tiers[node.tier]!.hitRatio ?? 0) * cacheable;
    if (hit <= 0) return undefined;
    const out = [deamp({ ...b, count: b.count * hit, stage: b.stage + 1 })];
    if (hit < 1) out.push({ ...b, count: b.count * (1 - hit) });
    return out;
  },
};
