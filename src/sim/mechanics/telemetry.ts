import type { Mechanic } from '../mechanic';
import type { Sim } from '../sim';
import type { NodeState } from '../types';

/** Whether a component can be instrumented (declares the `telemetry` config toggle). */
function instrumentable(sim: Sim, node: NodeState): boolean {
  return !!sim.comp(node).config?.some((f) => f.key === 'telemetry');
}

/**
 * Fog of war (level param `fog: true`). A node that can be instrumented shows no live metrics
 * until the player turns on its `telemetry` toggle; the toggle costs `params.metricsUpkeep` per
 * second. Fog only hides information (renderer, inspector, saturation signal): the simulation
 * itself is identical with or without telemetry.
 */
export const telemetry: Mechanic = {
  id: 'telemetry',
  observed(sim, node) {
    if (sim.level.params?.fog !== true) return undefined;
    if (sim.comp(node).source || !instrumentable(sim, node)) return undefined;
    return node.config.telemetry === true;
  },
  upkeep(sim, node) {
    const def = sim.comp(node);
    const extra = def.params?.metricsUpkeep;
    if (typeof extra !== 'number' || node.config.telemetry !== true) return undefined;
    return def.tiers[node.tier]!.upkeep + extra;
  },
};
