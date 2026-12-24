import { runPlan, type ReferencePlan } from './script';
import { Sim, starsFor } from './sim';
import type { Command, ContentDB, LevelDef, NodeState, Scalar, SimState } from './types';

/**
 * Counterfactual advisor: after a lost wave, replay the same wave (same RNG state, so the same
 * traffic and faults) with changes to the player's architecture and report the smallest set of
 * changes that actually holds the wave. The advice is measured, not guessed.
 *
 * Measuring alone would also find exploits (route everything to the data center that is known to
 * survive), so moves are limited to what the level's viable reference architectures use: their
 * settings, their components, wired the way they wire them.
 */

/**
 * One change a player can make in the prep phase. Node ids refer to the player's architecture.
 * `region` is where a new node goes; only set in levels with regions.
 */
export type AdviceStep =
  | { kind: 'configure'; node: string; key: string; from: Scalar; value: Scalar }
  | { kind: 'upgrade'; node: string }
  /** Take a node out of service (only suggested when the money ran out). */
  | { kind: 'remove'; node: string }
  /** Place `component` in front of `ref`: everything that called `ref` now goes through it. */
  | { kind: 'before'; component: string; ref: string; region?: string; set?: { key: string; value: Scalar } }
  /** Place `component` next to `ref`, wired the same way. Same component = one more instance of it. */
  | { kind: 'beside'; component: string; ref: string; region?: string; set?: { key: string; value: Scalar } }
  /** Place `component` with these links: one part of a group that only works together (see `groups`). */
  | { kind: 'insert'; component: string; from: string[]; to: string[]; region?: string }
  /** Take a node out and link its callers straight to what is behind it. */
  | { kind: 'bypass'; node: string }
  /** Place a component that needs no links (alert manager, prober). */
  | { kind: 'alone'; component: string; region?: string; set?: { key: string; value: Scalar } };

/** A difference between the player's architecture and a reference that is known to pass the level. */
export type GapPart =
  | { kind: 'add' | 'drop'; component: string; region?: string; count: number }
  | { kind: 'tier'; component: string; region?: string; tier: number }
  | { kind: 'set'; component: string; region?: string; key: string; value: Scalar };

export interface Advice {
  /** Changes that hold the wave, or the best partial improvement when `holds` is false. */
  steps: AdviceStep[];
  holds: boolean;
  /** Error budget this wave burns, as a fraction of the level's budget, if it ran to the end. */
  before: number;
  after: number;
  /** Fraction of the level's budget that was left when the wave started. */
  available: number;
  /** Money the steps cost. */
  cost: number;
  /** Component of each node the steps themselves add (later steps may refer to them). */
  created: Record<string, string>;
  /** When `steps` do not hold the wave: what a passing reference has that the player lacks. */
  gap: GapPart[];
}

/** What good solutions of a level look like, extracted from its viable reference plans. */
interface Guide {
  /** `component.key` -> values the references set. */
  config: Map<string, Set<Scalar>>;
  /** `from>to` pairs (see `kindOf`) that are linked in some reference. */
  links: Set<string>;
  /** Component -> regions it is placed in by some reference (levels with regions only). */
  regions: Map<string, Set<string>>;
  /** Component -> callers (see `kindOf`) it has in every reference that uses it. */
  callers: Map<string, Set<string>>;
  /** Components of any viable reference. */
  used: Set<string>;
  /** Components that only failing references upgrade: the upgrade is the mistake the level is about. */
  futile: Set<string>;
}

/** Nodes of one kind are interchangeable for advice: same component, and same region if there are any. */
const kindOf = (sim: Sim, n: NodeState) => `${n.component}@${sim.regionOf(n) ?? ''}`;

/** Build a reference plan up to and including `lastWave`, without playing the waves. */
function follow(level: LevelDef, content: ContentDB, plan: ReferencePlan, lastWave: number, on: { set?: (component: string, key: string, value: Scalar) => void; wave?: (sim: Sim) => void } = {}): Sim {
  const sim = new Sim(level, content, 1);
  sim.state.money = Infinity; // only the final shape matters here
  const alias: Record<string, string> = {};
  const id = (n: string) => alias[n] ?? n;
  for (let w = 0; w <= lastWave; w++) {
    for (const s of plan.before[w] ?? []) {
      if ('build' in s) {
        const r = sim.command({ kind: 'build', component: s.build, x: s.at[0], y: s.at[1] });
        if (r.ok && r.id) alias[s.as] = r.id;
      } else if ('connect' in s) sim.command({ kind: 'connect', from: id(s.connect[0]), to: id(s.connect[1]) });
      else if ('disconnect' in s) {
        const l = sim.state.links.find((x) => x.from === id(s.disconnect[0]) && x.to === id(s.disconnect[1]));
        if (l) sim.command({ kind: 'disconnect', link: l.id });
      } else if ('remove' in s) sim.command({ kind: 'remove', node: id(s.remove) });
      else if ('upgrade' in s) sim.command({ kind: 'upgrade', node: id(s.upgrade) });
      else {
        const node = sim.node(id(s.configure));
        if (node) on.set?.(node.component, s.key, s.value);
        sim.command({ kind: 'configure', node: id(s.configure), key: s.key, value: s.value });
      }
    }
    on.wave?.(sim);
  }
  return sim;
}

const startTier = (level: LevelDef, id: string): number => level.prebuilt?.find((p) => p.id === id)?.tier ?? 0;

function guideFrom(level: LevelDef, content: ContentDB, plans: readonly ReferencePlan[]): Guide {
  const guide: Guide = { config: new Map(), links: new Set(), regions: new Map(), callers: new Map(), used: new Set(), futile: new Set() };
  const useful = new Set<string>();
  for (const plan of plans) {
    const upgraded = plan.expect === 'pass' ? useful : guide.futile;
    if (plan.expect !== 'pass') {
      const sim = follow(level, content, plan, level.waves.length - 1);
      for (const n of sim.state.nodes) if (n.tier > startTier(level, n.id)) upgraded.add(n.component);
      continue;
    }
    const end = follow(level, content, plan, level.waves.length - 1, {
      set: (component, key, value) => {
        const k = `${component}.${key}`;
        guide.config.set(k, (guide.config.get(k) ?? new Set()).add(value));
      },
      wave: (sim) => {
        for (const l of sim.state.links) guide.links.add(`${kindOf(sim, sim.node(l.from)!)}>${kindOf(sim, sim.node(l.to)!)}`);
        for (const n of sim.state.nodes) {
          const region = sim.regionOf(n);
          if (region) guide.regions.set(n.component, (guide.regions.get(n.component) ?? new Set()).add(region));
        }
      },
    });
    for (const n of end.state.nodes) {
      guide.used.add(n.component);
      if (n.tier > startTier(level, n.id)) upgraded.add(n.component);
      const callers = end.inLinks(n.id).map((l) => kindOf(end, end.node(l.from)!));
      const known = guide.callers.get(n.component);
      guide.callers.set(n.component, new Set(known ? callers.filter((c) => known.has(c)) : callers));
    }
  }
  for (const c of useful) guide.futile.delete(c);
  return guide;
}

/** What the closest viable reference has in place for this wave and the player does not. */
function gapTo(level: LevelDef, content: ContentDB, plans: readonly ReferencePlan[], attempt: SimState, broke: boolean, all = plans): GapPart[] {
  // A reference that leaves a setting at its default differs from a player who changed it, so compare
  // every setting any reference touches, not only those this one sets.
  const set = new Map<string, { component: string; key: string }>();
  const last = level.waves.length - 1;
  for (const plan of all) follow(level, content, plan, last, { set: (component, key) => set.set(`${component}.${key}`, { component, key }) });
  let best: { parts: GapPart[]; cost: number; chosen: Set<string> } | undefined;
  for (const plan of plans) {
    if (plan.expect !== 'pass') continue;
    const chosen = new Set<string>();
    const ref = follow(level, content, plan, attempt.wave, { set: (component, key) => chosen.add(`${component}.${key}`) });
    const target = ref.state.nodes;
    const parts: GapPart[] = [];
    let cost = 0;
    const of = (nodes: readonly NodeState[], kind: string) => nodes.filter((n) => kindOf(ref, n) === kind);
    const topTier = (nodes: readonly NodeState[]) => Math.max(...nodes.map((n) => n.tier));
    for (const [kind, sample] of new Map([...target, ...attempt.nodes].map((n) => [kindOf(ref, n), n]))) {
      const { component } = sample;
      const region = ref.regionOf(sample);
      const where = region ? { component, region } : { component };
      const want = of(target, kind);
      const have = of(attempt.nodes, kind);
      const spent = (nodes: readonly NodeState[]) => nodes.reduce((sum, n) => sum + content.components[component]!.tiers.slice(0, n.tier + 1).reduce((a, x) => a + x.cost, 0), 0);
      cost += Math.max(0, spent(want) - spent(have));
      if (want.length > have.length) parts.push({ kind: 'add', ...where, count: want.length - have.length });
      else if (broke && want.length < have.length) parts.push({ kind: 'drop', ...where, count: have.length - want.length });
      if (want.length && topTier(want) > (have.length ? topTier(have) : 0)) parts.push({ kind: 'tier', ...where, tier: topTier(want) });
      for (const { key } of [...set.values()].filter((x) => x.component === component)) {
        const field = content.components[component]!.config?.find((f) => f.key === key);
        const value = want.length ? (want.map((n) => n.config[key]).find((v) => v !== undefined) ?? field?.default) : undefined;
        if (field && value !== undefined && !have.some((n) => (n.config[key] ?? field.default) === value) && !(have.length === 0 && value === field.default)) parts.push({ kind: 'set', ...where, key, value });
      }
    }
    // Fewest differences first, then the cheapest: money is usually the constraint.
    if (parts.length && (!best || parts.length < best.parts.length || (parts.length === best.parts.length && cost < best.cost))) best = { parts, cost, chosen };
  }
  if (!best) return [];
  // A setting the reference never touched is only worth naming if it helps on its own: a reference that
  // does without a circuit breaker is no reason to switch the player's off.
  const { parts, chosen } = best;
  let start: number | undefined;
  return parts.filter((p) => {
    if (p.kind !== 'set' || chosen.has(`${p.component}.${p.key}`)) return true;
    const fromAttempt = () => {
      const sim = new Sim(level, content, attempt.seed);
      sim.state = structuredClone(attempt);
      return sim;
    };
    start ??= play(fromAttempt()).burn;
    const sim = fromAttempt();
    for (const n of sim.state.nodes) if (n.component === p.component && (!p.region || sim.regionOf(n) === p.region)) sim.command({ kind: 'configure', node: n.id, key: p.key, value: p.value });
    return play(sim).burn < start * (1 - MIN_GAIN);
  });
}

const MAX_STEPS = 4;
/** A step must cut the burn by this fraction to be worth suggesting. */
const MIN_GAIN = 0.05;

interface Outcome {
  /** Budget burned over the full wave; bankrupt runs score worse than any burn. */
  burn: number;
  money: number;
}

const LOSE = 1e9;

/** Apply one step to a sim in the prep phase. False if the player could not do it (money, limits). */
function applyStep(sim: Sim, step: AdviceStep, guide: Guide): boolean {
  const run = (c: Command) => sim.command(c).ok;
  if (step.kind === 'configure') return run({ kind: 'configure', node: step.node, key: step.key, value: step.value });
  if (step.kind === 'upgrade' || step.kind === 'remove') return run({ kind: step.kind, node: step.node });
  if (step.kind === 'bypass') {
    const ins = sim.inLinks(step.node).map((l) => l.from);
    const outs = sim.outLinks(step.node).map((l) => l.to);
    return run({ kind: 'remove', node: step.node }) && ins.every((from) => outs.every((to) => sim.state.links.some((l) => l.from === from && l.to === to) || run({ kind: 'connect', from, to })));
  }
  const near = step.kind === 'alone' ? undefined : step.kind === 'insert' ? (step.from[0] ?? step.to[0]) : step.ref;
  const cell = freeCell(sim, near === undefined ? undefined : sim.node(near), step.region);
  if (!cell) return false;
  const built = sim.command({ kind: 'build', component: step.component, ...cell });
  if (!built.ok || !built.id) return false;
  const id = built.id;
  if (step.kind === 'insert') return step.from.every((from) => run({ kind: 'connect', from, to: id })) && step.to.every((to) => run({ kind: 'connect', from: id, to }));
  if (step.set && !run({ kind: 'configure', node: id, ...step.set })) return false;
  if (step.kind === 'alone') return true;
  const ref = sim.node(step.ref);
  if (!ref) return false;
  const ins = sim.inLinks(ref.id).map((l) => ({ ...l }));
  if (ins.length === 0) return false;
  if (step.kind === 'before') {
    for (const l of ins) if (!run({ kind: 'disconnect', link: l.id }) || !run({ kind: 'connect', from: l.from, to: id })) return false;
    return run({ kind: 'connect', from: id, to: ref.id }) && wiredLikeGuide(sim, id, guide);
  }
  for (const l of ins) if (!run({ kind: 'connect', from: l.from, to: id })) return false;
  if (sim.comp(sim.node(id)!).maxOut > 0) for (const l of sim.outLinks(ref.id)) if (!run({ kind: 'connect', from: id, to: l.to })) return false;
  if (!wiredLikeGuide(sim, id, guide)) return false;
  // Every reference feeds it from something the player does not have (a result store without its writer): not a fix.
  const present = new Set(sim.state.nodes.map((n) => kindOf(sim, n)));
  if (![...(guide.callers.get(step.component) ?? [])].every((c) => present.has(c))) return false;
  if (step.component === ref.component) {
    const twin = sim.node(id)!;
    while (twin.tier < ref.tier) if (!run({ kind: 'upgrade', node: id })) return false;
    for (const [key, value] of Object.entries(ref.config)) run({ kind: 'configure', node: id, key, value });
  }
  return true;
}

const NO_GUIDE: Guide = { config: new Map(), links: new Set(), regions: new Map(), callers: new Map(), used: new Set(), futile: new Set() };

function wiredLikeGuide(sim: Sim, id: string, guide: Guide): boolean {
  return [...sim.inLinks(id), ...sim.outLinks(id)].every((l) => guide.links.has(`${kindOf(sim, sim.node(l.from)!)}>${kindOf(sim, sim.node(l.to)!)}`));
}

function freeCell(sim: Sim, near?: NodeState, region?: string): { x: number; y: number } | undefined {
  const { w, h } = sim.level.grid;
  let best: { x: number; y: number } | undefined;
  let bestD = Infinity;
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      const d = near ? Math.hypot(x - near.x, y - near.y) : 0;
      if (d < bestD && !sim.nodeAt(x, y) && (!region || sim.regionAt(x, y) === region)) {
        best = { x, y };
        bestD = d;
      }
    }
  }
  return best;
}

/** A sim at the start of the lost wave with `steps` applied, or undefined if they are not possible. */
function prepare(level: LevelDef, content: ContentDB, attempt: SimState, steps: readonly AdviceStep[], guide: Guide): Sim | undefined {
  const sim = new Sim(level, content, attempt.seed);
  sim.state = structuredClone(attempt);
  return steps.every((s) => applyStep(sim, s, guide)) ? sim : undefined;
}

/** Play the wave to its end with no budget limit. Gives up once the burn passes `cap`. */
function play(sim: Sim, cap = Infinity): Outcome {
  const wave = sim.state.wave;
  const base = sim.state.budgetUsed;
  const money = sim.state.money;
  sim.state.budget = Infinity;
  sim.command({ kind: 'start-wave' });
  while (sim.state.phase === 'wave' && sim.state.wave === wave) {
    sim.step();
    if (sim.state.budgetUsed - base > cap) return { burn: Infinity, money };
  }
  const burn = sim.state.budgetUsed - base;
  // Bankruptcy: surviving longer is closer to a solution.
  if (sim.state.phase === 'lost') return { burn: LOSE - sim.state.waveTick, money };
  return { burn, money };
}

/** A few values worth trying for a numeric field: spread over its range on a log scale. */
function numberCandidates(min: number, max: number, step: number, current: number): number[] {
  const lo = Math.max(min, step);
  const raw = [max, current / 2, current * 2];
  for (let i = 1; i < 5; i++) raw.push(lo * (max / lo) ** (i / 5));
  const snapped = raw.map((v) => Math.min(max, Math.max(min, min + Math.round((v - min) / step) * step)));
  return [...new Set(snapped.map((v) => Math.round(v * 1000) / 1000))].filter((v) => v !== current);
}

/** Extrapolating past what the references use tends to find values that only suit this one wave. */
const within = (v: number, known: ReadonlySet<Scalar>) => v >= Math.min(...[...known].map(Number)) && v <= Math.max(...[...known].map(Number));

/** Moves available from an architecture. Each move is one or two steps (coupled switches). */
function moves(sim: Sim, guide: Guide, broke: boolean): AdviceStep[][] {
  const out: AdviceStep[][] = [];
  const { level, content } = sim;
  // Never point at a node the player cannot see into: that would lift the fog of war for free.
  const nodes = sim.state.nodes.filter((n) => !sim.comp(n).source && sim.observed(n));
  const fieldValues = (component: string, current: Record<string, Scalar>, given: Record<string, Scalar> = {}) => {
    const vals: Array<{ key: string; from: Scalar; value: Scalar; discrete: boolean }> = [];
    for (const f of content.components[component]!.config ?? []) {
      if (f.key === 'rollback') continue; // an in-wave action, not a setting
      const from = current[f.key] ?? f.default;
      const known = guide.config.get(`${component}.${f.key}`);
      if (!known) {
        // No reference touches it: the only sane advice is to undo the player's own change.
        const original = given[f.key] ?? f.default;
        if (from !== original) vals.push({ key: f.key, from, value: original, discrete: true });
        continue;
      }
      const values: Scalar[] =
        f.kind === 'number'
          ? [...new Set([...known, ...numberCandidates(f.min, f.max, f.step, Number(from)).filter((v) => within(v, known))])].filter((v) => v !== from)
          : [...known].filter((v) => v !== from);
      for (const value of values) vals.push({ key: f.key, from, value, discrete: f.kind !== 'number' });
    }
    return vals;
  };
  for (const n of nodes) {
    const vals = fieldValues(n.component, n.config, level.prebuilt?.find((p) => p.id === n.id)?.config);
    for (const v of vals) out.push([{ kind: 'configure', node: n.id, key: v.key, from: v.from, value: v.value }]);
    // Switches that only work together (staged rollout + automatic rollback) never pay off one by one.
    const sw = vals.filter((v) => v.discrete);
    for (let i = 0; i < sw.length; i++) {
      for (let j = i + 1; j < sw.length; j++) {
        if (sw[i]!.key === sw[j]!.key) continue;
        out.push([sw[i]!, sw[j]!].map((v) => ({ kind: 'configure', node: n.id, key: v.key, from: v.from, value: v.value }) as const));
      }
    }
    if (sim.comp(n).tiers[n.tier + 1] && !guide.futile.has(n.component)) out.push([{ kind: 'upgrade', node: n.id }]);
    if (broke && sim.nodeUpkeep(n) > 0 && nodes.filter((x) => x.component === n.component).length > 1) out.push([{ kind: 'remove', node: n.id }]);
  }
  for (const n of nodes) if (level.unlocked.includes(n.component) && !guide.used.has(n.component) && sim.inLinks(n.id).length && sim.outLinks(n.id).length) out.push([{ kind: 'bypass', node: n.id }]);
  // One representative per kind of node: adding next to app #1 or app #2 is the same change.
  const kinds = [...new Map(nodes.map((n) => [kindOf(sim, n), n])).values()];
  for (const component of level.unlocked) {
    const def = content.components[component]!;
    // Only regions where some reference has this component; no `region` in single-region levels.
    const places: Array<{ region?: string }> = level.regions && def.params?.global !== true ? [...(guide.regions.get(component) ?? [])].map((region) => ({ region })) : [{}];
    const sets: Array<{ key: string; value: Scalar } | undefined> = [undefined];
    for (const v of fieldValues(component, {})) sets.push({ key: v.key, value: v.value });
    for (const place of places) {
      for (const set of sets) {
        const extra = { ...place, ...(set ? { set } : {}) };
        if (def.maxIn === 0 && def.maxOut === 0) {
          out.push([{ kind: 'alone', component, ...extra }]);
          continue;
        }
        for (const n of kinds) {
          const same = n.component === component;
          const here = !place.region || place.region === sim.regionOf(n);
          if (def.maxOut > 0 && !same) out.push([{ kind: 'before', component, ref: n.id, ...extra }]);
          if (!same || !set) out.push([{ kind: 'beside', component, ref: n.id, ...extra }]);
          if (same && here && !set && component !== 'lb' && level.unlocked.includes('lb')) {
            // A single instance behind a one-way entry: it takes a load balancer to add another.
            out.push([{ kind: 'before', component: 'lb', ref: n.id, ...place }, { kind: 'beside', component, ref: n.id, ...place }]);
          }
        }
      }
    }
  }
  return out;
}

/**
 * Parts that only work together (event log -> stream job -> result store): whatever a viable reference
 * has and the player has none of, when those parts are linked to each other. Adding them one by one
 * never pays off, so they are tried as one move, wired and configured as in the reference; the
 * settings and upgrades that turn out not to matter are dropped again afterwards.
 */
function groups(sim: Sim, refs: readonly Sim[]): AdviceStep[][] {
  const out = new Map<string, AdviceStep[]>();
  const present = new Set(sim.state.nodes.map((n) => kindOf(sim, n)));
  for (const ref of refs) {
    const parts = ref.state.nodes.filter((n) => !present.has(kindOf(ref, n)));
    // More than two new kinds is a redesign, not a fix; the gap list covers that.
    if (new Set(parts.map((n) => n.component)).size > 2) continue;
    const added = new Set(parts.map((n) => n.id));
    const links = ref.state.links.filter((l) => added.has(l.from) || added.has(l.to));
    if (!links.some((l) => added.has(l.from) && added.has(l.to))) continue;
    // Ids of level nodes are the same in both; anything else has no counterpart in the player's design.
    const known = (id: string) => added.has(id) || (sim.node(id) !== undefined && sim.node(id)!.component === ref.node(id)!.component && ref.level.prebuilt?.concat(ref.level.sources).some((p) => p.id === id));
    if (!links.every((l) => known(l.from) && known(l.to))) continue;
    const trial = new Sim(sim.level, sim.content, 1);
    trial.state = structuredClone(sim.state);
    trial.state.money = Infinity;
    const idOf = new Map<string, string>();
    const at = (id: string) => (added.has(id) ? idOf.get(id) : id);
    const inserts: AdviceStep[] = [];
    const extras: AdviceStep[] = [];
    let ok = true;
    for (const n of parts) {
      const region = ref.regionOf(n);
      const step: AdviceStep = {
        kind: 'insert',
        component: n.component,
        from: links.filter((l) => l.to === n.id).flatMap((l) => at(l.from) ?? []),
        to: links.filter((l) => l.from === n.id).flatMap((l) => at(l.to) ?? []),
        ...(region ? { region } : {}),
      };
      const id = `n${trial.state.nextId}`;
      ok &&= applyStep(trial, step, NO_GUIDE);
      idOf.set(n.id, id);
      inserts.push(step);
      for (let k = 0; k < n.tier; k++) extras.push({ kind: 'upgrade', node: id });
      for (const f of ref.comp(n).config ?? []) if (n.config[f.key] !== f.default) extras.push({ kind: 'configure', node: id, key: f.key, from: f.default, value: n.config[f.key]! });
    }
    if (!ok) continue;
    for (const steps of [[...inserts, ...extras], [...inserts, ...extras.filter((s) => s.kind !== 'upgrade')]]) out.set(JSON.stringify(steps), steps);
  }
  return [...out.values()];
}

/** Two changes of the same setting are one change. */
function mergeSettings(steps: AdviceStep[]): AdviceStep[] {
  const out: AdviceStep[] = [];
  for (const s of steps) {
    const i = s.kind === 'configure' ? out.findIndex((x) => x.kind === 'configure' && x.node === s.node && x.key === s.key) : -1;
    const prev = out[i];
    if (s.kind === 'configure' && prev?.kind === 'configure') out[i] = { ...prev, value: s.value };
    else out.push(s);
  }
  return out;
}

/**
 * Find changes that hold the lost wave. `attempt` is the state right before the wave was started.
 * `plans` are the level's reference plans. `stop` is polled between runs so the caller can bound
 * the time spent.
 */
export function advise(level: LevelDef, content: ContentDB, plans: readonly ReferencePlan[], attempt: SimState, stop: () => boolean = () => false): Advice {
  const guide = guideFrom(level, content, plans);
  const viable = plans.filter((p) => p.expect === 'pass').map((p) => follow(level, content, p, attempt.wave));
  const total = attempt.budget;
  const room = total - attempt.budgetUsed;
  const evaluate = (steps: AdviceStep[], cap?: number): Outcome | undefined => {
    const sim = prepare(level, content, attempt, steps, guide);
    return sim ? play(sim, cap) : undefined;
  };
  const start = evaluate([])!;
  let steps: AdviceStep[] = [];
  let best = start;
  const holds = (o: Outcome) => o.burn < room;
  // Aim for some margin: advice that ends the wave on the last percent is not a fix.
  const good = (o: Outcome) => o.burn <= room * 0.7;

  while (steps.length < MAX_STEPS && !good(best) && !stop()) {
    const from = prepare(level, content, attempt, steps, guide)!;
    let pick: { steps: AdviceStep[]; out: Outcome; value: number } | undefined;
    const whole = steps.length === 0 ? groups(from, viable) : [];
    for (const move of [...moves(from, guide, best.burn > LOSE / 2), ...whole]) {
      if (stop()) break;
      if (!whole.includes(move) && steps.length + move.length > MAX_STEPS) continue;
      const next = [...steps, ...move];
      const out = evaluate(next, Math.min(best.burn, LOSE));
      if (!out || !(out.burn < best.burn * (1 - (best.burn > LOSE / 2 ? 0 : MIN_GAIN)))) continue;
      // Prefer the change with the best result; among equals, fewer steps and less money.
      const spent = (attempt.money - out.money) / Math.max(1, attempt.money);
      const value = Math.max(out.burn, room * 0.5) * (1 + 0.1 * move.length + 0.1 * spent);
      if (!pick || value < pick.value) pick = { steps: next, out, value };
    }
    if (!pick) break;
    steps = mergeSettings(pick.steps);
    best = pick.out;
  }

  // Drop steps that turned out not to matter.
  if (holds(best)) {
    for (let i = steps.length - 1; i >= 0 && steps.length > 1; i--) {
      const fewer = steps.filter((_, k) => k !== i);
      const out = evaluate(fewer);
      if (out && (good(out) || (!good(best) && out.burn <= best.burn))) {
        steps = fewer;
        best = out;
      }
    }
  }
  const created: Record<string, string> = {};
  for (const n of prepare(level, content, attempt, steps, guide)?.state.nodes ?? []) {
    if (!attempt.nodes.some((x) => x.id === n.id)) created[n.id] = n.component;
  }
  const ratio = (o: Outcome) => (o.burn > LOSE / 2 ? Infinity : total > 0 ? o.burn / total : 0);
  return {
    steps,
    holds: steps.length > 0 && holds(best),
    before: ratio(start),
    after: ratio(best),
    available: total > 0 ? Math.max(0, room / total) : 1,
    cost: Math.max(0, attempt.money - best.money),
    created,
    gap: steps.length > 0 && holds(best) ? [] : gapTo(level, content, plans, attempt, start.burn > LOSE / 2),
  };
}

/**
 * After a win without full marks: what the closest 3-star reference had in place before a wave that
 * the player did not. `attempt` is the player's state right before that wave.
 */
export function gapToThreeStars(level: LevelDef, content: ContentDB, plans: readonly ReferencePlan[], attempt: SimState): GapPart[] {
  const top = plans.filter((plan) => {
    if (plan.expect !== 'pass') return false;
    const { state } = runPlan(level, content, plan, 1);
    return state.phase === 'won' && starsFor(1 - state.budgetUsed / state.budget, level) === 3;
  });
  return gapTo(level, content, top, attempt, false, plans);
}
