import type { Mechanic } from '../mechanic';
import { TICK_SEC } from '../sim';

/**
 * Cache failure modes for a cache component (params.kv, params.cacheStage = the stage it
 * answers). Per traffic type `params.cacheKey` says what is being looked up:
 * - 'hot'    one very popular key (a flash-sale product page);
 * - 'wide'   many keys;
 * - 'absent' keys that do not exist (crawlers, scanners): they never hit the cache.
 *
 * Events (target ignored, applies to every kv cache):
 * - 'cache-expire-hot'  the hot key expires: every request for it misses (cache breakdown).
 *   Config `singleFlight` lets one request rebuild the entry while the others wait for it.
 * - 'cache-expire-all'  many keys expire together (cache avalanche). Config `ttlJitter` adds
 *   random jitter to TTLs, so only a fraction of the keys expire at the same moment.
 * Both ramp the miss ratio back to normal over params.refill seconds (the cache refills).
 * Penetration: 'absent' keys miss every time; config `negativeCache` caches "not found" answers.
 */
interface Expiry {
  scope: 'hot' | 'all';
  startTick: number;
  ticks: number;
}

const BASE_HIT = 0.95;
/// Share of misses that still reach the database when requests for the same key are coalesced.
const COALESCED_KEEP = { hot: 0.02, all: 0.8 } as const;
const AVALANCHE_MISS = 0.9;
const AVALANCHE_MISS_JITTER = 0.25;
const NEGATIVE_HIT = 0.95;
const WAIT_FOR_REBUILD_MS = 40;

function expiries(sim: { state: { ext: Record<string, unknown> } }): Expiry[] {
  const ext = sim.state.ext;
  return (ext.flash as Expiry[] | undefined) ?? (ext.flash = [] as Expiry[]);
}

export const flash: Mechanic = {
  id: 'flash',
  eventKinds: ['cache-expire-hot', 'cache-expire-all'],
  timelineKinds: ['cache-expire'],
  onWaveStart(sim) {
    sim.state.ext.flash = [];
  },
  onEvent(sim, ev) {
    if (ev.kind !== 'cache-expire-hot' && ev.kind !== 'cache-expire-all') return false;
    expiries(sim).push({ scope: ev.kind === 'cache-expire-hot' ? 'hot' : 'all', startTick: sim.state.tick, ticks: Math.round((ev.duration ?? 6) / TICK_SEC) });
    for (const n of sim.state.nodes) if (sim.comp(n).params?.kv === true) sim.timeline('cache-expire', n.id, undefined, ev.kind === 'cache-expire-hot' ? 1 : 2);
    return true;
  },
  onServed(sim, node, b, stageId) {
    const def = sim.comp(node);
    if (def.params?.kv !== true || stageId === undefined || def.params.cacheStage !== stageId) return undefined;
    const tr = sim.content.traffic[b.type]!;
    const key = tr.params?.cacheKey;
    if (typeof key !== 'string') return undefined;
    if (b.meta?.background === true) return undefined;
    const baseMiss = 1 - (def.tiers[node.tier]!.hitRatio ?? BASE_HIT);
    let miss = baseMiss;
    let coalesced = 0;
    if (key === 'absent') {
      miss = node.config.negativeCache === true ? 1 - NEGATIVE_HIT : 1;
    } else {
      const tick = sim.state.tick;
      for (const e of expiries(sim)) {
        const f = (tick - e.startTick) / e.ticks;
        if (f < 0 || f >= 1) continue;
        const m0 = e.scope === 'hot' ? 1 : node.config.ttlJitter === true ? AVALANCHE_MISS_JITTER : AVALANCHE_MISS;
        const m = m0 * (1 - f);
        if (m <= miss) continue;
        const keep = node.config.singleFlight === true ? COALESCED_KEEP[e.scope] : 1;
        coalesced = Math.max(coalesced, (m - baseMiss) * (1 - keep));
        miss = Math.max(miss - 0, baseMiss + (m - baseMiss) * keep);
      }
    }
    const out = [];
    const hit = b.count * (1 - miss - coalesced);
    if (hit > 1e-12) out.push({ ...b, count: hit, stage: b.stage + 1 });
    // Requests that waited for another request's rebuild get the fresh value a bit later.
    if (coalesced > 1e-12) out.push({ ...b, count: b.count * coalesced, stage: b.stage + 1, latencyMs: b.latencyMs + WAIT_FOR_REBUILD_MS });
    if (miss > 1e-12) out.push({ ...b, count: b.count * miss });
    return out;
  },
  nodeInfo(sim, node) {
    if (sim.comp(node).params?.kv !== true || sim.state.phase !== 'wave') return undefined;
    const active = expiries(sim).some((e) => sim.state.tick - e.startTick < e.ticks);
    return active ? { key: 'info.cacheRefilling' } : undefined;
  },
};
