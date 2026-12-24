import type { Mechanic } from '../mechanic';
import type { Sim } from '../sim';
import type { Batch, LinkState, NodeState, Scalar } from '../types';

type P = Record<string, Scalar> | undefined;
const tp = (sim: Sim, b: Batch): P => sim.content.traffic[b.type]?.params;
const cp = (sim: Sim, n: NodeState | undefined): P => (n ? sim.comp(n).params : undefined);

/** Replication lag of a replica in seconds: its base apply lag plus the backlog it still has to work off. */
export function replicaLagSec(sim: Sim, node: NodeState): number {
  const cap = sim.capacity(node);
  return Number(cp(sim, node)?.lagSec ?? 0) + (cap > 0 ? node.queued / cap : 0);
}

/**
 * Data-path routing and consistency:
 * - Component `params.serves` marks a dedicated node (search index, cold archive) that only
 *   receives traffic whose `params.class` matches; other nodes never receive that class.
 * - Component `params.rwSplit` (read/write splitting proxy): writes go to `role: primary`, reads to
 *   `role: replica` (or to the primary for read-after-write reads when `readConsistency` is
 *   `read-your-writes`).
 * - Replicas lag the primary. A traffic type with `fresh: 1` reads what the user just wrote: on a
 *   replica it is stale with probability exp(-freshAfterSec / lag) (exponential lag).
 * - Writes sent to a replica fail (read-only).
 * - Components with `params.role` primary/shard stream every write to linked `params.cdcSink`
 *   nodes as background change events, delivered after the sink's `lagSec` (CDC).
 */
export const datapath: Mechanic = {
  id: 'datapath',
  causes: ['stale-read', 'read-only'],
  causeWeights: { 'stale-read': 2 },
  filterTargets(sim, node, links, b) {
    const t = tp(sim, b);
    const nodeOf = (l: LinkState) => sim.node(l.to);
    const serves = (l: LinkState) => cp(sim, nodeOf(l))?.serves;
    let out = links;
    if (out.some((l) => serves(l) !== undefined)) {
      const cls = t?.class;
      const dedicated = cls === undefined ? [] : out.filter((l) => serves(l) === cls);
      out = dedicated.length ? dedicated : out.filter((l) => serves(l) === undefined);
    }
    if (cp(sim, node)?.rwSplit && t?.op !== undefined) {
      const role = (l: LinkState) => cp(sim, nodeOf(l))?.role;
      const primaries = out.filter((l) => role(l) === 'primary');
      const replicas = out.filter((l) => role(l) === 'replica');
      if (t.op === 'write') out = primaries;
      else if (t.op === 'read') {
        const ryw = node.config.readConsistency === 'read-your-writes' && t.fresh;
        out = ryw || replicas.length === 0 ? (primaries.length ? primaries : replicas) : replicas;
      }
    }
    return out === links ? undefined : out;
  },
  weights(sim, node, links) {
    // A splitting proxy balances by capacity so a small replica is not swamped.
    if (!cp(sim, node)?.rwSplit) return undefined;
    return links.map((l) => {
      const t = sim.node(l.to);
      return t ? sim.capacity(t) : 0;
    });
  },
  onArrive(sim, node, b) {
    if (cp(sim, node)?.role === 'replica' && tp(sim, b)?.op === 'write') {
      sim.bad(node.id, b.count, 'read-only', b);
      return null;
    }
    return undefined;
  },
  onServed(sim, node, b, stageId) {
    const def = sim.comp(node);
    if (stageId === undefined || !def.provides.includes(stageId)) return undefined;
    const t = tp(sim, b);
    const role = def.params?.role;
    if (role === 'replica' && t?.op === 'read' && t.fresh) {
      const lag = Math.max(replicaLagSec(sim, node), 1e-6);
      const stale = b.count * Math.exp(-Number(t.freshAfterSec ?? 0.2) / lag);
      if (stale > 1e-9) {
        sim.bad(node.id, stale, 'stale-read', b);
        return [{ ...b, count: b.count - stale }];
      }
    }
    if ((role === 'primary' || role === 'shard') && t?.op === 'write' && b.meta?.background !== true) {
      for (const l of sim.outLinks(node.id)) {
        const sink = sim.node(l.to);
        const sp = cp(sim, sink);
        if (!sink || !sp?.cdcSink) continue;
        sim.schedule(
          sink.id,
          { type: 'cdc-event', count: b.count, stage: 0, latencyMs: 0, jitterMs: 0, hot: null, hotMs: 0, meta: { background: true } },
          Number(sp.lagSec ?? 1),
        );
      }
    }
    return undefined;
  },
  inspect(sim, node) {
    const def = sim.comp(node);
    if (def.params?.role === 'replica') return [{ key: 'ch6.inspect.replica-lag', params: { ms: Math.round(replicaLagSec(sim, node) * 1000) } }];
    if (def.params?.cdcSink) return [{ key: 'ch6.inspect.cdc-lag', params: { s: Number(def.params.lagSec ?? 1) } }];
    return undefined;
  },
};
