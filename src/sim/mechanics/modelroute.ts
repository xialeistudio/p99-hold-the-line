import type { Mechanic } from '../mechanic';
import type { Sim } from '../sim';
import type { Batch, NodeState } from '../types';

/**
 * Choosing a model per request.
 * - Router (component `params.modelRouter`, config `routeMode`): tags each request with the model
 *   tier it should use (`mt: large | small`). The classifier is imperfect: some easy requests go to
 *   the large model (waste) and some hard ones to the small model (wrong answers).
 * - Model nodes (`params.modelTier`): links that only lead to the other tier are not used for a
 *   tagged request. A hard request (traffic `hard`) answered by the small model is `low-quality`.
 * - Cascade: every request tries the small model first. Its complete answer is then checked and
 *   most bad ones are redone by the large model, over a link from the small to the large node.
 * The shares below are game settings, not measurements.
 */
const ROUTES: Record<string, { easyToLarge: number; hardToSmall: number }> = {
  'all-large': { easyToLarge: 1, hardToSmall: 0 },
  'all-small': { easyToLarge: 0, hardToSmall: 1 },
  aggressive: { easyToLarge: 0.02, hardToSmall: 0.2 },
  balanced: { easyToLarge: 0.12, hardToSmall: 0.05 },
  conservative: { easyToLarge: 0.4, hardToSmall: 0.01 },
};
/** Share of the small model's bad answers that the cascade's check catches. */
const CASCADE_CATCH = 0.95;

const isHard = (sim: Sim, b: Batch): boolean => sim.content.traffic[b.type]?.params?.hard === true;

/** Whether requests sent to `id` can reach a model of this tier (directly or through a forwarder). */
function leadsTo(sim: Sim, id: string, tier: string, seen: Set<string> = new Set()): boolean {
  if (seen.has(id)) return false;
  seen.add(id);
  const n = sim.node(id);
  if (!n) return false;
  const own = sim.comp(n).params?.modelTier;
  return own !== undefined ? own === tier : sim.outLinks(id).some((l) => leadsTo(sim, l.to, tier, seen));
}

const hasTier = (sim: Sim, node: NodeState, tier: string): boolean => sim.outLinks(node.id).some((l) => leadsTo(sim, l.to, tier));

export const modelroute: Mechanic = {
  id: 'modelroute',
  causes: ['low-quality'],
  // Worse than an error the user can retry: a wrong answer looks like a right one.
  causeWeights: { 'low-quality': 1.5 },
  // The answer arrives quickly and with status 200: no error counter ever sees it.
  nonErrorCauses: ['low-quality'],

  filterTargets(sim, _node, links, b) {
    const tier = b.meta?.mt;
    return typeof tier === 'string' ? links.filter((l) => leadsTo(sim, l.to, tier)) : undefined;
  },

  onServed(sim, node, b, stageId) {
    const p = sim.comp(node).params;
    if (p?.modelRouter === true) {
      if (b.meta?.mt !== undefined) return undefined;
      const mode = String(node.config.routeMode);
      const tag = (mt: string, share: number, extra = {}): Batch[] => (share > 0 ? [{ ...b, count: b.count * share, meta: { ...b.meta, mt, ...extra } }] : []);
      if (mode === 'cascade') return tag('small', 1, { casc: true });
      const r = ROUTES[mode] ?? ROUTES['all-large']!;
      const large = isHard(sim, b) ? 1 - r.hardToSmall : r.easyToLarge;
      return [...tag('large', large), ...tag('small', 1 - large)];
    }
    if (p?.modelTier !== 'small' || stageId === undefined || !sim.comp(node).provides.includes(stageId) || !isHard(sim, b)) return undefined;
    const caught = b.meta?.casc === true && hasTier(sim, node, 'large') ? CASCADE_CATCH : 0;
    sim.bad(node.id, b.count * (1 - caught), 'low-quality');
    if (caught === 0) return [];
    const { casc: _c, ...meta } = b.meta ?? {};
    return [{ ...b, count: b.count * caught, stage: b.stage - 1, meta: { ...meta, mt: 'large' } }];
  },

  inspect(sim, node) {
    if (sim.comp(node).params?.modelRouter !== true) return undefined;
    const mode = String(node.config.routeMode);
    const out = [];
    if (mode !== 'all-small' && mode !== 'cascade' && !hasTier(sim, node, 'large')) out.push({ key: 'inspect.route-no-large' });
    if (mode !== 'all-large' && !hasTier(sim, node, 'small')) out.push({ key: 'inspect.route-no-small' });
    if (mode === 'cascade') {
      const small = sim.state.nodes.filter((n) => sim.comp(n).params?.modelTier === 'small');
      if (small.some((n) => !hasTier(sim, n, 'large'))) out.push({ key: 'inspect.cascade-no-link' });
    }
    return out;
  },
};
