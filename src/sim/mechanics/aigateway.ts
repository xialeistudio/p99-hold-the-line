import type { Mechanic } from '../mechanic';
import type { Sim } from '../sim';
import type { Batch, NodeState } from '../types';
import { gatewaysOf, inFlight } from './inference';

/**
 * Inference gateway (component tier param `connLimit`): keeps the client connection open for as
 * long as an answer is queued or being generated, so its ceiling is concurrent connections rather
 * than requests per second. Requests over the ceiling fail with `conn-exhausted`.
 * Config `responseMode`: 'buffered' waits for the whole answer before replying, 'stream' forwards
 * tokens as they are produced (see `strm` in ./inference.ts). With several gateways in a row each
 * holds a connection, and one that buffers (`buf`) holds the answer back for all of them.
 */
interface GatewayState {
  tick: number;
  conns: number;
}

const limitOf = (sim: Sim, node: NodeState): number | undefined => {
  const v = sim.comp(node).tiers[node.tier]!.params?.connLimit;
  return typeof v === 'number' ? v : undefined;
};

/** Connections open through this gateway: requests waiting at a GPU plus answers being written. */
export function connections(sim: Sim, gateway: string): number {
  let n = 0;
  for (const node of sim.state.nodes) {
    for (const f of inFlight(node)) if (f.gw.includes(gateway) && f.end > sim.state.tick) n += f.n;
    for (const q of node.queue) if (gatewaysOf(q).includes(gateway)) n += q.count;
  }
  return n;
}

export const aigateway: Mechanic = {
  id: 'aigateway',
  causes: ['conn-exhausted'],
  onWaveStart(sim) {
    for (const n of sim.state.nodes) delete n.ext.aigateway;
  },
  onArrive(sim, node, b) {
    const limit = limitOf(sim, node);
    if (limit === undefined || node.down) return undefined;
    let st = node.ext.aigateway as GatewayState | undefined;
    // Counted once per tick; what this tick admits is added on top.
    if (st?.tick !== sim.state.tick) {
      st = { tick: sim.state.tick, conns: connections(sim, node.id) };
      node.ext.aigateway = st;
    }
    const admit = Math.max(0, Math.min(b.count, limit - st.conns));
    if (admit < b.count) sim.bad(node.id, b.count - admit, 'conn-exhausted', { ...b, count: b.count - admit });
    st.conns += admit;
    if (admit <= 1e-9) return null;
    const buf = typeof b.meta?.buf === 'string' ? b.meta.buf : node.config.responseMode === 'stream' ? undefined : node.id;
    const out: Batch = { ...b, count: admit, meta: { ...b.meta, gw: [...gatewaysOf(b), node.id].join(','), strm: buf === undefined, ...(buf ? { buf } : {}) } };
    return out;
  },
  nodeInfo(sim, node) {
    const limit = limitOf(sim, node);
    if (limit === undefined || node.down || sim.state.phase !== 'wave') return undefined;
    return { key: 'info.conns', params: { n: Math.round(connections(sim, node.id)), max: limit } };
  },
  inspect(sim, node) {
    const limit = limitOf(sim, node);
    if (limit === undefined) return undefined;
    return [{ key: 'inspect.conns', params: { n: sim.state.phase === 'wave' ? Math.round(connections(sim, node.id)) : 0, max: limit } }];
  },
};
