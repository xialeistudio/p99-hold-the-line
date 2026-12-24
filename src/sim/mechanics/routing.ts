import type { Mechanic } from '../mechanic';
import { TICK_SEC } from '../sim';

/**
 * Load-balancer routing: health checks (stop sending to a dead target after healthCheckSec)
 * and the `policy` config (round-robin = equal shares, weighted = shares by capacity).
 * Round-robin is the default, as in common load balancers (equal server weights unless configured);
 * the inspector warns when the targets' capacities differ.
 */
export const routing: Mechanic = {
  id: 'routing',
  filterTargets(sim, node, links) {
    const hc = sim.comp(node).healthCheckSec;
    if (hc === undefined) return undefined;
    return links.filter((l) => {
      const t = sim.node(l.to);
      return !(t && t.down && (sim.state.tick - t.downSinceTick) * TICK_SEC >= hc);
    });
  },
  weights(sim, node, links) {
    if (node.config.policy !== 'weighted') return undefined;
    return links.map((l) => {
      const t = sim.node(l.to);
      return t ? sim.capacity(t) : 0;
    });
  },
  inspect(sim, node) {
    if (node.config.policy !== 'round-robin') return undefined;
    const caps = sim.state.links
      .filter((l) => l.from === node.id)
      .map((l) => sim.node(l.to))
      .filter((t) => t !== undefined && !t.down && !sim.comp(t).cacheFor)
      .map((t) => sim.capacity(t!));
    if (caps.length < 2) return undefined;
    const min = Math.min(...caps);
    const max = Math.max(...caps);
    if (max <= min * 1.05) return undefined;
    return [{ key: 'inspect.lb-uneven', params: { min: Math.round(min), max: Math.round(max) } }];
  },
};
