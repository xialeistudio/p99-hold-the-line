import type { Mechanic } from '../mechanic';
import { isStandalone, TICK_SEC, type Sim } from '../sim';
import type { Batch, NodeState, Scalar } from '../types';
import { blockLaunches } from './autoscale';
import { terminates } from './geopop';

/** Network state between regions (sim.state.ext.regions). Ticks are absolute sim ticks. */
interface RegionsState {
  jitterFactor: number;
  jitterUntil: number;
  /** Regions cut off from all others. */
  cuts: Array<{ region: string; until: number }>;
  /** Regions that lost power. */
  outages: Array<{ region: string; until: number }>;
}

const fresh = (): RegionsState => ({ jitterFactor: 1, jitterUntil: 0, cuts: [], outages: [] });
const stateOf = (sim: Sim): RegionsState | undefined => sim.state.ext.regions as RegionsState | undefined;

function ensure(sim: Sim): RegionsState {
  return stateOf(sim) ?? ((sim.state.ext.regions = fresh()) as RegionsState);
}

/** Round trips a brand-new connection needs before the first response: TCP, TLS 1.3, the request. */
const HANDSHAKE_TRIPS = 3;

/** Current round trip between two regions in ms, including a running `wan-jitter`. */
export function rttNow(sim: Sim, a: string | undefined, b: string | undefined): number {
  const st = stateOf(sim);
  return sim.rttMs(a, b) * (st && sim.state.tick < st.jitterUntil ? st.jitterFactor : 1);
}

/** Whether a network partition separates two regions right now. */
export function isCut(sim: Sim, a: string | undefined, b: string | undefined): boolean {
  if (!a || !b || a === b) return false;
  return stateOf(sim)?.cuts.some((c) => (c.region === a || c.region === b) && sim.state.tick < c.until) ?? false;
}

/** Cut a region off from all others for some seconds. */
export function cutRegion(sim: Sim, region: string, sec: number): void {
  ensure(sim).cuts.push({ region, until: sim.state.tick + Math.round(sec / TICK_SEC) });
  sim.timeline('partition-start', region);
}

/** Charge for data that crosses regions (level param `wanPrice`, per request). */
export function payTransfer(sim: Sim, requests: number): void {
  const price = Number(sim.level.params?.wanPrice ?? 0);
  if (price > 0 && requests > 0) sim.spend(requests * price);
}

/**
 * Add latency that is not queueing. When it is the largest delay the batch has seen, a slow request
 * is blamed on it (`cause`) instead of on a queue.
 */
export function addDelay(b: Batch, node: string, ms: number, cause: string): Batch {
  const hotter = ms > b.hotMs;
  return { ...b, latencyMs: b.latencyMs + ms, ...(hotter ? { hot: node, hotMs: ms, slowCause: cause } : {}) };
}

/** A copy of `meta` without some keys and with others set; undefined when nothing is left. */
export function retag(meta: Batch['meta'], drop: string[], set: Record<string, Scalar> = {}): Batch['meta'] {
  const out = { ...Object.fromEntries(Object.entries(meta ?? {}).filter(([k]) => !drop.includes(k))), ...set };
  return Object.keys(out).length ? out : undefined;
}

/** The region whose workers (nodes that provide a stage) served the most requests in this wave. */
function busiestRegion(sim: Sim): string {
  const served = (sim.level.regions ?? []).map(({ id }) => ({
    id,
    n: sim.state.nodes.reduce((a, x) => a + (sim.comp(x).provides.length > 0 && sim.regionOf(x) === id ? x.served : 0), 0),
  }));
  return served.reduce((a, b) => (b.n > a.n ? b : a)).id;
}

/** How many times this request crosses a link while it is served: serial database queries each pay a round trip. */
function tripsOf(sim: Sim, b: Batch): number {
  const tr = sim.content.traffic[b.type]!;
  return tr.stages[b.stage] === 'data' ? Number(tr.params?.dbTrips ?? 1) : 1;
}

/**
 * Regions (LevelDef.regions / rtt): what distance costs.
 * - A link between regions adds its whole round trip when a batch gets on it, times `dbTrips` (traffic
 *   param) while the request is waiting for its database queries.
 * - Level param `newConnShare`: that share of user requests opens a new connection and needs 3 round
 *   trips to the node that terminates it (the first regional node that is not a pass-through, see
 *   geopop.terminates). Later links reuse warm connections. Tag: `meta.conn`.
 * - Level param `wanPrice`: money per request that crosses.
 * - Global nodes (`params.global`) have no region; `meta.at` remembers where the request came from.
 *   `params.nearest` on one of them sends requests to the closest region that is still a target.
 * - Events: `wan-jitter` (params.factor), `region-partition` and `region-outage` (params.region;
 *   controlPlaneSec = how long no region can start new instances).
 *   Without a region the outage hits the one that has handled the most requests in this wave.
 *   Requests over a cut link fail with `partition-reject` unless another mechanic routed them away.
 */
export const regions: Mechanic = {
  id: 'regions',
  causes: ['cross-region', 'partition-reject'],
  slowCauses: ['cross-region'],
  eventKinds: ['wan-jitter', 'region-partition', 'region-outage'],
  timelineKinds: ['wan-jitter', 'partition-start', 'partition-heal', 'region-down', 'region-up'],
  onWaveStart(sim) {
    if (sim.level.regions) sim.state.ext.regions = fresh();
  },
  onWaveEnd(sim) {
    if (sim.level.regions) sim.state.ext.regions = fresh();
  },
  onEvent(sim, ev) {
    if (!sim.level.regions) return false;
    const until = sim.state.tick + Math.round((ev.duration ?? 0) / TICK_SEC);
    const region = String(ev.params?.region ?? (ev.kind === 'region-outage' ? busiestRegion(sim) : ''));
    const st = ensure(sim);
    if (ev.kind === 'wan-jitter') {
      st.jitterFactor = Number(ev.params?.factor ?? 2);
      st.jitterUntil = until;
      sim.timeline('wan-jitter', '', undefined, st.jitterFactor);
      return true;
    }
    if (ev.kind === 'region-partition') {
      cutRegion(sim, region, ev.duration ?? 0);
      return true;
    }
    if (ev.kind === 'region-outage') {
      st.outages.push({ region, until });
      sim.timeline('region-down', region);
      const blockSec = Number(ev.params?.controlPlaneSec ?? 0);
      if (blockSec > 0) blockLaunches(sim, sim.state.tick + Math.round(blockSec / TICK_SEC));
      for (const n of sim.state.nodes) {
        const def = sim.comp(n);
        if (def.source || isStandalone(def) || sim.regionOf(n) !== region) continue;
        n.down = true;
        n.downSinceTick = sim.state.tick;
        n.downUntilTick = until;
        sim.dropQueue(n, 'node-down');
      }
      return true;
    }
    return false;
  },
  preTick(sim) {
    const st = stateOf(sim);
    if (!st) return;
    const expire = (list: RegionsState['cuts'], kind: string) =>
      list.filter((x) => {
        if (sim.state.tick < x.until) return true;
        sim.timeline(kind, x.region);
        return false;
      });
    if (st.cuts.length) st.cuts = expire(st.cuts, 'partition-heal');
    if (st.outages.length) st.outages = expire(st.outages, 'region-up');
  },
  filterTargets(sim, node, links, b) {
    if (!sim.comp(node).params?.nearest || links.length < 2) return undefined;
    const at = sim.regionOf(node) ?? (b.meta?.at as string | undefined);
    const far = (to: string) => {
      const t = sim.node(to);
      const r = t && sim.regionOf(t);
      return isCut(sim, at, r) ? Infinity : rttNow(sim, at, r);
    };
    const best = Math.min(...links.map((l) => far(l.to)));
    return links.filter((l) => far(l.to) === best);
  },
  onLink(sim, _link, from, to, b) {
    if (!sim.level.regions) return undefined;
    const here = sim.regionOf(from) ?? (b.meta?.at as string | undefined);
    const there = sim.regionOf(to);
    if (isCut(sim, here, there)) {
      sim.bad(from.id, b.count, 'partition-reject', b);
      return [];
    }
    const rtt = rttNow(sim, here, there);
    const ends = terminates(sim, to, b);
    if (rtt > 0) payTransfer(sim, b.count);
    const share = Number(sim.level.params?.newConnShare ?? 0);
    const out = (part: Batch, opening: boolean): Batch => {
      const meta = retag(part.meta, ['conn', 'at'], { ...(opening && !ends ? { conn: true } : {}), ...(!there && here ? { at: here } : {}) });
      const next = { ...part, meta };
      return rtt > 0 ? addDelay(next, from.id, rtt * (opening ? HANDSHAKE_TRIPS : tripsOf(sim, b)), 'cross-region') : next;
    };
    // Only user connections are opened here, and only the split that makes a difference is made.
    if (sim.comp(from).source && share > 0 && (rtt > 0 || !ends)) {
      return [out({ ...b, count: b.count * share }, true), out({ ...b, count: b.count * (1 - share) }, false)];
    }
    if (rtt === 0 && !b.meta && there) return undefined;
    return [out(b, b.meta?.conn === true)];
  },
  linkInfo(sim, link) {
    if (!sim.level.regions) return undefined;
    const region = (id: string) => {
      const n: NodeState | undefined = sim.node(id);
      return n && sim.regionOf(n);
    };
    const [a, b] = [region(link.from), region(link.to)];
    if (isCut(sim, a, b)) return { broken: true, label: { key: 'ch9.link.cut' } };
    const ms = rttNow(sim, a, b);
    return ms > 0 ? { label: { key: 'ch9.link.rtt', params: { ms: Math.round(ms) } } } : undefined;
  },
};
