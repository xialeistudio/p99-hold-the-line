import type { Mechanic } from '../mechanic';
import { TICK_SEC } from '../sim';

/** Per-node runtime state (node.ext.failover). */
interface FoExt {
  /** Tick when the node first received traffic this wave (-1 = never). */
  since: number;
  wTick: number;
  writeRate: number;
}

function ext(node: { ext: Record<string, unknown> }): FoExt {
  let e = node.ext.failover as FoExt | undefined;
  if (!e) {
    e = { since: -1, wTick: 0, writeRate: 0 };
    node.ext.failover = e;
  }
  return e;
}

const COLD_FACTOR = 0.6;

/**
 * Two-data-center failover. Level params: `primaryPrefix` / `standbyPrefix` name the node-id
 * prefixes of the two sites.
 * - Wave event `dc-outage` (params.prefix, duration): every node of that site goes down.
 * - A global traffic manager (`params.gslb`, config `dcRouting`) steers traffic: primary-backup,
 *   active-active, or dc-b-only (manual cut-over). Health checks (`healthCheckSec`) take a dead
 *   site out after a delay; until then its share of requests fails.
 * - A standby site that has never taken traffic is cold: components with `params.warmupSec` serve
 *   at 60% capacity for that long after their first traffic.
 * - A database with `params.dcDb` and config `replication`: async loses the writes inside the
 *   replication lag when its site dies (data-loss); sync loses none but adds a cross-site round
 *   trip (`params.syncMs`) to every request it serves.
 */
export const failover: Mechanic = {
  id: 'failover',
  causes: ['data-loss'],
  causeWeights: { 'data-loss': 80 },
  eventKinds: ['dc-outage'],
  onWaveStart(sim) {
    for (const n of sim.state.nodes) n.ext.failover = { since: -1, wTick: 0, writeRate: 0 } satisfies FoExt;
  },
  onEvent(sim, ev) {
    if (ev.kind !== 'dc-outage') return false;
    const prefix = String(ev.params?.prefix ?? 'a-');
    const until = sim.state.tick + Math.round((ev.duration ?? 0) / TICK_SEC);
    for (const n of sim.state.nodes) {
      const def = sim.comp(n);
      if (def.source || !n.id.startsWith(prefix)) continue;
      if (def.params?.dcDb && n.config.replication === 'async') {
        sim.bad(n.id, ext(n).writeRate * Number(def.params.asyncLagSec ?? 1), 'data-loss');
      }
      n.down = true;
      n.downSinceTick = sim.state.tick;
      n.downUntilTick = until;
      sim.timeline('node-down', n.id);
      sim.dropQueue(n, 'node-down');
    }
    return true;
  },
  beforeServe(sim, node) {
    const e = ext(node);
    if (e.since < 0 && node.arrivalRate > 1) e.since = sim.state.tick;
    e.writeRate = e.writeRate * 0.8 + (e.wTick / TICK_SEC) * 0.2;
    e.wTick = 0;
  },
  capacity(sim, node) {
    const def = sim.comp(node);
    const warm = Number(def.params?.warmupSec ?? 0);
    if (!warm || !node.id.startsWith(String(sim.level.params?.standbyPrefix ?? '\u0000'))) return undefined;
    const since = ext(node).since;
    if (since >= 0 && (sim.state.tick - since) * TICK_SEC >= warm) return undefined;
    return def.tiers[node.tier]!.capacity * COLD_FACTOR;
  },
  serviceMs(sim, node) {
    const def = sim.comp(node);
    if (!def.params?.dcDb || node.config.replication !== 'sync') return undefined;
    return def.serviceMs + Number(def.params.syncMs ?? 0);
  },
  weights(sim, node, links) {
    if (!sim.comp(node).params?.gslb) return undefined;
    const mode = String(node.config.dcRouting ?? 'primary-backup');
    const primary = String(sim.level.params?.primaryPrefix ?? 'a-');
    const w = links.map((l) => {
      const isPrimary = l.to.startsWith(primary);
      return mode === 'active-active' ? 1 : mode === 'dc-b-only' ? (isPrimary ? 0 : 1) : isPrimary ? 1 : 0;
    });
    return w.some((x) => x > 0) ? w : w.map(() => 1);
  },
  onServed(sim, node, b) {
    if (sim.comp(node).params?.dcDb && sim.content.traffic[b.type]?.params?.op === 'write') ext(node).wTick += b.count;
    return undefined;
  },
};
