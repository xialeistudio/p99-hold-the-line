// Content definitions (implemented as data in src/content) and sim state types.
// Everything here is plain data so state can be serialized, replayed and inspected.
//
// Extension points for new mechanics (see src/sim/mechanic.ts and docs/engine.md):
// - ComponentDef.params / TrafficTypeDef.params: mechanic-specific static data
// - ComponentDef.config: player-configurable fields (UI is generated from these)
// - NodeState.config / NodeState.ext: per-node config values and mechanic runtime state
// - Batch.meta: per-batch tags (attempt number, version, deadline, ...)
// - WaveEvent.kind / BadCause / TimelineEntry.kind are open strings registered by mechanics

export type StageId = string;
export type ComponentId = string;
export type TrafficTypeId = string;
export type NodeId = string;
export type LinkId = string;

/** Plain JSON-ish value used for params, config and metadata. */
export type Scalar = number | string | boolean;

/** One capacity level of a component. Upgrading moves a node to the next tier. */
export interface ComponentTier {
  /** Requests per second the node can handle. */
  capacity: number;
  /** Max requests waiting in the node's queue. */
  queue: number;
  /** Price to build (tier 0) or to upgrade into this tier. */
  cost: number;
  /** Money per second while a wave is running. */
  upkeep: number;
  /** For caches: fraction of requests answered from cache (the rest miss and go downstream). */
  hitRatio?: number;
  /** Mechanic-specific per-tier values. */
  params?: Record<string, Scalar>;
}

/**
 * Autoscaling group: capacity comes from a number of identical instances that is adjusted
 * automatically (target tracking on utilization), with a warm-up delay before new instances serve.
 */
export interface AutoscaleDef {
  unitCapacity: number;
  unitQueue: number;
  /** Per instance, per second. Instances that are still warming up are billed too. */
  unitUpkeep: number;
  maxInstances: number;
  /** Minimum instance count a new group starts with (player-configurable via config `minInstances`). */
  defaultMin: number;
  /** Utilization the group tries to hold (desired = ceil(arrival rate / (unit capacity × target))). */
  targetUtil: number;
  /** Seconds from launch until a new instance can serve. */
  warmupSec: number;
  /** Seconds load must stay low before the group scales in. */
  scaleInSec: number;
}

/**
 * A player-configurable setting on a component. The inspector UI is generated from these.
 * i18n: `config.<key>.name`, `config.<key>.desc`; select options `config.<key>.<option>` and
 * `config.<key>.<option>.desc`.
 */
export type ConfigField =
  | { key: string; kind: 'select'; options: string[]; default: string; live?: boolean }
  | { key: string; kind: 'number'; min: number; max: number; step: number; default: number; unit?: string; live?: boolean }
  | { key: string; kind: 'toggle'; default: boolean; live?: boolean };

export interface ComponentDef {
  id: ComponentId;
  /** i18n keys. */
  nameKey: string;
  descKey: string;
  /** Processing stages this component completes (e.g. 'compute'). Empty = pure forwarder. */
  provides: StageId[];
  tiers: ComponentTier[];
  /** Latency added to each request that passes through, in milliseconds. */
  serviceMs: number;
  /**
   * Queueing variability. Mean random queueing delay is serviceMs * queueFactor * rho / (1 - rho)
   * (M/M/1 shape; < 1 for multi-worker nodes that smooth bursts). This is what makes P99 rise
   * long before the node starts dropping requests.
   */
  queueFactor: number;
  maxIn: number;
  maxOut: number;
  /** Seconds after a downstream node dies before this node stops routing to it. Undefined = never notices. */
  healthCheckSec?: number;
  /** Cache in front of this stage: completes it for tier.hitRatio of requests, forwards misses downstream. */
  cacheFor?: StageId;
  autoscale?: AutoscaleDef;
  /** Player-configurable settings (routing policy, minimum instances, timeouts, ...). */
  config?: ConfigField[];
  /** Mechanic-specific static data. */
  params?: Record<string, Scalar>;
  /** Sources (e.g. Internet) are placed by the level, never by the player. */
  source?: boolean;
}

/**
 * How a node splits traffic among its downstream links (config key `policy`).
 * - round-robin: equal share per target, regardless of size.
 * - weighted: share proportional to each target's capacity (weighted round-robin).
 */
export type RoutingPolicy = 'round-robin' | 'weighted';

export interface TrafficTypeDef {
  id: TrafficTypeId;
  nameKey: string;
  /** Stages a request must pass, in order, to succeed. */
  stages: StageId[];
  /** Income per successful request. */
  price: number;
  /** Requests slower than this count as failed (the client gave up). */
  timeoutMs: number;
  /**
   * Mechanic-specific static data. Read by the core: `hostile: true` = attack traffic. It uses
   * links, queues and capacity like any other, but is never a user request: it does not grow the
   * error budget and is neither good nor bad. Mechanics report the damage it does with their own
   * causes (call Sim.bad without the batch).
   */
  params?: Record<string, Scalar>;
}

/** Piecewise-linear rate curve: [secondInWave, requestsPerSecond]. */
export type RateCurve = ReadonlyArray<readonly [number, number]>;

export interface TrafficStream {
  type: TrafficTypeId;
  /** Source node id where this traffic enters. */
  from: NodeId;
  rate: RateCurve;
}

/**
 * Something that happens during a wave. `kind` is handled by a mechanic (Mechanic.eventKinds);
 * built in: 'node-down' (target 'busiest': the worker that served most so far).
 * i18n: `forecast.<kind>` with params {at, dur, ...params}.
 */
export interface WaveEvent {
  kind: string;
  /** Second in the wave. */
  at: number;
  duration?: number;
  target?: string;
  params?: Record<string, Scalar>;
}

export interface WaveDef {
  duration: number;
  boss?: boolean;
  /** i18n key shown before the wave starts. */
  introKey?: string;
  traffic: TrafficStream[];
  /** Random rate jitter, as a fraction (0.1 = ±10%). */
  noise?: number;
  events?: WaveEvent[];
}

export interface SourcePlacement {
  id: NodeId;
  component: ComponentId;
  x: number;
  y: number;
}

/** A node the level starts with (the system the player inherits). `id` must not look like `n123`. */
export interface PrebuiltNode {
  id: NodeId;
  component: ComponentId;
  x: number;
  y: number;
  tier?: number;
  config?: Record<string, Scalar>;
  /** The player cannot decommission it, e.g. a settings panel or the only copy of the data. */
  fixed?: boolean;
}

/** A line on the level's requirement card (PLAN.md §4.3). */
export interface Requirement {
  /** hard = must never be violated (✅), latency = SLO-style (⏱), soft = may be relaxed (🟡). */
  kind: 'hard' | 'latency' | 'soft';
  /** i18n key. */
  key: string;
}

/** A part of the grid that is a separate geographic region (chapter 9). Rectangle in cells. */
export interface RegionDef {
  id: string;
  /** i18n key. */
  nameKey: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LevelDef {
  id: string;
  /** i18n key of the level's codename, e.g. "HOCKEY STICK" (same text in every locale). */
  codeKey: string;
  /** i18n key of the one-line subtitle naming the scenario and concept. */
  subtitleKey: string;
  briefKey: string;
  /** Shown after the player loses, never up front: the intuitive approach should get to fail first. */
  hintKey?: string;
  grid: { w: number; h: number };
  /**
   * Regions the grid is divided into. A node belongs to the region of its cell (Sim.regionOf) and
   * cannot be moved to another one. Omit for single-region levels.
   */
  regions?: RegionDef[];
  /** Round-trip time between pairs of regions, in ms (symmetric; see Sim.rttMs). */
  rtt?: ReadonlyArray<readonly [string, string, number]>;
  /** Max number of nodes per component, however much money there is. Prebuilt nodes count. */
  quota?: Record<ComponentId, number>;
  /**
   * What the level's latency measures when it is not request latency (e.g. time to first token,
   * result freshness). i18n keys: `<key>` (short label) and `<key>.desc` (HUD tooltip).
   */
  latencyLabelKey?: string;
  startMoney: number;
  /**
   * Multiplier on the income of every served request; default 1. Prices are shared between levels, so
   * use this to make money a real constraint in a level with a lot of traffic.
   */
  incomeScale?: number;
  /** Service level objective: `target` of requests must succeed within `latencyMs`. */
  slo: { target: number; latencyMs: number };
  /**
   * Fraction of error budget left needed for [2, 3] stars; default [0.5, 0.75]. Set it where the
   * scenario itself costs budget whatever the player builds (e.g. the time to detect a bad
   * release), so that the best practice still earns 3 stars. Checked by tests/balance.ts.
   */
  stars?: readonly [number, number];
  /** Optional business requirements shown in the briefing. */
  requirements?: Requirement[];
  sources: SourcePlacement[];
  unlocked: ComponentId[];
  prebuilt?: PrebuiltNode[];
  prelinks?: Array<[NodeId, NodeId]>;
  /** Knowledge cards (card ids) shown with this level's results. */
  cards?: string[];
  /** Mechanic-specific level data. */
  params?: Record<string, Scalar>;
  waves: WaveDef[];
}

export interface ContentDB {
  components: Record<ComponentId, ComponentDef>;
  traffic: Record<TrafficTypeId, TrafficTypeDef>;
}

// ---------------------------------------------------------------- state

/**
 * Why a request counts against the error budget. Core causes are listed in CORE_BAD_CAUSES;
 * mechanics add their own (Mechanic.causes). 'slow' = succeeded but slower than the SLO.
 * i18n: `cause.<cause>` and `action.<cause>`.
 */
export type BadCause = string;
export const CORE_BAD_CAUSES: readonly BadCause[] = ['no-route', 'queue-full', 'timeout', 'node-down', 'slow'];

/** A batch of `count` identical requests. Counts are fractional: the sim models flow, not individuals. */
export interface Batch {
  type: TrafficTypeId;
  count: number;
  /** Index of the next stage to complete in the traffic type's stage list. */
  stage: number;
  /** Deterministic latency so far: network + service + backlog wait. */
  latencyMs: number;
  /** Mean of the random (exponential) queueing delay accumulated so far. Drives the tail. */
  jitterMs: number;
  /** Node that added the most queueing delay, for blaming slow requests. */
  hot: NodeId | null;
  hotMs: number;
  /** Why the `hot` node was slow, when it was not queueing (see Mechanic.slowCauses). Default 'slow'. */
  slowCause?: BadCause;
  /**
   * Mechanic tags (attempt, version, deadline, ...). Batches are split by spreading, so treat
   * meta as immutable: replace the object, never mutate it in place.
   * Reserved: `background: true` = work done after the user was answered; completing it does not
   * count as a user request (no good/latency/income), and failures should be reported by the
   * mechanic with its own causes.
   */
  meta?: Readonly<Record<string, Scalar>>;
}

/** A call path that is not a player link; see Mechanic.virtualLinks. */
export interface VirtualLink {
  from: NodeId;
  to: NodeId;
  /** i18n key of the short label drawn on the arrow. */
  labelKey: string;
  /** Requests per second. */
  flow: number;
}

/** What the renderer shows on a player link; see Mechanic.linkInfo. */
export interface LinkInfo {
  label?: Label;
  /** The link is cut (network partition). */
  broken?: boolean;
}

export interface QueuedBatch extends Batch {
  /** Expected wait in queue, computed at enqueue time from the work ahead of it. */
  waitMs: number;
}

export interface TransitBatch extends Batch {
  link: LinkId;
  from: NodeId;
  to: NodeId;
  /** Ticks spent on the link so far. */
  progress: number;
}

/** A batch that will arrive at a node at a later tick (retries, delayed jobs, async consumers). */
export interface ScheduledBatch {
  atTick: number;
  node: NodeId;
  batch: Batch;
}

export interface NodeState {
  id: NodeId;
  component: ComponentId;
  tier: number;
  x: number;
  y: number;
  /** Money spent on this node during the current prep phase (refundable on removal). */
  prepSpent: number;
  down: boolean;
  downSinceTick: number;
  downUntilTick: number;
  queue: QueuedBatch[];
  queued: number;
  /** Requests served in the last tick divided by per-tick capacity. */
  load: number;
  /** Smoothed arrival rate (req/s), used for utilization-driven queueing delay. */
  arrivalRate: number;
  /** Mean queueing delay a request currently sees here (backlog + random part), ms. */
  waitMs: number;
  /** Requests served in the current wave. */
  served: number;
  /** Requests failed at this node in the last tick (for render effects). */
  failedTick: number;
  /** Values of the component's ConfigFields. */
  config: Record<string, Scalar>;
  /** Mechanic runtime state, keyed by mechanic id. Must stay JSON-serializable. */
  ext: Record<string, unknown>;
}

export interface LinkState {
  id: LinkId;
  from: NodeId;
  to: NodeId;
  /** Requests per second carried, smoothed. */
  flow: number;
}

/**
 * A postmortem timeline line. Core kinds: bad, saturated, node-down, node-up, scale-out, scale-in;
 * mechanics add more (Mechanic.timelineKinds). i18n: `timeline.<kind>` with {node, cause, value}.
 */
export interface TimelineEntry {
  /** Seconds since wave start. */
  t: number;
  kind: string;
  node: NodeId;
  cause?: BadCause;
  value?: number;
}

export interface BadRow {
  node: NodeId;
  cause: BadCause;
  count: number;
  /** Error budget burned: count x the weight of the cause. Rows are ranked by this. */
  cost: number;
}

/** The most loaded moment of a node during a wave (evidence for the postmortem). */
export interface NodePeak {
  /** Seconds since wave start. */
  t: number;
  qps: number;
  capacity: number;
}

export interface WaveReport {
  wave: number;
  total: number;
  /** Succeeded within the SLO latency. */
  good: number;
  /** Failed or slower than the SLO latency. */
  bad: number;
  /** good / (good + bad). */
  sli: number;
  p50Ms: number;
  p99Ms: number;
  /** Latency histogram of successful requests (see LATENCY_EDGES). */
  latencyHist: number[];
  income: number;
  upkeep: number;
  budgetUsed: number;
  badBy: BadRow[];
  /** Busiest moment per node, by utilization. */
  peaks: Record<NodeId, NodePeak>;
  timeline: TimelineEntry[];
  outcome: 'cleared' | 'lost';
  lossReason?: 'budget' | 'bankrupt';
}

export type Phase = 'prep' | 'wave' | 'won' | 'lost';

export interface WaveStats {
  total: number;
  good: number;
  income: number;
  upkeep: number;
  budgetUsed: number;
  bad: Record<string, number>; // key `${node}|${cause}`
  latencyHist: number[];
  timeline: TimelineEntry[];
  peaks: Record<NodeId, NodePeak>;
  seen: Record<string, true>;
}

export interface SimState {
  levelId: string;
  seed: number;
  rng: number;
  tick: number;
  phase: Phase;
  wave: number;
  waveTick: number;
  money: number;
  /** Error budget for the whole level, in requests. */
  budget: number;
  budgetUsed: number;
  nodes: NodeState[];
  links: LinkState[];
  transit: TransitBatch[];
  scheduled: ScheduledBatch[];
  nextId: number;
  stats: WaveStats;
  /** Per-tick good/bad counts and latency histograms for the last few seconds (live readouts). */
  recentGood: number[];
  recentBad: number[];
  /** Subset of recentBad that actually failed (not merely slow): the "errors" golden signal. */
  recentFail: number[];
  /** Subset of recentBad caused by "blind" causes (Mechanic.blindCauses): invisible to internal telemetry. */
  recentBlind: number[];
  recentHist: number[][];
  reports: WaveReport[];
  /** Set when the level is won: 1-3 by remaining error budget. */
  stars: number;
  /** Level-wide mechanic state, keyed by mechanic id. */
  ext: Record<string, unknown>;
}

// ---------------------------------------------------------------- commands

export type Command =
  | { kind: 'build'; component: ComponentId; x: number; y: number }
  | { kind: 'remove'; node: NodeId }
  /** Move a node to an empty cell of its region. Layout only (cells do not affect the sim), so allowed during a wave. */
  | { kind: 'move'; node: NodeId; x: number; y: number }
  | { kind: 'connect'; from: NodeId; to: NodeId }
  | { kind: 'disconnect'; link: LinkId }
  | { kind: 'upgrade'; node: NodeId }
  /** Set one ConfigField. Allowed during a wave only if the field is `live`. */
  | { kind: 'configure'; node: NodeId; key: string; value: Scalar }
  | { kind: 'start-wave' };

export type CommandError =
  | 'not-prep'
  | 'no-money'
  | 'occupied'
  | 'out-of-bounds'
  | 'locked'
  | 'not-found'
  | 'source-fixed'
  | 'prebuilt-fixed'
  | 'self-link'
  | 'duplicate-link'
  | 'max-out'
  | 'max-in'
  | 'cycle'
  | 'max-tier'
  | 'invalid-config'
  | 'region-fixed'
  | 'quota';

export type CommandResult = { ok: true; id?: string } | { ok: false; error: CommandError };

/** Text reference for UI produced by the sim: an i18n key plus params. */
export interface Label {
  key: string;
  params?: Record<string, string | number>;
}

/** One line of the alert panel (produced by Mechanic.alerts). `t` = seconds since wave start. */
export interface AlertEntry {
  t: number;
  label: Label;
}
