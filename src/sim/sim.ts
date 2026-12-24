import type { Mechanic } from './mechanic';
import { MECHANICS } from './mechanics';
import { nextRandom } from './rng';
import {
  CORE_BAD_CAUSES,
  type AlertEntry,
  type BadCause,
  type BadRow,
  type Batch,
  type Command,
  type CommandError,
  type CommandResult,
  type ComponentDef,
  type ConfigField,
  type ContentDB,
  type Label,
  type LevelDef,
  type LinkInfo,
  type LinkState,
  type NodeState,
  type RateCurve,
  type Scalar,
  type SimState,
  type WaveDef,
  type WaveReport,
  type WaveStats,
  type VirtualLink,
} from './types';

/** Fixed timestep in seconds. */
export const TICK_SEC = 0.1;
/** Ticks a batch spends travelling one link. Gameplay/visual pacing only; latency is tracked separately. */
export const HOP_TICKS = 3;
/** Round trip inside one data center (~0.5 ms, see PLAN.md §4.9). */
export const LINK_MS = 0.5;
/** Window for live readouts (SLI, P99). */
const RECENT_TICKS = 30;
/** Hard cap on how long a wave may drain after its traffic stops. */
const MAX_DRAIN_SEC = 30;
/** Utilization is clamped below 1 for the random-delay formula; overload shows up as backlog instead. */
const MAX_RHO = 0.98;
/** Smoothing for per-node arrival rate (per tick). */
const ARRIVAL_ALPHA = 0.3;
const TIMELINE_MAX = 24;

/** Log-spaced latency histogram edges in ms: bucket i holds (edge[i-1], edge[i]]. */
export const LATENCY_EDGES: readonly number[] = (() => {
  const e: number[] = [];
  for (let x = 0.5; x < 20000; x *= 1.25) e.push(Math.round(x * 100) / 100);
  return e;
})();

export function rateAt(curve: RateCurve, t: number): number {
  if (curve.length === 0) return 0;
  const first = curve[0]!;
  if (t <= first[0]) return first[1];
  for (let i = 1; i < curve.length; i++) {
    const [t1, r1] = curve[i]!;
    const [t0, r0] = curve[i - 1]!;
    if (t <= t1) return t1 === t0 ? r1 : r0 + ((r1 - r0) * (t - t0)) / (t1 - t0);
  }
  return curve[curve.length - 1]![1];
}

/** Attack traffic (TrafficTypeDef.params.hostile): never counted as user requests. */
export function isHostile(content: ContentDB, type: string): boolean {
  return content.traffic[type]?.params?.hostile === true;
}

/** User requests the level will send if traffic follows its curves exactly (noise averages out). */
export function plannedRequests(level: LevelDef, content?: ContentDB): number {
  let total = 0;
  for (const w of level.waves) {
    const ticks = Math.round(w.duration / TICK_SEC);
    for (const s of w.traffic) {
      if (content && isHostile(content, s.type)) continue;
      for (let i = 1; i <= ticks; i++) total += rateAt(s.rate, i * TICK_SEC) * TICK_SEC;
    }
  }
  return total;
}

/**
 * Income of one wave if every planned request is served (ignores noise). An upper bound used by
 * the prep-phase cash-flow forecast.
 */
export function waveIncomeCap(level: LevelDef, wave: WaveDef, content: ContentDB): number {
  const ticks = Math.round(wave.duration / TICK_SEC);
  let total = 0;
  for (const s of wave.traffic) {
    const price = content.traffic[s.type]?.price ?? 0;
    for (let i = 1; i <= ticks; i++) total += rateAt(s.rate, i * TICK_SEC) * TICK_SEC * price;
  }
  return total * (level.incomeScale ?? 1);
}

/** A component that takes no links and so no requests (alerting, tracing, ...): load figures mean nothing. */
export function isStandalone(def: ComponentDef): boolean {
  return !def.source && def.maxIn === 0 && def.maxOut === 0;
}

const DEFAULT_STARS = [0.5, 0.75] as const;

/** Fraction of error budget left needed for [2, 3] stars in this level. */
export function starThresholds(level: LevelDef): readonly [number, number] {
  return level.stars ?? DEFAULT_STARS;
}

/** Stars by the fraction of error budget left at the end of the level. */
export function starsFor(budgetLeft: number, level: LevelDef): number {
  const [two, three] = starThresholds(level);
  return budgetLeft >= three ? 3 : budgetLeft >= two ? 2 : 1;
}

/** Latency value at percentile p (0..1) of a histogram, interpolated inside the bucket. */
export function percentile(hist: readonly number[], p: number): number {
  const total = hist.reduce((a, b) => a + b, 0);
  if (total <= 0) return 0;
  const want = total * p;
  let acc = 0;
  for (let i = 0; i < hist.length; i++) {
    const h = hist[i]!;
    if (acc + h >= want && h > 0) {
      const lo = i === 0 ? 0 : LATENCY_EDGES[i - 1]!;
      const hi = LATENCY_EDGES[i]!;
      return lo + ((hi - lo) * (want - acc)) / h;
    }
    acc += h;
  }
  return LATENCY_EDGES[LATENCY_EDGES.length - 1]!;
}

function emptyHist(): number[] {
  return LATENCY_EDGES.map(() => 0);
}

function emptyStats(): WaveStats {
  return { total: 0, good: 0, income: 0, upkeep: 0, budgetUsed: 0, bad: {}, latencyHist: emptyHist(), timeline: [], peaks: {}, seen: {} };
}

/** Default value of each config field. */
export function configDefaults(def: ComponentDef | undefined): Record<string, Scalar> {
  const out: Record<string, Scalar> = {};
  for (const f of def?.config ?? []) out[f.key] = f.default;
  return out;
}

export class Sim {
  readonly level: LevelDef;
  readonly content: ContentDB;
  readonly mechanics: readonly Mechanic[];
  state: SimState;

  // per-tick scratch, not part of persistent state
  private tickGood = 0;
  private tickBad = 0;
  private tickFail = 0;
  private tickBlind = 0;
  private tickHist: number[] = emptyHist();
  private linkTick: Record<string, number> = {};
  private arrivals: Record<string, number> = {};
  private readonly weightOf: Record<string, number> = {};
  private readonly nonErrors = new Set<string>(['slow']);
  /** Causes that mean "served, but slower than the SLO". */
  readonly slowCauses: Set<string> = new Set(['slow']);
  private readonly blind = new Set<string>();

  constructor(level: LevelDef, content: ContentDB, seed: number, mechanics: readonly Mechanic[] = MECHANICS) {
    this.level = level;
    this.content = content;
    this.mechanics = mechanics;
    for (const m of mechanics) {
      Object.assign(this.weightOf, m.causeWeights ?? {});
      for (const c of m.nonErrorCauses ?? []) this.nonErrors.add(c);
      for (const c of m.slowCauses ?? []) this.nonErrors.add(c), this.slowCauses.add(c);
      for (const c of m.blindCauses ?? []) this.blind.add(c);
    }
    this.state = {
      levelId: level.id,
      seed,
      rng: seed >>> 0,
      tick: 0,
      phase: 'prep',
      wave: 0,
      waveTick: 0,
      money: level.startMoney,
      budget: (1 - level.slo.target) * plannedRequests(level, content),
      budgetUsed: 0,
      nodes: [],
      links: [],
      transit: [],
      scheduled: [],
      nextId: 1,
      stats: emptyStats(),
      recentGood: [],
      recentBad: [],
      recentFail: [],
      recentBlind: [],
      recentHist: [],
      reports: [],
      stars: 0,
      ext: {},
    };
    for (const s of level.sources) this.state.nodes.push(this.newNode(s.id, s.component, s.x, s.y));
    for (const p of level.prebuilt ?? []) {
      const n = this.newNode(p.id, p.component, p.x, p.y);
      n.tier = p.tier ?? 0;
      this.state.nodes.push(n);
      for (const [k, v] of Object.entries(p.config ?? {})) this.setConfig(n, k, v);
    }
    for (const [from, to] of level.prelinks ?? []) this.state.links.push({ id: `pl-${from}-${to}`, from, to, flow: 0 });
  }

  // ------------------------------------------------------------ queries

  comp(node: NodeState): ComponentDef {
    const c = this.content.components[node.component];
    if (!c) throw new Error(`unknown component ${node.component}`);
    return c;
  }

  node(id: string): NodeState | undefined {
    return this.state.nodes.find((n) => n.id === id);
  }

  nodeAt(x: number, y: number): NodeState | undefined {
    return this.state.nodes.find((n) => n.x === x && n.y === y);
  }

  /** Region of a cell; undefined in levels without regions. */
  regionAt(x: number, y: number): string | undefined {
    return this.level.regions?.find((r) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h)?.id;
  }

  /** Region a node belongs to. Undefined without regions and for global services (`params.global`). */
  regionOf(node: NodeState): string | undefined {
    return this.comp(node).params?.global === true ? undefined : this.regionAt(node.x, node.y);
  }

  /** Round trip between two regions in ms; 0 inside a region or when either is unknown. */
  rttMs(a: string | undefined, b: string | undefined): number {
    if (!a || !b || a === b) return 0;
    return this.level.rtt?.find(([p, q]) => (p === a && q === b) || (p === b && q === a))?.[2] ?? 0;
  }

  /** Prebuilt nodes the level does not let go of (PrebuiltNode.fixed). */
  isFixed(node: NodeState): boolean {
    return this.level.prebuilt?.some((p) => p.id === node.id && p.fixed) ?? false;
  }

  /** Nodes of this component the level still allows; Infinity without a quota. */
  quotaLeft(component: string): number {
    const max = this.level.quota?.[component];
    return max === undefined ? Infinity : Math.max(0, max - this.state.nodes.filter((n) => n.component === component).length);
  }

  outLinks(id: string): LinkState[] {
    return this.state.links.filter((l) => l.from === id);
  }

  inLinks(id: string): LinkState[] {
    return this.state.links.filter((l) => l.to === id);
  }

  /** Deterministic random number in [0, 1) from the level seed. */
  random(): number {
    return nextRandom(this.state);
  }

  private firstNumber(fn: (m: Mechanic) => number | undefined): number | undefined {
    for (const m of this.mechanics) {
      const v = fn(m);
      if (v !== undefined) return v;
    }
    return undefined;
  }

  /** Requests per second the node can serve right now. */
  capacity(node: NodeState): number {
    return this.firstNumber((m) => m.capacity?.(this, node)) ?? this.comp(node).tiers[node.tier]!.capacity;
  }

  queueLimit(node: NodeState): number {
    return this.firstNumber((m) => m.queueLimit?.(this, node)) ?? this.comp(node).tiers[node.tier]!.queue;
  }

  nodeUpkeep(node: NodeState): number {
    return this.firstNumber((m) => m.upkeep?.(this, node)) ?? this.comp(node).tiers[node.tier]!.upkeep;
  }

  serviceMs(node: NodeState): number {
    return this.firstNumber((m) => m.serviceMs?.(this, node)) ?? this.comp(node).serviceMs;
  }

  upkeepPerSec(): number {
    let u = 0;
    for (const n of this.state.nodes) u += this.nodeUpkeep(n);
    return u;
  }

  budgetLeft(): number {
    const s = this.state;
    return s.budget > 0 ? Math.max(0, 1 - s.budgetUsed / s.budget) : 1;
  }

  /** Whether the player can see this node's live metrics (fog of war hook). */
  observed(node: NodeState): boolean {
    for (const m of this.mechanics) {
      const v = m.observed?.(this, node);
      if (v !== undefined) return v;
    }
    return true;
  }

  nodeInfo(node: NodeState): Label | undefined {
    for (const m of this.mechanics) {
      const v = m.nodeInfo?.(this, node);
      if (v) return v;
    }
    return undefined;
  }

  inspect(node: NodeState): Label[] {
    const out: Label[] = [];
    for (const m of this.mechanics) out.push(...(m.inspect?.(this, node) ?? []));
    return out;
  }

  /** Perspective of the HUD golden signals: 'user' (black-box, default) or 'internal' (white-box telemetry). */
  signalView(): 'internal' | 'user' {
    for (const m of this.mechanics) {
      const v = m.signalView?.(this);
      if (v) return v;
    }
    return 'user';
  }

  /** Whether any mechanic distinguishes internal and user views (the HUD then labels the perspective). */
  hasSignalView(): boolean {
    return this.mechanics.some((m) => m.signalView?.(this) !== undefined);
  }

  /** Alert panel entries from mechanics (newest first); null when the level has no alerting at all. */
  alerts(): AlertEntry[] | null {
    let out: AlertEntry[] | null = null;
    for (const m of this.mechanics) {
      const r = m.alerts?.(this);
      if (r) out = [...(out ?? []), ...r];
    }
    return out;
  }

  /** Recent requests (count) the internal view cannot see; 0 in the user view. */
  private blindRecent(): number {
    return this.signalView() === 'internal' ? sum(this.state.recentBlind) : 0;
  }

  /** All bad causes known to this sim (core + mechanics). */
  causes(): string[] {
    return [...CORE_BAD_CAUSES, ...this.mechanics.flatMap((m) => m.causes ?? [])];
  }

  // ---- the four golden signals (Google SRE book, ch. 6), measured over the recent window

  /** Traffic: requests handled per second. */
  liveTraffic(): number | null {
    const n = this.state.recentGood.length;
    if (n === 0) return null;
    return (sum(this.state.recentGood) + sum(this.state.recentBad) - this.blindRecent()) / (n * TICK_SEC);
  }

  /** Errors: fraction of handled requests that failed (dropped or timed out). Slow successes are not errors. */
  liveErrorRate(): number | null {
    const blind = this.blindRecent();
    const handled = sum(this.state.recentGood) + sum(this.state.recentBad) - blind;
    return handled > 1e-9 ? Math.max(0, sum(this.state.recentFail) - blind) / handled : null;
  }

  /** Saturation: utilization (arrival rate / capacity) of the most constrained worker node. */
  liveSaturation(): { node: string; value: number } | null {
    let best: { node: string; value: number } | null = null;
    for (const n of this.state.nodes) {
      const def = this.comp(n);
      if (def.source || n.down || !this.observed(n)) continue;
      const cap = this.capacity(n);
      if (cap <= 0 || !Number.isFinite(cap) || def.cacheFor) continue;
      const u = n.arrivalRate / cap;
      if (!best || u > best.value) best = { node: n.id, value: u };
    }
    return best;
  }

  liveSli(): number | null {
    const g = sum(this.state.recentGood);
    const b = sum(this.state.recentBad) - this.blindRecent();
    return g + b > 1e-9 ? g / (g + b) : null;
  }

  /** Live P99 latency (ms) of successful requests over the last few seconds. */
  liveP99(): number | null {
    const h = emptyHist();
    for (const th of this.state.recentHist) for (let i = 0; i < h.length; i++) h[i]! += th[i]!;
    return sum(h) > 0 ? percentile(h, 0.99) : null;
  }

  waveDef(): WaveDef | undefined {
    return this.level.waves[this.state.wave];
  }

  /** The worker node (one that provides a stage) that served the most requests so far this wave. */
  busiestWorker(): NodeState | undefined {
    let best: NodeState | undefined;
    for (const n of this.state.nodes) {
      const def = this.comp(n);
      if (def.source || def.provides.length === 0 || n.down) continue;
      if (!best || n.served > best.served) best = n;
    }
    return best;
  }

  // ------------------------------------------------------------ commands

  command(cmd: Command): CommandResult {
    const s = this.state;
    if (cmd.kind === 'configure') return this.configure(cmd.node, cmd.key, cmd.value);
    if (cmd.kind === 'move') return this.move(cmd.node, cmd.x, cmd.y);
    if (s.phase !== 'prep') return { ok: false, error: 'not-prep' };
    switch (cmd.kind) {
      case 'build': {
        const def = this.content.components[cmd.component];
        if (!def || def.source || !this.level.unlocked.includes(cmd.component)) return { ok: false, error: 'locked' };
        if (!this.inBounds(cmd.x, cmd.y)) return { ok: false, error: 'out-of-bounds' };
        if (this.nodeAt(cmd.x, cmd.y)) return { ok: false, error: 'occupied' };
        if (this.quotaLeft(def.id) <= 0) return { ok: false, error: 'quota' };
        const cost = def.tiers[0]!.cost;
        if (s.money < cost) return { ok: false, error: 'no-money' };
        s.money -= cost;
        const id = `n${s.nextId++}`;
        const n = this.newNode(id, def.id, cmd.x, cmd.y);
        n.prepSpent = cost;
        s.nodes.push(n);
        return { ok: true, id };
      }
      case 'remove': {
        const n = this.node(cmd.node);
        if (!n) return { ok: false, error: 'not-found' };
        if (this.comp(n).source) return { ok: false, error: 'source-fixed' };
        if (this.isFixed(n)) return { ok: false, error: 'prebuilt-fixed' };
        // Only money spent in this prep phase comes back: undo, not resale.
        s.money += n.prepSpent;
        s.nodes = s.nodes.filter((x) => x !== n);
        s.links = s.links.filter((l) => l.from !== n.id && l.to !== n.id);
        return { ok: true };
      }
      case 'connect': {
        const a = this.node(cmd.from);
        const b = this.node(cmd.to);
        if (!a || !b) return { ok: false, error: 'not-found' };
        if (a === b) return { ok: false, error: 'self-link' };
        if (s.links.some((l) => l.from === a.id && l.to === b.id)) return { ok: false, error: 'duplicate-link' };
        if (this.outLinks(a.id).length >= this.comp(a).maxOut) return { ok: false, error: 'max-out' };
        if (this.inLinks(b.id).length >= this.comp(b).maxIn) return { ok: false, error: 'max-in' };
        if (this.reaches(b.id, a.id)) return { ok: false, error: 'cycle' };
        const id = `l${s.nextId++}`;
        s.links.push({ id, from: a.id, to: b.id, flow: 0 });
        return { ok: true, id };
      }
      case 'disconnect': {
        const before = s.links.length;
        s.links = s.links.filter((l) => l.id !== cmd.link);
        return before === s.links.length ? { ok: false, error: 'not-found' } : { ok: true };
      }
      case 'upgrade': {
        const n = this.node(cmd.node);
        if (!n) return { ok: false, error: 'not-found' };
        const next = this.comp(n).tiers[n.tier + 1];
        if (!next) return { ok: false, error: 'max-tier' };
        if (s.money < next.cost) return { ok: false, error: 'no-money' };
        s.money -= next.cost;
        n.prepSpent += next.cost;
        n.tier++;
        return { ok: true };
      }
      case 'start-wave': {
        s.phase = 'wave';
        s.waveTick = 0;
        s.stats = emptyStats();
        s.recentGood = [];
        s.recentBad = [];
        s.recentFail = [];
        s.recentBlind = [];
        s.recentHist = [];
        s.scheduled = [];
        for (const n of s.nodes) {
          n.served = 0;
          n.prepSpent = 0;
          n.arrivalRate = 0;
        }
        for (const m of this.mechanics) m.onWaveStart?.(this);
        return { ok: true };
      }
    }
  }

  private move(nodeId: string, x: number, y: number): CommandResult {
    const phase = this.state.phase;
    if (phase === 'won' || phase === 'lost') return { ok: false, error: 'not-prep' };
    const n = this.node(nodeId);
    if (!n) return { ok: false, error: 'not-found' };
    if (!this.inBounds(x, y)) return { ok: false, error: 'out-of-bounds' };
    if (this.nodeAt(x, y)) return { ok: false, error: 'occupied' };
    if (this.regionAt(x, y) !== this.regionAt(n.x, n.y)) return { ok: false, error: 'region-fixed' };
    n.x = x;
    n.y = y;
    return { ok: true };
  }

  private configure(nodeId: string, key: string, value: Scalar): CommandResult {
    const phase = this.state.phase;
    if (phase === 'won' || phase === 'lost') return { ok: false, error: 'not-prep' };
    const n = this.node(nodeId);
    if (!n) return { ok: false, error: 'not-found' };
    const field = this.comp(n).config?.find((f) => f.key === key);
    if (!field) return { ok: false, error: 'invalid-config' };
    if (phase === 'wave' && !field.live) return { ok: false, error: 'not-prep' };
    const err = this.setConfig(n, key, value, field);
    return err ? { ok: false, error: err } : { ok: true };
  }

  /** Validate and apply a config value, running mechanic side effects. */
  private setConfig(n: NodeState, key: string, value: Scalar, field?: ConfigField): CommandError | undefined {
    const f = field ?? this.comp(n).config?.find((x) => x.key === key);
    if (!f || !validConfig(f, value)) return 'invalid-config';
    const prev = n.config[key];
    n.config[key] = value;
    for (const m of this.mechanics) {
      const err = m.onConfigure?.(this, n, key, value);
      if (err) {
        if (prev === undefined) delete n.config[key];
        else n.config[key] = prev;
        return err;
      }
    }
    return undefined;
  }

  private inBounds(x: number, y: number): boolean {
    return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < this.level.grid.w && y < this.level.grid.h;
  }

  private reaches(from: string, to: string): boolean {
    const seen = new Set<string>();
    const stack = [from];
    while (stack.length) {
      const cur = stack.pop()!;
      if (cur === to) return true;
      if (seen.has(cur)) continue;
      seen.add(cur);
      for (const l of this.outLinks(cur)) stack.push(l.to);
    }
    return false;
  }

  private newNode(id: string, component: string, x: number, y: number): NodeState {
    return {
      id,
      component,
      tier: 0,
      x,
      y,
      prepSpent: 0,
      down: false,
      downSinceTick: 0,
      downUntilTick: 0,
      queue: [],
      queued: 0,
      load: 0,
      arrivalRate: 0,
      waitMs: 0,
      served: 0,
      failedTick: 0,
      config: configDefaults(this.content.components[component]),
      ext: {},
    };
  }

  // ------------------------------------------------------------ stepping

  /** Advance one fixed tick. No-op outside the wave phase. */
  step(): void {
    const s = this.state;
    if (s.phase !== 'wave') return;
    const wave = this.waveDef()!;
    s.tick++;
    s.waveTick++;
    const t = s.waveTick * TICK_SEC;
    this.tickGood = 0;
    this.tickBad = 0;
    this.tickFail = 0;
    this.tickBlind = 0;
    this.tickHist = emptyHist();
    this.linkTick = {};
    this.arrivals = {};
    for (const n of s.nodes) n.failedTick = 0;

    for (const m of this.mechanics) m.preTick?.(this);
    for (const ev of wave.events ?? []) {
      if (Math.round(ev.at / TICK_SEC) !== s.waveTick) continue;
      for (const m of this.mechanics) if (m.onEvent?.(this, ev)) break;
    }
    if (t <= wave.duration + 1e-9) this.spawn(wave, t);
    this.advanceTransit();
    this.releaseScheduled();
    for (const n of s.nodes) {
      const a = (this.arrivals[n.id] ?? 0) / TICK_SEC;
      n.arrivalRate = n.arrivalRate * (1 - ARRIVAL_ALPHA) + a * ARRIVAL_ALPHA;
    }
    for (const n of s.nodes) for (const m of this.mechanics) m.beforeServe?.(this, n);
    for (const n of s.nodes) this.serve(n);
    this.trackPeaks();

    const upkeep = this.upkeepPerSec() * TICK_SEC;
    s.money -= upkeep;
    s.stats.upkeep += upkeep;
    for (const m of this.mechanics) m.postTick?.(this);
    pushWindow(s.recentGood, this.tickGood);
    pushWindow(s.recentBad, this.tickBad);
    pushWindow(s.recentFail, this.tickFail);
    pushWindow(s.recentBlind, this.tickBlind);
    pushWindow(s.recentHist, this.tickHist);
    for (const l of s.links) l.flow = l.flow * 0.8 + ((this.linkTick[l.id] ?? 0) / TICK_SEC) * 0.2;

    if (s.budgetUsed >= s.budget) return this.endWave('lost', 'budget');
    if (s.money < 0) return this.endWave('lost', 'bankrupt');

    const drained = s.transit.length === 0 && s.scheduled.length === 0 && s.nodes.every((n) => n.queued <= 1e-9);
    if (t >= wave.duration && (drained || t >= wave.duration + MAX_DRAIN_SEC)) {
      for (const n of s.nodes) this.dropQueue(n, 'timeout');
      for (const b of s.transit) if (!isHostile(this.content, b.type)) this.bad(b.to, b.count, 'timeout');
      for (const { node, batch } of s.scheduled) if (!isHostile(this.content, batch.type)) this.bad(node, batch.count, 'timeout');
      s.transit = [];
      s.scheduled = [];
      if (s.budgetUsed >= s.budget) return this.endWave('lost', 'budget');
      this.endWave('cleared');
    }
  }

  private trackPeaks(): void {
    const { nodes, stats, waveTick } = this.state;
    for (const n of nodes) {
      const def = this.comp(n);
      if (def.source || n.down || n.arrivalRate <= 0) continue;
      const capacity = this.capacity(n);
      if (capacity <= 0 || !Number.isFinite(capacity)) continue;
      const p = stats.peaks[n.id];
      if (p && p.qps / p.capacity >= n.arrivalRate / capacity) continue;
      stats.peaks[n.id] = { t: Math.round(waveTick * TICK_SEC), qps: n.arrivalRate, capacity };
    }
  }

  private spawn(wave: WaveDef, t: number): void {
    const s = this.state;
    for (const stream of wave.traffic) {
      const src = this.node(stream.from);
      if (!src) continue;
      let rate = rateAt(stream.rate, t);
      if (wave.noise) rate *= 1 + wave.noise * (nextRandom(s) * 2 - 1);
      const count = Math.max(0, rate * TICK_SEC);
      if (count <= 0) continue;
      if (!isHostile(this.content, stream.type)) s.stats.total += count;
      this.route(src, { type: stream.type, count, stage: 0, latencyMs: 0, jitterMs: 0, hot: null, hotMs: 0 });
    }
  }

  private advanceTransit(): void {
    const s = this.state;
    const still = [];
    const arrived: Array<[NodeState, Batch]> = [];
    for (const b of s.transit) {
      b.progress++;
      if (b.progress < HOP_TICKS) {
        still.push(b);
        continue;
      }
      const node = this.node(b.to);
      if (!node) {
        if (!isHostile(this.content, b.type)) this.bad(b.from, b.count, 'no-route');
        continue;
      }
      const { link: _l, from: _f, to: _t, progress: _p, ...batch } = b;
      arrived.push([node, { ...batch, latencyMs: batch.latencyMs + LINK_MS }]);
    }
    // Replace before delivering: arrivals may push new transit (e.g. a mechanic forwarding immediately).
    s.transit = still;
    for (const [node, batch] of arrived) this.arrive(node, batch);
  }

  /** Deliver a batch to `nodeId` after `delaySec` (retries, delayed jobs, async consumers). */
  schedule(nodeId: string, batch: Batch, delaySec: number): void {
    this.state.scheduled.push({ atTick: this.state.tick + Math.max(1, Math.round(delaySec / TICK_SEC)), node: nodeId, batch });
  }

  private releaseScheduled(): void {
    const s = this.state;
    if (s.scheduled.length === 0) return;
    const due = s.scheduled.filter((x) => x.atTick <= s.tick);
    if (due.length === 0) return;
    s.scheduled = s.scheduled.filter((x) => x.atTick > s.tick);
    for (const d of coalesce(due)) {
      const node = this.node(d.node);
      if (node) this.arrive(node, d.batch);
      else if (!isHostile(this.content, d.batch.type)) this.bad(d.node, d.batch.count, 'no-route');
    }
  }

  /** A batch arrives at a node: mechanics first, then admission to the node's queue. */
  arrive(node: NodeState, batch: Batch): void {
    this.arrivals[node.id] = (this.arrivals[node.id] ?? 0) + batch.count;
    let b: Batch = batch;
    for (const m of this.mechanics) {
      const r = m.onArrive?.(this, node, b);
      if (r === null) return;
      if (r) b = r;
    }
    if (node.down) return this.bad(node.id, b.count, 'node-down', b);
    const traffic = this.content.traffic[b.type]!;
    let count = b.count;
    const room = Math.max(0, this.queueLimit(node) - node.queued);
    if (count > room) {
      this.bad(node.id, count - room, 'queue-full', { ...b, count: count - room });
      count = room;
    }
    if (count <= 0) return;
    // Work already queued ahead of this batch: deterministic backlog wait.
    const waitMs = (node.queued / Math.max(1e-9, this.capacity(node))) * 1000;
    // A client whose request is already certain to exceed its timeout gives up now.
    if (b.latencyMs + waitMs + this.serviceMs(node) > traffic.timeoutMs) return this.bad(node.id, count, 'timeout', { ...b, count });
    node.queue.push({ ...b, count, waitMs });
    node.queued += count;
  }

  private serve(node: NodeState): void {
    const def = this.comp(node);
    if (node.down) {
      node.load = 0;
      node.waitMs = 0;
      return;
    }
    const cap = this.capacity(node);
    if (cap <= 0) {
      node.load = 0;
      return;
    }
    const perTick = cap * TICK_SEC;
    const svc = this.serviceMs(node);
    const rho = Math.min(node.arrivalRate / cap, MAX_RHO);
    // Random queueing delay from utilization: the "hockey stick".
    const randomWaitMs = svc * def.queueFactor * (rho / (1 - rho));
    let budget = perTick;
    let served = 0;
    while (budget > 1e-9 && node.queue.length) {
      const q = node.queue[0]!;
      const take = Math.min(q.count, budget);
      q.count -= take;
      budget -= take;
      served += take;
      if (q.count <= 1e-9) node.queue.shift();
      const traffic = this.content.traffic[q.type]!;
      const stageId = traffic.stages[q.stage];
      const done = stageId !== undefined && def.provides.includes(stageId);
      const added = q.waitMs + randomWaitMs;
      const hotter = added > q.hotMs;
      const { waitMs: _w, ...rest } = q;
      let out: Batch[] = [
        {
          ...rest,
          count: take,
          stage: done ? q.stage + 1 : q.stage,
          latencyMs: q.latencyMs + q.waitMs + svc,
          jitterMs: q.jitterMs + randomWaitMs,
          hot: hotter ? node.id : q.hot,
          slowCause: hotter ? undefined : q.slowCause,
          hotMs: hotter ? added : q.hotMs,
        },
      ];
      for (const m of this.mechanics) {
        if (!m.onServed) continue;
        const next: Batch[] = [];
        for (const b of out) next.push(...(m.onServed(this, node, b, stageId) ?? [b]));
        out = next;
      }
      for (const b of out) this.route(node, b);
    }
    node.queued = node.queue.length === 0 ? 0 : Math.max(0, node.queued - served);
    node.served += served;
    node.load = served / perTick;
    // What a request arriving now would wait: leftover backlog plus the utilization-driven part.
    node.waitMs = (node.queued / cap) * 1000 + randomWaitMs;
    if (node.load >= 0.999 && node.queued > 0) this.timeline('saturated', node.id);
  }

  /** Send a batch onward from `node`, or complete it if it has passed every stage. */
  route(node: NodeState, b: Batch): void {
    const s = this.state;
    const traffic = this.content.traffic[b.type]!;
    if (b.stage >= traffic.stages.length) return this.complete(node, b);
    let targets = this.outLinks(node.id);
    for (const m of this.mechanics) targets = m.filterTargets?.(this, node, targets, b) ?? targets;
    if (targets.length === 0) return this.bad(node.id, b.count, 'no-route', b);
    let weights: number[] | undefined;
    for (const m of this.mechanics) {
      weights = m.weights?.(this, node, targets, b);
      if (weights) break;
    }
    const w = weights ?? targets.map(() => 1);
    // Aggregated split: each target gets its share of the batch this tick.
    const totalWeight = w.reduce((a, x) => a + x, 0) || 1;
    for (let i = 0; i < targets.length; i++) {
      const l = targets[i]!;
      const share = (b.count * w[i]!) / totalWeight;
      if (share <= 0) continue;
      for (const out of this.onLink(l, node, { ...b, count: share })) {
        s.transit.push({ ...out, link: l.id, from: node.id, to: l.to, progress: 0 });
        this.linkTick[l.id] = (this.linkTick[l.id] ?? 0) + out.count;
      }
    }
  }

  private onLink(link: LinkState, from: NodeState, batch: Batch): Batch[] {
    let out = [batch];
    for (const m of this.mechanics) {
      if (!m.onLink) continue;
      const to = this.node(link.to);
      if (to) out = out.flatMap((b) => m.onLink!(this, link, from, to, b) ?? [b]);
    }
    return out;
  }

  /**
   * A batch finished every stage. Its latency is F + X where F is deterministic and X ~ Exp(jitter),
   * so a fraction of it lands in the tail: over the timeout (failed) or over the SLO (slow).
   */
  complete(node: NodeState, b: Batch): void {
    const s = this.state;
    for (const m of this.mechanics) m.onComplete?.(this, node, b);
    // Background work (e.g. a queue consumer after the user already got their answer) is accounted
    // by the mechanic that created it, never again as a user request.
    if (b.meta?.background === true || isHostile(this.content, b.type)) return;
    const traffic = this.content.traffic[b.type]!;
    const F = b.latencyMs;
    const q = b.jitterMs;
    const over = (x: number) => (x <= F ? 1 : q > 0 ? Math.exp(-(x - F) / q) : 0);
    const blame = b.hot ?? node.id;
    const timeoutFrac = over(traffic.timeoutMs);
    const sloMs = Math.min(this.level.slo.latencyMs, traffic.timeoutMs);
    const slowFrac = Math.max(0, over(sloMs) - timeoutFrac);
    const timedOut = b.count * timeoutFrac;
    const slow = b.count * slowFrac;
    const good = b.count - timedOut - slow;
    this.bad(blame, timedOut, 'timeout', { ...b, count: timedOut });
    if (slow > 0) this.bad(blame, slow, this.slowCauseOf(blame, b));
    const served = good + slow;
    if (served > 0) this.earn(served * traffic.price);
    if (served > 0) {
      // Distribute served requests over histogram buckets up to the timeout.
      let prev = 0;
      for (let i = 0; i < LATENCY_EDGES.length; i++) {
        const lo = prev;
        const hi = Math.min(LATENCY_EDGES[i]!, traffic.timeoutMs);
        prev = LATENCY_EDGES[i]!;
        if (lo >= traffic.timeoutMs) break;
        const mass = b.count * (over(lo) - over(hi));
        if (mass > 0) {
          s.stats.latencyHist[i]! += mass;
          this.tickHist[i]! += mass;
        }
      }
    }
    this.good(good);
  }

  private slowCauseOf(nodeId: string, b: Batch): string {
    if (b.slowCause) return b.slowCause;
    for (const m of this.mechanics) {
      const c = m.slowCauseOf?.(this, nodeId, b);
      if (c) return c;
    }
    return 'slow';
  }

  /** Count requests as good (succeeded within SLO) without latency accounting. */
  good(count: number): void {
    this.state.stats.good += count;
    this.tickGood += count;
  }

  /** Call paths outside the player's links, for the renderer. */
  virtualLinks(): VirtualLink[] {
    return this.mechanics.flatMap((m) => m.virtualLinks?.(this) ?? []);
  }

  /** What to show on a player link, for the renderer. */
  linkInfo(link: LinkState): LinkInfo | undefined {
    for (const m of this.mechanics) {
      const v = m.linkInfo?.(this, link);
      if (v) return v;
    }
    return undefined;
  }

  /** Spend money on usage (e.g. data transfer between regions). Reported as upkeep. */
  spend(amount: number): void {
    this.state.stats.upkeep += amount;
    this.state.money -= amount;
  }

  /** Add income for served requests, scaled by the level's `incomeScale`. */
  earn(price: number): void {
    const amount = price * (this.level.incomeScale ?? 1);
    this.state.stats.income += amount;
    this.state.money += amount;
  }

  /**
   * Count requests as bad. When the batch is known, mechanics may take some of them over first
   * (interceptBad), e.g. to retry them; only the remainder burns error budget.
   */
  bad(nodeId: string, count: number, cause: BadCause, batch?: Batch): void {
    if (count <= 1e-12) return;
    // Dropped attack traffic is not a failed user request.
    if (batch && isHostile(this.content, batch.type)) return;
    if (batch) {
      for (const m of this.mechanics) {
        if (!m.interceptBad) continue;
        const taken = Math.max(0, Math.min(count, m.interceptBad(this, nodeId, count, cause, { ...batch, count })));
        count -= taken;
        if (count <= 1e-12) return;
      }
    }
    const s = this.state;
    const key = `${nodeId}|${cause}`;
    s.stats.bad[key] = (s.stats.bad[key] ?? 0) + count;
    const weighted = count * (this.weightOf[cause] ?? 1);
    s.stats.budgetUsed += weighted;
    s.budgetUsed += weighted;
    this.tickBad += count;
    const isError = !this.nonErrors.has(cause);
    if (isError) this.tickFail += count;
    const blind = this.blind.has(cause);
    if (blind) this.tickBlind += count;
    const n = this.node(nodeId);
    if (n && isError && !(blind && this.signalView() === 'internal')) n.failedTick += count;
    // Fractional tails below half a request are noise, not an event worth a timeline entry.
    if (s.stats.bad[key]! >= 0.5) this.timeline('bad', nodeId, cause);
  }

  dropQueue(node: NodeState, cause: BadCause): void {
    for (const q of node.queue) {
      const { waitMs: _w, ...b } = q;
      this.bad(node.id, q.count, cause, b);
    }
    node.queue = [];
    node.queued = 0;
  }

  /** Add a postmortem timeline line. 'bad' and 'saturated' are recorded once per node(+cause). */
  timeline(kind: string, node: string, cause?: BadCause, value?: number): void {
    const st = this.state.stats;
    if (kind === 'bad' || kind === 'saturated') {
      const key = `${kind}|${node}|${cause ?? ''}`;
      if (st.seen[key]) return;
      st.seen[key] = true;
    }
    if (st.timeline.length >= TIMELINE_MAX) return;
    st.timeline.push({
      t: Math.round(this.state.waveTick * TICK_SEC * 10) / 10,
      kind,
      node,
      ...(cause ? { cause } : {}),
      ...(value !== undefined ? { value } : {}),
    });
  }

  private endWave(outcome: 'cleared' | 'lost', lossReason?: 'budget' | 'bankrupt'): void {
    const s = this.state;
    for (const m of this.mechanics) m.onWaveEnd?.(this);
    const st = s.stats;
    const badBy: BadRow[] = [];
    let bad = 0;
    for (const [key, count] of Object.entries(st.bad)) {
      const sep = key.lastIndexOf('|');
      const node = key.slice(0, sep);
      const cause = key.slice(sep + 1);
      badBy.push({ node, cause, count, cost: count * (this.weightOf[cause] ?? 1) });
      bad += count;
    }
    badBy.sort((a, b) => b.cost - a.cost || b.count - a.count || a.node.localeCompare(b.node) || a.cause.localeCompare(b.cause));
    const handled = st.good + bad;
    const report: WaveReport = {
      wave: s.wave,
      total: st.total,
      good: st.good,
      bad,
      sli: handled > 0 ? st.good / handled : 1,
      p50Ms: percentile(st.latencyHist, 0.5),
      p99Ms: percentile(st.latencyHist, 0.99),
      latencyHist: st.latencyHist,
      income: st.income,
      upkeep: st.upkeep,
      budgetUsed: st.budgetUsed,
      badBy,
      peaks: st.peaks,
      timeline: st.timeline,
      outcome,
      ...(lossReason ? { lossReason } : {}),
    };
    s.reports.push(report);
    for (const n of s.nodes) {
      n.down = false;
      n.queue = [];
      n.queued = 0;
      n.load = 0;
      n.waitMs = 0;
      n.arrivalRate = 0;
    }
    s.transit = [];
    s.scheduled = [];
    for (const l of s.links) l.flow = 0;
    if (outcome === 'lost') {
      s.phase = 'lost';
    } else if (s.wave + 1 >= this.level.waves.length) {
      s.phase = 'won';
      s.stars = starsFor(this.budgetLeft(), this.level);
    } else {
      s.wave++;
      s.phase = 'prep';
    }
  }
}

function validConfig(f: ConfigField, v: Scalar): boolean {
  switch (f.kind) {
    case 'select':
      return typeof v === 'string' && f.options.includes(v);
    case 'number':
      return typeof v === 'number' && Number.isFinite(v) && v >= f.min && v <= f.max;
    case 'toggle':
      return typeof v === 'boolean';
  }
}

/**
 * Merge scheduled batches that are identical apart from their count. A redelivered batch is split
 * across every consumer, so without this a message that keeps failing doubles its number of
 * batches on every round (2^n) until the game freezes.
 */
function coalesce(due: SimState['scheduled']): SimState['scheduled'] {
  if (due.length < 2) return due;
  const merged = new Map<string, SimState['scheduled'][number]>();
  for (const d of due) {
    const { count, ...rest } = d.batch;
    const key = JSON.stringify([d.node, rest]);
    const m = merged.get(key);
    if (m) m.batch = { ...m.batch, count: m.batch.count + count };
    else merged.set(key, { ...d });
  }
  return [...merged.values()];
}

function pushWindow<T>(arr: T[], v: T): void {
  arr.push(v);
  if (arr.length > RECENT_TICKS) arr.shift();
}

function sum(a: readonly number[]): number {
  let x = 0;
  for (const v of a) x += v;
  return x;
}
