import type { Mechanic } from '../mechanic';
import type { Sim } from '../sim';
import type { Batch, NodeState } from '../types';

/**
 * Aggregation queries that scan raw rows (chapter 7). A traffic type with `params.scan` costs the
 * database N = 1 + `scanRowCost` x rows written so far (level param) ordinary reads and takes
 * `scanUnitMs` x N longer: a sequential scan, so the time adds up instead of fanning out in
 * parallel (compare amplify.ts). When the caller is connected to a store of pre-aggregated results
 * for that traffic class (component `params.serves`), it reads one row there and nothing is scanned.
 * A database that spends much of its time on scans blames its failures and slow requests on them.
 */
interface Mix {
  all: number;
  scan: number;
}
const DECAY = 0.95;
/** Scans are the story once they are this share of a database's load. */
const SCAN_SHARE = 0.25;

export const scanRows = (sim: Sim): number => Number(sim.state.ext.scanRows ?? 0);
export const scanFactor = (sim: Sim): number => 1 + Number(sim.level.params?.scanRowCost ?? 0) * scanRows(sim);
const factorOf = (b: Batch): number => Number(b.meta?.scan ?? 1);

const isDatabase = (sim: Sim, node: NodeState): boolean => {
  const def = sim.comp(node);
  return def.provides.includes('data') && def.params?.serves === undefined;
};

function scanned(sim: Sim, nodeId: string, b: Batch): boolean {
  if (factorOf(b) > 1) return true;
  const mix = sim.node(nodeId)?.ext.scancost as Mix | undefined;
  return !!mix && mix.scan > SCAN_SHARE * mix.all;
}

export const scancost: Mechanic = {
  id: 'scancost',
  causes: ['board-scan', 'board-scan-slow'],
  slowCauses: ['board-scan-slow'],
  onWaveStart(sim) {
    for (const n of sim.state.nodes) delete n.ext.scancost;
  },
  preTick(sim) {
    for (const n of sim.state.nodes) {
      const mix = n.ext.scancost as Mix | undefined;
      if (!mix) continue;
      mix.all *= DECAY;
      mix.scan *= DECAY;
    }
  },
  onArrive(sim, node, b) {
    if (!sim.level.params?.scanRowCost || !isDatabase(sim, node)) return undefined;
    const mix = (node.ext.scancost ??= { all: 0, scan: 0 }) as Mix;
    mix.all += b.count;
    if (factorOf(b) > 1) mix.scan += b.count;
    return undefined;
  },
  onServed(sim, node, b, stageId) {
    if (!sim.level.params?.scanRowCost || stageId === undefined) return undefined;
    const def = sim.comp(node);
    const p = sim.content.traffic[b.type]?.params;
    if (isDatabase(sim, node)) {
      if (p?.op === 'write' && b.meta?.background !== true && stageId === 'data') sim.state.ext.scanRows = scanRows(sim) + b.count;
      const n = factorOf(b);
      if (n <= 1) return undefined;
      const { scan: _s, ...meta } = b.meta!;
      const ms = Number(sim.level.params.scanUnitMs ?? 10) * n;
      // The scan itself outweighs the queueing it met: that is why the query is slow.
      const own = ms > b.hotMs;
      return [{ ...b, count: b.count / n, latencyMs: b.latencyMs + ms, meta, ...(own ? { hot: node.id, hotMs: ms, slowCause: 'board-scan-slow' } : {}) }];
    }
    if (!p?.scan || !def.provides.includes('compute') || stageId !== 'compute' || factorOf(b) > 1) return undefined;
    if (sim.outLinks(node.id).some((l) => { const t = sim.node(l.to); return t && sim.comp(t).params?.serves === p.class; })) return undefined;
    const n = scanFactor(sim);
    return n > 1 ? [{ ...b, count: b.count * n, meta: { ...b.meta, scan: n } }] : undefined;
  },
  slowCauseOf(sim, nodeId, b) {
    return scanned(sim, nodeId, b) ? 'board-scan-slow' : undefined;
  },
  interceptBad(sim, nodeId, count, cause, b) {
    const n = factorOf(b);
    const known = cause === 'queue-full' || cause === 'timeout';
    if (n > 1) {
      // Many reads belong to one query: it fails once.
      sim.bad(nodeId, count / n, known ? 'board-scan' : cause);
      return count;
    }
    if (!known || b.meta?.background === true || !scanned(sim, nodeId, b)) return 0;
    sim.bad(nodeId, count, 'board-scan');
    return count;
  },
};
