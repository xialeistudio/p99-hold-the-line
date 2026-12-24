import type { Mechanic } from '../mechanic';
import type { Sim } from '../sim';
import type { Batch, NodeState } from '../types';

/**
 * Caches in front of a model (component `params.answerCache`):
 * - 'exact': answers a prompt whose text was seen before (traffic `exact` = share of such prompts).
 * - 'semantic': answers a prompt that is similar enough to an earlier one. Config `simThreshold`
 *   sets how similar. Traffic `dup` = share that asks the same thing in other words, `near` = share
 *   that only looks alike and has a different answer: those hits are `wrong-answer`.
 *   Config `cacheScope: public` keeps personal traffic (`personal`) out of the shared cache.
 * A second cache behind the first sees only what the first did not match, so it adds nothing unless
 * it matches more loosely (batch meta `ch` / `cw`: shares already answered, correctly / wrongly).
 * Hits grow with the number of prompts seen (params.warmReq); the cache stays warm between waves.
 */

/** [similarity threshold, share of dup prompts matched, share of near prompts wrongly matched]. Game values. */
const CURVE: ReadonlyArray<readonly [number, number, number]> = [
  [0.8, 0.95, 0.9],
  [0.85, 0.9, 0.6],
  [0.9, 0.8, 0.25],
  [0.95, 0.55, 0.04],
  [0.99, 0.2, 0],
];

function at(threshold: number, col: 1 | 2): number {
  const last = CURVE[CURVE.length - 1]!;
  if (threshold <= CURVE[0]![0]) return CURVE[0]![col];
  for (let i = 1; i < CURVE.length; i++) {
    const [x1] = CURVE[i]!;
    const [x0] = CURVE[i - 1]!;
    if (threshold <= x1) return CURVE[i - 1]![col] + ((CURVE[i]![col] - CURVE[i - 1]![col]) * (threshold - x0)) / (x1 - x0);
  }
  return last[col];
}

interface CacheState {
  /** Prompts stored so far. */
  seen: number;
  /** Smoothed hit ratio, for display. */
  hit: number;
}

const num = (v: unknown): number => (typeof v === 'number' ? v : 0);
const kind = (sim: Sim, node: NodeState) => sim.comp(node).params?.answerCache;

/** Shares of a request type answered correctly and wrongly by a warm cache; undefined if it bypasses the cache. */
function ratios(sim: Sim, node: NodeState, b: Batch): { hit: number; wrong: number } | undefined {
  const t = sim.content.traffic[b.type]?.params ?? {};
  if (kind(sim, node) === 'exact') return { hit: num(t.exact), wrong: 0 };
  if (t.personal === true && node.config.cacheScope === 'public') return undefined;
  const th = num(node.config.simThreshold);
  return { hit: num(t.dup) * at(th, 1), wrong: num(t.near) * at(th, 2) };
}

export const semcache: Mechanic = {
  id: 'semcache',
  causes: ['wrong-answer'],
  // Someone else's answer breaks a hard requirement; a fast 200 response hides it from monitoring.
  causeWeights: { 'wrong-answer': 5 },
  nonErrorCauses: ['wrong-answer'],

  onServed(sim, node, b) {
    if (kind(sim, node) === undefined || b.stage >= sim.content.traffic[b.type]!.stages.length) return undefined;
    const r = ratios(sim, node, b);
    if (!r) return undefined;
    const st = (node.ext.semcache as CacheState | undefined) ?? { seen: 0, hit: 0 };
    node.ext.semcache = st;
    const warm = Math.min(1, st.seen / Math.max(1, num(sim.comp(node).params?.warmReq)));
    // Shares of the original stream that caches in front of this one already answered.
    const h0 = num(b.meta?.ch);
    const w0 = num(b.meta?.cw);
    const left = 1 - h0 - w0;
    const hit = (b.count * Math.max(0, r.hit * warm - h0)) / left;
    const wrong = (b.count * Math.max(0, r.wrong * warm - w0)) / left;
    const miss = b.count - hit - wrong;
    st.seen += miss;
    st.hit = st.hit * 0.95 + ((hit + wrong) / b.count) * 0.05;
    if (wrong > 0) sim.bad(node.id, wrong, 'wrong-answer');
    const out: Batch[] = [];
    if (hit > 0) out.push({ ...b, count: hit, stage: b.stage + 1 });
    if (miss > 0) out.push({ ...b, count: miss, meta: { ...b.meta, ch: Math.max(h0, r.hit * warm), cw: Math.max(w0, r.wrong * warm) } });
    return out;
  },

  /** The usual wiring slip: the cache is added but the old links around it still take their share. */
  inspect(sim, node) {
    if (kind(sim, node) === undefined) return undefined;
    const behind = new Set(sim.outLinks(node.id).map((l) => l.to));
    const around = sim.inLinks(node.id).some((l) => sim.outLinks(l.from).some((x) => behind.has(x.to)));
    return around ? [{ key: 'inspect.cache-bypass' }] : undefined;
  },

  nodeInfo(sim, node) {
    const st = node.ext.semcache as CacheState | undefined;
    if (kind(sim, node) === undefined || !st || sim.state.phase !== 'wave') return undefined;
    // Wrong hits look like any other hit from the outside; the postmortem tells them apart.
    return { key: 'info.answer-cache', params: { hit: Math.round(st.hit * 100) } };
  },
};
