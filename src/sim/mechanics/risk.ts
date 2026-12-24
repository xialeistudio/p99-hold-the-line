import type { Mechanic } from '../mechanic';
import type { Sim } from '../sim';
import { TICK_SEC } from '../sim';
import type { Batch, NodeState } from '../types';
import { publishedUntil } from './stream';

/**
 * Real-time risk scoring (chapter 7). A risk engine (`params.riskEngine`, stage 'risk') scores every
 * payment from features such as "how often was this card used in the last seconds".
 * - Connected to a result store it reads one precomputed row per payment ('feature-read'), waiting at
 *   most `lookupTimeoutMs` for it.
 * - Otherwise it computes them: `featureScans` (level param) queries per payment on the database,
 *   and the payment waits as long as those queries queue.
 * Wave event 'fraud-campaign' marks the start of an attack with stolen cards (traffic
 * `params.stolen`). It is recognised once the features cover `detectAfterSec` of it; from then on
 * BLOCK_RATE of the stolen payments are blocked, which is what the business wants (good). Stolen
 * payments that get through are fraud-loss. Features older than `featureMaxLagSec` are out of date;
 * config `staleFeaturePolicy` then lets payments through on the old ones (allow) or asks for a second
 * check (challenge), which stops thieves and annoys customers ('challenged').
 */
interface Campaign {
  start: number;
  caught: boolean;
}

const BLOCK_RATE = 0.95;
const FEATURE_TYPES = ['feature-read', 'feature-scan'];

const clock = (sim: Sim): number => sim.state.waveTick * TICK_SEC;
const campaigns = (sim: Sim): Campaign[] => (sim.state.ext.fraud ??= []) as Campaign[];
const level = (sim: Sim, key: string, fallback: number): number => Number(sim.level.params?.[key] ?? fallback);
const isEngine = (sim: Sim, n: NodeState): boolean => !!sim.comp(n).params?.riskEngine;

const targets = (sim: Sim, n: NodeState): NodeState[] => sim.outLinks(n.id).flatMap((l) => sim.node(l.to) ?? []);
const featureStore = (sim: Sim, engine: NodeState): NodeState | undefined => targets(sim, engine).find((t) => sim.comp(t).params?.resultStore);

/** Databases that answer the engine's own feature queries, also behind proxies or anything else on the way. */
function scanNodes(sim: Sim, from: NodeState): NodeState[] {
  const found = targets(sim, from).flatMap((t) => {
    const def = sim.comp(t);
    if (def.provides.includes('data')) return def.params?.serves === undefined ? [t] : [];
    return scanNodes(sim, t);
  });
  if (!sim.comp(from).params?.rwSplit) return found;
  const replicas = found.filter((x) => sim.comp(x).params?.role === 'replica');
  return replicas.length ? replicas : found;
}

/** Seconds by which the engine's features trail reality. */
export function featureLagSec(sim: Sim, engine: NodeState): number {
  const store = featureStore(sim, engine);
  return store ? clock(sim) - publishedUntil(store) : 0;
}
const isStale = (sim: Sim, engine: NodeState): boolean => featureLagSec(sim, engine) > level(sim, 'featureMaxLagSec', 7);

const behindTheScenes = (type: string, count: number): Batch => ({
  type,
  count,
  stage: 0,
  latencyMs: 0,
  jitterMs: 0,
  hot: null,
  hotMs: 0,
  meta: { background: true },
});

export const risk: Mechanic = {
  id: 'risk',
  causes: ['fraud-loss', 'feature-scan-overload', 'feature-scan-slow', 'challenged'],
  causeWeights: { 'fraud-loss': 3, challenged: 0.05 },
  nonErrorCauses: ['challenged'],
  slowCauses: ['feature-scan-slow'],
  timelineKinds: ['fraud-start', 'fraud-detected', 'features-stale'],
  eventKinds: ['fraud-campaign'],

  onWaveStart(sim) {
    delete sim.state.ext.fraud;
    delete sim.state.ext.staleLogged;
  },
  onEvent(sim, ev) {
    if (ev.kind !== 'fraud-campaign') return false;
    campaigns(sim).push({ start: clock(sim), caught: false });
    const engine = sim.state.nodes.find((n) => isEngine(sim, n));
    if (engine) sim.timeline('fraud-start', engine.id);
    return true;
  },
  preTick(sim) {
    const open = (sim.state.ext.fraud as Campaign[] | undefined)?.filter((c) => !c.caught) ?? [];
    const engine = sim.state.nodes.find((n) => isEngine(sim, n));
    if (!engine) return;
    for (const c of open) {
      const seen = clock(sim) - featureLagSec(sim, engine);
      if (seen < c.start + level(sim, 'detectAfterSec', 1)) continue;
      c.caught = true;
      sim.timeline('fraud-detected', engine.id, undefined, Math.round(clock(sim) - c.start));
    }
    if (!sim.state.ext.staleLogged && isStale(sim, engine)) {
      sim.state.ext.staleLogged = true;
      sim.timeline('features-stale', engine.id);
    }
  },

  onServed(sim, node, b, stageId) {
    if (b.meta?.settled === 1 && stageId === 'data' && sim.comp(node).params?.role === 'primary') {
      // Settled payments are still written, so their change events must feed the features too
      // (datapath leaves background writes out).
      for (const sink of targets(sim, node)) {
        const p = sim.comp(sink).params;
        if (p?.cdcSink) sim.schedule(sink.id, behindTheScenes('cdc-event', b.count), Number(p.lagSec ?? 1));
      }
      return undefined;
    }
    if (!isEngine(sim, node) || stageId !== 'risk' || b.meta?.background === true) return undefined;
    let pay = b;
    const store = featureStore(sim, node);
    if (store) {
      sim.route(node, behindTheScenes('feature-read', b.count));
      // A busy store must not hold up payments: the engine gives up on a refresh and scores with what it has.
      const ms = Math.min(store.waitMs + sim.serviceMs(store), Number(sim.comp(node).params?.lookupTimeoutMs ?? Infinity));
      pay = { ...b, latencyMs: b.latencyMs + ms, ...(ms > b.hotMs ? { hot: store.id, hotMs: ms, slowCause: undefined } : {}) };
    } else {
      const dbs = scanNodes(sim, node);
      if (dbs.length) {
        sim.route(node, behindTheScenes('feature-scan', b.count * level(sim, 'featureScans', 10)));
        const worst = dbs.reduce((a, d) => (d.waitMs > a.waitMs ? d : a));
        const ms = worst.waitMs + sim.serviceMs(worst);
        pay = { ...b, latencyMs: b.latencyMs + ms, ...(ms > b.hotMs ? { hot: worst.id, hotMs: ms, slowCause: 'feature-scan-slow' } : {}) };
      }
    }
    const traffic = sim.content.traffic[b.type]!;
    const challenge = isStale(sim, node) && node.config.staleFeaturePolicy === 'challenge';
    // The database still books payments whose outcome for the user is already decided here.
    const settled = (count: number): Batch => ({ ...pay, count, meta: { ...pay.meta, background: true, settled: 1 } });
    if (!traffic.params?.stolen) {
      if (!challenge) return [pay];
      sim.bad(node.id, b.count, 'challenged');
      sim.earn(b.count * traffic.price);
      return [settled(b.count)];
    }
    const now = clock(sim);
    const current = campaigns(sim).filter((c) => c.start <= now).at(-1);
    const blocked = b.count * (challenge ? 1 : current?.caught ? BLOCK_RATE : 0);
    if (blocked > 0) sim.good(blocked);
    const through = b.count - blocked;
    if (through <= 1e-9) return [];
    sim.bad(node.id, through, 'fraud-loss');
    return [settled(through)];
  },

  interceptBad(sim, nodeId, count, cause, b) {
    if (b.meta?.settled === 1 || (b.meta?.background === true && FEATURE_TYPES.includes(b.type))) return count;
    if (cause !== 'queue-full' && cause !== 'timeout') return 0;
    if (!sim.content.traffic[b.type]?.stages.includes('risk')) return 0;
    const engine = sim.state.nodes.find((n) => isEngine(sim, n));
    if (!engine || featureStore(sim, engine)) return 0;
    if (b.slowCause !== 'feature-scan-slow' && !scanNodes(sim, engine).some((n) => n.id === nodeId)) return 0;
    sim.bad(nodeId, count, 'feature-scan-overload');
    return count;
  },
  slowCauseOf(sim, nodeId, b) {
    if (!sim.content.traffic[b.type]?.stages.includes('risk')) return undefined;
    const engine = sim.state.nodes.find((n) => isEngine(sim, n));
    return engine && !featureStore(sim, engine) && scanNodes(sim, engine).some((n) => n.id === nodeId) ? 'feature-scan-slow' : undefined;
  },

  nodeInfo(sim, node) {
    if (!isEngine(sim, node) || sim.state.phase !== 'wave') return undefined;
    if (!featureStore(sim, node)) return { key: 'ch7.info.features-live' };
    return { key: isStale(sim, node) ? 'ch7.info.features-stale' : 'ch7.info.features', params: { lag: featureLagSec(sim, node).toFixed(0) } };
  },
};
