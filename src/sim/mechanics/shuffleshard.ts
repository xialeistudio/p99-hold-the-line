import type { Mechanic } from '../mechanic';
import { TICK_SEC, type Sim } from '../sim';
import type { Batch, NodeState } from '../types';

/**
 * Workload isolation between customers that share a pool of workers.
 *
 * A router (`params.shardAssigner`, `params.clients` = number of equally large customers) sends
 * each customer to a subset of its downstream workers (`params.shardWorker`):
 * - config `isolation`: none = any healthy worker; fixed = workers are cut into groups of
 *   `shardSize` in link order (a remainder joins the last group); shuffle = every customer gets its
 *   own combination of `shardSize` workers, spread evenly.
 * - config `shardFailover`: requests for a crashed worker go to the live workers of the same
 *   customer instead, `params.failoverMs` later.
 *
 * Event 'poison-tenant' (params.client): for `duration` seconds that customer's requests crash the
 * workers that process them, one per CRASH_SEC. Crashed workers stay down until RESTART_SEC after
 * the last bad request.
 *
 * Losses on the live workers while others are down are `survivor-overload` / `survivor-slow`.
 * Customers are never simulated one by one: the router turns the assignment into a share per link.
 */
interface PoisonState {
  client: number;
  /** Last tick with bad requests. */
  until: number;
  nextCrash: number;
}

const CRASH_SEC = 1;
const RESTART_SEC = 3;

/** Workers (by index) of each of `clients` customers. Pure and deterministic. */
export function assign(mode: string, workers: number, size: number, clients: number): number[][] {
  const all = Array.from({ length: workers }, (_, i) => i);
  if (workers === 0) return Array.from({ length: clients }, () => []);
  if (mode === 'fixed') {
    const groups = Math.max(1, Math.floor(workers / size));
    return Array.from({ length: clients }, (_, c) => all.filter((i) => Math.min(groups - 1, Math.floor(i / size)) === c % groups));
  }
  if (mode !== 'shuffle' || workers <= size) return Array.from({ length: clients }, () => all);
  const combos = combinations(workers, size);
  const load = all.map(() => 0);
  let pool: number[][] = [];
  return Array.from({ length: clients }, () => {
    if (pool.length === 0) pool = [...combos];
    // Least-used workers first, so the load stays even; every combination once before repeating.
    let best = 0;
    let bestCost = Infinity;
    pool.forEach((combo, i) => {
      const cost = combo.reduce((a, w) => a + load[w]! ** 2 + load[w]!, 0);
      if (cost < bestCost - 1e-9) [best, bestCost] = [i, cost];
    });
    const [combo] = pool.splice(best, 1);
    for (const w of combo!) load[w]!++;
    return combo!;
  });
}

function combinations(n: number, k: number, from = 0): number[][] {
  if (k === 0) return [[]];
  const out: number[][] = [];
  for (let i = from; i <= n - k; i++) for (const rest of combinations(n, k - 1, i + 1)) out.push([i, ...rest]);
  return out;
}

/** assign() is pure, so its results can be shared. */
const memo = new Map<string, number[][]>();
function table(mode: string, workers: number, size: number, clients: number): number[][] {
  const key = `${mode}|${workers}|${size}|${clients}`;
  let t = memo.get(key);
  if (!t) memo.set(key, (t = assign(mode, workers, size, clients)));
  return t;
}

export interface Shares {
  /** Per worker: share of all requests that goes there directly, and after a failover. */
  direct: number[];
  moved: number[];
  /** Share of customers with no live worker left. */
  lost: number;
}

/** Split the traffic of `clients` equal customers over workers, some of which are down. */
export function shares(assigned: readonly number[][], down: readonly boolean[], failover: boolean, skip = -1): Shares {
  const direct = down.map(() => 0);
  const moved = down.map(() => 0);
  let lost = 0;
  const each = 1 / assigned.length;
  assigned.forEach((ws, c) => {
    if (c === skip) return;
    const live = ws.filter((w) => !down[w]);
    if (live.length === 0) return void (lost += each);
    for (const w of ws) {
      if (!down[w] || !failover) direct[w]! += each / ws.length;
      else for (const l of live) moved[l]! += each / ws.length / live.length;
    }
  });
  return { direct, moved, lost };
}

function poison(sim: Sim): PoisonState | undefined {
  return sim.state.ext.shuffleshard as PoisonState | undefined;
}

const isRouter = (sim: Sim, n: NodeState) => sim.comp(n).params?.shardAssigner === true;

/** Whether some worker is down, so the others carry its traffic. */
const crashed = (sim: Sim) => sim.state.nodes.some((n) => n.down && sim.comp(n).params?.shardWorker === true);

function workersBehind(sim: Sim, router: NodeState): NodeState[] {
  return sim.outLinks(router.id).map((l) => sim.node(l.to)!);
}

function tableFor(sim: Sim, router: NodeState, workers: number): number[][] {
  return table(String(router.config.isolation ?? 'none'), workers, Number(router.config.shardSize ?? 2), Number(sim.comp(router).params?.clients ?? 1));
}

export const shuffleshard: Mechanic = {
  id: 'shuffleshard',
  causes: ['worker-poisoned', 'shard-down', 'poison-self', 'survivor-overload', 'survivor-slow'],
  slowCauses: ['survivor-slow'],
  causeWeights: { 'poison-self': 0.1 },
  timelineKinds: ['poison-start', 'worker-crash'],
  eventKinds: ['poison-tenant'],
  onWaveStart(sim) {
    delete sim.state.ext.shuffleshard;
  },
  onEvent(sim, ev) {
    if (ev.kind !== 'poison-tenant') return false;
    const until = sim.state.tick + Math.round((ev.duration ?? 0) / TICK_SEC);
    sim.state.ext.shuffleshard = { client: Number(ev.params?.client ?? 0), until, nextCrash: 0 } satisfies PoisonState;
    const router = sim.state.nodes.find((n) => isRouter(sim, n));
    if (router) sim.timeline('poison-start', router.id);
    return true;
  },
  preTick(sim) {
    const p = poison(sim);
    if (!p || sim.state.tick > p.until) return;
    // Workers that already crashed keep crashing on restart while the bad requests continue.
    for (const n of sim.state.nodes) {
      if (n.down && sim.comp(n).params?.shardWorker === true) n.downUntilTick = sim.state.tick + Math.round(RESTART_SEC / TICK_SEC);
    }
  },
  onServed(sim, node, b) {
    if (!isRouter(sim, node)) return undefined;
    const workers = workersBehind(sim, node);
    if (workers.length === 0) return undefined;
    const p = poison(sim);
    const active = p !== undefined && sim.state.tick <= p.until;
    const mode = String(node.config.isolation ?? 'none');
    const down = workers.map((w) => w.down);
    const t = tableFor(sim, node, workers.length);
    // Without isolation the router simply uses whatever is alive, like any load balancer.
    const s = shares(t, down, mode === 'none' || node.config.shardFailover === true, active ? p.client : -1);
    const out: Batch[] = [];
    const send = (w: NodeState, share: number, extraMs: number, bad = false) => {
      if (share <= 0) return;
      out.push({ ...b, count: b.count * share, latencyMs: b.latencyMs + extraMs, meta: { ...b.meta, worker: w.id, ...(bad ? { crash: 1 } : {}) } });
    };
    const failoverMs = mode === 'none' ? 0 : Number(sim.comp(node).params?.failoverMs ?? 0);
    workers.forEach((w, i) => {
      send(w, s.direct[i]!, 0);
      send(w, s.moved[i]!, failoverMs);
    });
    // The bad customer is still cut off while its own workers restart.
    if (!active && p !== undefined && s.lost > 0 && t[p.client]!.every((w) => down[w])) {
      const own = Math.min(s.lost, 1 / t.length);
      s.lost -= own;
      sim.bad(node.id, b.count * own, 'poison-self');
    }
    if (s.lost > 0) sim.bad(node.id, b.count * s.lost, 'shard-down', { ...b, count: b.count * s.lost });
    if (active) {
      const mine = t[p.client]!;
      const live = mine.filter((w) => !down[w]);
      const share = 1 / t.length;
      for (const w of live) send(workers[w]!, share / live.length, 0, true);
      if (live.length === 0) sim.bad(node.id, b.count * share, 'poison-self');
    }
    return out;
  },
  weights(sim, node, links, b) {
    const to = b.meta?.worker;
    if (!isRouter(sim, node) || typeof to !== 'string') return undefined;
    return links.map((l) => (l.to === to ? 1 : 0));
  },
  onArrive(sim, node, b) {
    if (b.meta?.crash !== 1 || sim.comp(node).params?.shardWorker !== true) return undefined;
    const p = poison(sim);
    sim.bad(node.id, b.count, 'poison-self');
    if (p && !node.down && sim.state.tick >= p.nextCrash) {
      p.nextCrash = sim.state.tick + Math.round(CRASH_SEC / TICK_SEC);
      node.down = true;
      node.downSinceTick = sim.state.tick;
      node.downUntilTick = sim.state.tick + Math.round(RESTART_SEC / TICK_SEC);
      sim.timeline('worker-crash', node.id);
      sim.dropQueue(node, 'node-down');
    }
    return null;
  },
  interceptBad(sim, nodeId, count, cause) {
    const n = sim.node(nodeId);
    if (!n || sim.comp(n).params?.shardWorker !== true) return 0;
    if (cause === 'node-down') sim.bad(nodeId, count, 'worker-poisoned');
    else if ((cause === 'queue-full' || cause === 'timeout') && crashed(sim)) sim.bad(nodeId, count, 'survivor-overload');
    else return 0;
    return count;
  },
  slowCauseOf(sim, nodeId) {
    const n = sim.node(nodeId);
    return n && sim.comp(n).params?.shardWorker === true && crashed(sim) ? 'survivor-slow' : undefined;
  },
  inspect(sim, node) {
    if (!isRouter(sim, node)) return undefined;
    const n = sim.outLinks(node.id).length;
    if (n === 0) return undefined;
    const t = tableFor(sim, node, n);
    const reach = t[0]!.length;
    const same = new Set(t.map((ws) => ws.join())).size;
    return [{ key: 'inspect.isolation', params: { reach, total: n, sets: same } }];
  },
};
