import type { Mechanic } from '../mechanic';
import { TICK_SEC, type Sim } from '../sim';
import type { Label, NodeState, TrafficTypeDef } from '../types';
import { below, breakerSkip, capDelay, effectiveTimeout, isCaller, stageIndex } from './stay';

/**
 * Worker pools and Little's Law. A component with `workers` (tier.params.workers or
 * params.workers) serves at most workers / (time a request holds a worker) requests per second.
 * The hold time is its own service time plus the time it waits on downstream calls (bounded by
 * its call timeout), so a slow dependency lowers the caller's capacity: that is how a slow
 * dependency cascades upstream.
 *
 * Also here:
 * - `collapse` (params): congestion collapse. Offered load above capacity lowers goodput
 *   (thrashing, wasted work), capacity / (1 + collapse * overload).
 * - Bulkhead: config `bulkhead` + `bulkheadPct` reserve a pool for traffic types flagged
 *   params.bulk; excess bulk requests are rejected fast (`bulkhead-full`) instead of holding
 *   workers the other traffic needs.
 * - Relabels queue-full / timeout at a worker node as `pool-exhausted` (workers blocked on a
 *   slow dependency) or `overload` (plain offered load > capacity) so the postmortem explains why.
 */
interface WorkersState {
  /** Smoothed mean hold time per request over the traffic mix, ms. */
  occ: number;
  /** Smoothed traffic mix at this node. */
  share: Record<string, number>;
  /** Requests admitted this tick, by type. */
  cnt: Record<string, number>;
  /** Hold time per type, ms. */
  occT: Record<string, number>;
  /** Remaining bulk-pool admissions for the next tick (undefined until first computed). */
  bq?: number;
}

const MIX_ALPHA = 0.15;
const OCC_ALPHA = 0.3;
const HOLD_ALPHA = 0.25;

export function workersOf(sim: Sim, node: NodeState): number | undefined {
  const def = sim.comp(node);
  const w = def.tiers[node.tier]?.params?.workers ?? def.params?.workers;
  return typeof w === 'number' ? w : undefined;
}

export function workersState(node: NodeState): WorkersState | undefined {
  return node.ext.workers as WorkersState | undefined;
}

function ensure(sim: Sim, node: NodeState): WorkersState {
  let st = workersState(node);
  if (!st) {
    st = { occ: sim.serviceMs(node), share: {}, cnt: {}, occT: {} };
    node.ext.workers = st;
  }
  return st;
}

/** Time a request of type `tr` holds one of the node's workers, ms. */
function holdFor(sim: Sim, node: NodeState, tr: TrafficTypeDef): number {
  const svc = sim.serviceMs(node);
  const idx = stageIndex(sim, node, tr);
  if (idx < 0) return svc;
  // Degraded requests skip their optional stage, so they hold a worker only for the local work.
  if (node.config.degrade === true && tr.params?.optionalStage === tr.stages[idx + 1]) return svc;
  const d = below(sim, node, tr, idx + 1);
  if (d.det <= 0 && d.rnd <= 0) return svc;
  const wait = isCaller(sim, node) ? capDelay(d, effectiveTimeout(sim, node, tr, svc + node.waitMs)).mean : d.det + d.rnd;
  return svc + wait * (1 - breakerSkip(node));
}

function bulkheadOn(node: NodeState): boolean {
  return node.config.bulkhead === true;
}

function bulkWorkers(sim: Sim, node: NodeState): number {
  const pct = typeof node.config.bulkheadPct === 'number' ? node.config.bulkheadPct : 25;
  return Math.max(1, ((workersOf(sim, node) ?? 0) * pct) / 100);
}

function isBulk(tr: TrafficTypeDef): boolean {
  return tr.params?.bulk === true;
}

export const workers: Mechanic = {
  id: 'workers',
  causes: ['pool-exhausted', 'overload', 'bulkhead-full'],
  causeWeights: { 'bulkhead-full': 0.1 },
  onWaveStart(sim) {
    for (const n of sim.state.nodes) if (workersOf(sim, n) !== undefined) delete n.ext.workers;
  },
  capacity(sim, node) {
    const w = workersOf(sim, node);
    if (w === undefined) return undefined;
    const def = sim.comp(node);
    const base = def.tiers[node.tier]!.capacity;
    const st = ensure(sim, node);
    let cap = Math.min(base, (w * 1000) / Math.max(1, st.occ));
    const collapse = def.params?.collapse;
    if (typeof collapse === 'number' && collapse > 0) cap /= 1 + collapse * Math.max(0, node.arrivalRate / Math.max(1e-9, cap) - 1);
    return cap;
  },
  onArrive(sim, node, b) {
    const w = workersOf(sim, node);
    if (w === undefined || b.meta?.background === true || b.meta?.rt === true) return undefined;
    const st = ensure(sim, node);
    const tr = sim.content.traffic[b.type]!;
    let out = b;
    if (bulkheadOn(node) && isBulk(tr) && st.bq !== undefined) {
      const admit = Math.max(0, Math.min(b.count, st.bq));
      st.bq -= admit;
      if (admit < b.count) sim.bad(node.id, b.count - admit, 'bulkhead-full', { ...b, count: b.count - admit });
      if (admit <= 1e-9) return null;
      out = { ...b, count: admit };
    }
    st.cnt[b.type] = (st.cnt[b.type] ?? 0) + out.count;
    return out === b ? undefined : out;
  },
  beforeServe(sim, node) {
    if (workersOf(sim, node) === undefined || node.down) return;
    const st = ensure(sim, node);
    const total = Object.values(st.cnt).reduce((a, x) => a + x, 0);
    if (total > 0) {
      const first = Object.keys(st.share).length === 0;
      for (const t of new Set([...Object.keys(st.share), ...Object.keys(st.cnt)])) {
        const now = (st.cnt[t] ?? 0) / total;
        st.share[t] = first ? now : (st.share[t] ?? 0) * (1 - MIX_ALPHA) + now * MIX_ALPHA;
      }
    }
    st.cnt = {};
    let num = 0;
    let den = 0;
    for (const [t, s] of Object.entries(st.share)) {
      const tr = sim.content.traffic[t];
      if (!tr) continue;
      const raw = holdFor(sim, node, tr);
      const h = st.occT[t] === undefined ? raw : st.occT[t]! * (1 - HOLD_ALPHA) + raw * HOLD_ALPHA;
      st.occT[t] = h;
      // With a bulkhead the bulk class can never hold more than its own pool.
      const rate = Math.max(1e-6, s * node.arrivalRate);
      const counted = bulkheadOn(node) && isBulk(tr) ? Math.min(h, (bulkWorkers(sim, node) * 1000) / rate) : h;
      num += s * counted;
      den += s;
    }
    const occ = den > 0 ? num / den : sim.serviceMs(node);
    st.occ = st.occ * (1 - OCC_ALPHA) + occ * OCC_ALPHA;
    if (bulkheadOn(node)) {
      let bh = 0;
      let bs = 0;
      for (const [t, s] of Object.entries(st.share)) {
        const tr = sim.content.traffic[t];
        if (tr && isBulk(tr)) {
          bh += s * (st.occT[t] ?? 0);
          bs += s;
        }
      }
      const hold = bs > 0 ? bh / bs : sim.serviceMs(node);
      const perTick = ((bulkWorkers(sim, node) * 1000) / Math.max(1, hold)) * TICK_SEC;
      st.bq = perTick;
    } else {
      st.bq = undefined;
    }
  },
  interceptBad(sim, nodeId, count, cause, batch) {
    if (cause !== 'queue-full' && cause !== 'timeout') return 0;
    const n = sim.node(nodeId);
    if (!n || workersOf(sim, n) === undefined || batch.meta?.background === true) return 0;
    const st = workersState(n);
    const blocked = st !== undefined && st.occ > 3 * sim.comp(n).serviceMs;
    const saturated = n.queued > 0.5 * sim.queueLimit(n) || n.arrivalRate > sim.capacity(n);
    if (cause === 'timeout' && !saturated) return 0;
    sim.bad(nodeId, count, blocked ? 'pool-exhausted' : 'overload');
    return count;
  },
  nodeInfo(sim, node) {
    const w = workersOf(sim, node);
    if (w === undefined || sim.state.phase !== 'wave') return undefined;
    const st = workersState(node);
    if (!st) return undefined;
    const busy = Math.min(w, (node.arrivalRate * st.occ) / 1000);
    return { key: 'info.workers', params: { busy: Math.round(busy), total: Math.round(w), ms: Math.round(st.occ) } };
  },
  inspect(sim, node) {
    const w = workersOf(sim, node);
    if (w === undefined) return undefined;
    const st = workersState(node);
    const out: Label[] = [{ key: 'inspect.workers', params: { total: Math.round(w) } }];
    if (st && sim.state.phase === 'wave') {
      const busy = Math.min(w, (node.arrivalRate * st.occ) / 1000);
      out.push({ key: 'inspect.workersBusy', params: { busy: Math.round(busy), total: Math.round(w), ms: Math.round(st.occ) } });
    }
    return out;
  },
};
