import type { Mechanic } from '../mechanic';
import { TICK_SEC, type Sim } from '../sim';
import type { Batch, NodeState } from '../types';

/**
 * Multi-tenancy: traffic types with `params.tenant` belong to a tenant whose contract is
 * `params.contractQps` requests per second.
 *
 * - Quota gate (`params.quotaGate`, config `quotaMode`, `limitQps` = total admitted):
 *   global = only the total counts, everyone is cut by the same share; hard = each tenant is capped
 *   at its contract; fair-share = contracts first, then the rest of the limit is lent to the
 *   tenants that want more, max-min fair. Shares come from smoothed arrival rates, so the result
 *   does not depend on the order in which tenants arrive.
 * - Tenant router (`params.tenantRouter`): the tenant with the largest contract goes to the last
 *   link, everyone else to the first.
 *
 * Accounting: requests a tenant loses are first counted against what it sent above its contract
 * (`burst-denied` if the system had room for them, else `over-quota`); only the rest are contract
 * requests that should have been served (`tenant-starved`). Slow requests are `noisy-slow` while
 * some tenant is above its contract.
 */
interface TenantRate {
  tick: number;
  rate: number;
  /** Requests above contract that have not been accounted for yet. */
  excess: number;
}

interface GateState {
  tick: Record<string, number>;
  rate: Record<string, number>;
  /** Share of each type to admit. */
  admit: Record<string, number>;
  /** Share of the refused excess that the system had room for. */
  idle: number;
}

const ALPHA = 0.3;
/** The gate reacts within a tick or two: a slower one would let the first seconds of a burst through. */
const GATE_ALPHA = 0.8;
/** Unused excess is forgotten after this long. */
const EXCESS_SEC = 2;
/** Losses are only traffic above contract if the tenant is clearly above it. */
const OVER = 1.05;
/** Load a database can carry with acceptable latency; beyond it there is no idle capacity to lend. */
const USABLE = 0.85;

function rates(sim: Sim): Record<string, TenantRate> {
  return (sim.state.ext.tenancy ??= {}) as Record<string, TenantRate>;
}

function contractOf(sim: Sim, type: string): number | undefined {
  const p = sim.content.traffic[type]?.params;
  return p?.tenant !== undefined ? Number(p.contractQps ?? 0) : undefined;
}

function gate(n: NodeState): GateState {
  return (n.ext.tenancy ??= { tick: {}, rate: {}, admit: {}, idle: 0 }) as GateState;
}

/** The type of the tenant with the largest contract in this level (first one on a tie). */
function biggest(sim: Sim): string | undefined {
  let best: string | undefined;
  for (const w of sim.level.waves) for (const s of w.traffic) {
    const c = contractOf(sim, s.type);
    if (c !== undefined && (best === undefined || c > contractOf(sim, best)!)) best = s.type;
  }
  return best;
}

/** Give each demand its share of `total`: small demands in full, the others the same amount. */
export function waterFill(demand: readonly number[], total: number): number[] {
  const out = demand.map(() => 0);
  let left = Math.max(0, total);
  const order = demand.map((_, i) => i).sort((a, b) => demand[a]! - demand[b]! || a - b);
  order.forEach((i, k) => {
    out[i] = Math.min(demand[i]!, left / (order.length - k));
    left -= out[i]!;
  });
  return out;
}

/** Requests per second each tenant may pass, for the given mode. */
export function allocate(mode: string, rate: readonly number[], contract: readonly number[], limit: number): number[] {
  const total = rate.reduce((a, x) => a + x, 0);
  if (mode === 'global') return rate.map((r) => (total > limit ? (r * limit) / total : r));
  const base = rate.map((r, i) => Math.min(r, contract[i]!));
  const sum = base.reduce((a, x) => a + x, 0);
  if (sum >= limit) return base.map((x) => (x * limit) / sum);
  if (mode === 'hard') return base;
  const extra = waterFill(rate.map((r, i) => r - base[i]!), limit - sum);
  return base.map((x, i) => x + extra[i]!);
}

/** Capacity of the weakest stage behind a node: the total of the reachable nodes that provide it. */
function capacityBehind(sim: Sim, node: NodeState): number {
  const seen = new Set<string>();
  const stack = [node.id];
  const byStage: Record<string, number> = {};
  while (stack.length) {
    for (const l of sim.outLinks(stack.pop()!)) {
      if (seen.has(l.to)) continue;
      seen.add(l.to);
      stack.push(l.to);
      const n = sim.node(l.to)!;
      if (!n.down) for (const s of sim.comp(n).provides) byStage[s] = (byStage[s] ?? 0) + sim.capacity(n);
    }
  }
  return Math.min(Infinity, ...Object.values(byStage));
}

/** Account for `count` lost requests of a tenant. `idle` = share of the excess there was room for. */
function lose(sim: Sim, nodeId: string, type: string, count: number, idle: number): void {
  const t = rates(sim)[type];
  const over = Math.min(count, t?.excess ?? 0);
  if (t) t.excess -= over;
  sim.bad(nodeId, over * idle, 'burst-denied');
  sim.bad(nodeId, over * (1 - idle), 'over-quota');
  sim.bad(nodeId, count - over, 'tenant-starved');
}

const LOSSES = new Set(['queue-full', 'timeout', 'node-down', 'overload', 'pool-exhausted']);

export const tenancy: Mechanic = {
  id: 'tenancy',
  causes: ['tenant-starved', 'over-quota', 'burst-denied', 'noisy-slow'],
  causeWeights: { 'over-quota': 0.01, 'burst-denied': 0.15 },
  // Refusing what is above contract is the gate doing its job, not an error of the service.
  nonErrorCauses: ['over-quota'],
  slowCauses: ['noisy-slow'],
  timelineKinds: ['tenant-over-quota'],
  onWaveStart(sim) {
    sim.state.ext.tenancy = {};
    for (const n of sim.state.nodes) delete n.ext.tenancy;
  },
  onLink(sim, _link, from, _to, b) {
    // Offered load per tenant, measured where it enters.
    if (!sim.comp(from).source || contractOf(sim, b.type) === undefined) return undefined;
    (rates(sim)[b.type] ??= { tick: 0, rate: 0, excess: 0 }).tick += b.count;
    return undefined;
  },
  preTick(sim) {
    for (const [type, t] of Object.entries(rates(sim))) {
      const c = contractOf(sim, type)!;
      t.rate = t.rate * (1 - ALPHA) + (t.tick / TICK_SEC) * ALPHA;
      t.tick = 0;
      const over = Math.max(0, t.rate - c);
      t.excess = Math.min(over * EXCESS_SEC, t.excess + over * TICK_SEC);
      const key = `tenant|${type}`;
      if (t.rate > c * 1.5 && !sim.state.stats.seen[key]) {
        sim.state.stats.seen[key] = true;
        const src = sim.waveDef()?.traffic.find((s) => s.type === type)?.from;
        if (src) sim.timeline('tenant-over-quota', src, undefined, Math.round(c));
      }
    }
  },
  beforeServe(sim, node) {
    if (sim.comp(node).params?.quotaGate !== true) return;
    const st = gate(node);
    const types = Object.keys(st.tick);
    for (const t of types) {
      st.rate[t] = (st.rate[t] ?? 0) * (1 - GATE_ALPHA) + (st.tick[t]! / TICK_SEC) * GATE_ALPHA;
      st.tick[t] = 0;
    }
    const rate = types.map((t) => st.rate[t]!);
    const contract = types.map((t) => contractOf(sim, t)!);
    const limit = typeof node.config.limitQps === 'number' ? node.config.limitQps : Infinity;
    const pass = allocate(String(node.config.quotaMode ?? 'global'), rate, contract, limit);
    types.forEach((t, i) => (st.admit[t] = rate[i]! > 1e-9 ? pass[i]! / rate[i]! : 1));
    const sum = (xs: number[]) => xs.reduce((a, x) => a + x, 0);
    const refused = sum(rate) - sum(pass);
    // Measured at the bottleneck, not at the limit: a limit set too low leaves capacity idle as well.
    const room = Math.max(0, capacityBehind(sim, node) * USABLE - sum(pass));
    st.idle = refused > 1e-9 ? Math.min(1, room / refused) : 0;
  },
  onArrive(sim, node, b: Batch) {
    if (sim.comp(node).params?.quotaGate !== true || node.down || contractOf(sim, b.type) === undefined) return undefined;
    const st = gate(node);
    st.tick[b.type] = (st.tick[b.type] ?? 0) + b.count;
    const keep = b.count * (st.admit[b.type] ?? 1);
    if (keep >= b.count - 1e-9) return undefined;
    lose(sim, node.id, b.type, b.count - keep, st.idle);
    return keep > 1e-9 ? { ...b, count: keep } : null;
  },
  weights(sim, node, links, b) {
    if (sim.comp(node).params?.tenantRouter !== true || links.length < 2 || contractOf(sim, b.type) === undefined) return undefined;
    const to = b.type === biggest(sim) ? links.length - 1 : 0;
    return links.map((_, i) => (i === to ? 1 : 0));
  },
  interceptBad(sim, nodeId, count, cause, b) {
    if (!LOSSES.has(cause) || contractOf(sim, b.type) === undefined) return 0;
    lose(sim, nodeId, b.type, count, 0);
    return count;
  },
  slowCauseOf(sim, _nodeId, b) {
    if (contractOf(sim, b.type) === undefined) return undefined;
    const noisy = Object.entries(rates(sim)).some(([type, t]) => t.rate > contractOf(sim, type)! * OVER);
    return noisy ? 'noisy-slow' : undefined;
  },
  nodeInfo(sim, node) {
    for (const l of sim.inLinks(node.id)) {
      const from = sim.node(l.from);
      if (!from || sim.comp(from).params?.tenantRouter !== true) continue;
      const out = sim.outLinks(from.id);
      if (out.length > 1 && out[out.length - 1]!.id === l.id) return { key: 'info.dedicated-tenant', params: { tenant: String(sim.content.traffic[biggest(sim) ?? '']?.params?.tenant ?? '') } };
    }
    return undefined;
  },
  inspect(sim, node) {
    if (sim.comp(node).params?.quotaGate !== true || sim.state.phase !== 'wave') return undefined;
    const st = gate(node);
    return Object.keys(st.rate).map((t) => ({
      key: 'inspect.tenant-share',
      params: { tenant: String(sim.content.traffic[t]!.params!.tenant), pass: Math.round(st.rate[t]! * (st.admit[t] ?? 1)), sent: Math.round(st.rate[t]!), quota: contractOf(sim, t)! },
    }));
  },
};
