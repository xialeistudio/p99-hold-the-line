import type { Mechanic } from '../mechanic';

/**
 * Hot / cold tiering. A component with `params.retention` has config `retention`:
 * - all: keeps the full history online (upkeep as listed on the tier),
 * - recent: keeps only recent data online; upkeep is multiplied by `params.recentUpkeepFactor`.
 * Reads of traffic `class: cold` (old data) that reach a `recent` node find nothing (cold-miss):
 * they have to be routed to a dedicated archive (`params.serves: cold`, see datapath).
 */
export const tiering: Mechanic = {
  id: 'tiering',
  causes: ['cold-miss'],
  causeWeights: { 'cold-miss': 2 },
  upkeep(sim, node) {
    const def = sim.comp(node);
    if (!def.params?.retention || node.config.retention !== 'recent') return undefined;
    return def.tiers[node.tier]!.upkeep * Number(def.params.recentUpkeepFactor ?? 1);
  },
  onServed(sim, node, b, stageId) {
    const def = sim.comp(node);
    if (!def.params?.retention || node.config.retention !== 'recent') return undefined;
    if (stageId === undefined || !def.provides.includes(stageId)) return undefined;
    if (sim.content.traffic[b.type]?.params?.class !== 'cold') return undefined;
    sim.bad(node.id, b.count, 'cold-miss', b);
    return [];
  },
};
