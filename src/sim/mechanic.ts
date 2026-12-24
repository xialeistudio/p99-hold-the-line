import type { Sim } from './sim';
import type { AlertEntry, BadCause, Batch, CommandError, Label, LinkInfo, LinkState, NodeState, Scalar, VirtualLink, WaveEvent } from './types';

/**
 * A mechanic is a pluggable piece of sim behaviour (caching, autoscaling, retries, queues, ...).
 * Every hook is optional. Hooks run for every registered mechanic in registration order; a
 * mechanic decides from the component/traffic/level data (params, cacheFor, autoscale, config)
 * whether it applies to a given node or batch.
 *
 * Rules (same as the rest of src/sim): pure and deterministic. No DOM, no Math.random, no Date.
 * Use sim.random() for randomness. Keep runtime state in node.ext[id] / sim.state.ext[id] as
 * plain JSON data.
 *
 * Every string a mechanic introduces needs i18n entries in both locales:
 *   causes        -> cause.<c>, action.<c>
 *   timelineKinds -> timeline.<k>
 *   eventKinds    -> forecast.<k>
 *   labels        -> whatever keys nodeInfo / inspect return
 */
export interface Mechanic {
  id: string;
  /** Bad causes this mechanic reports. */
  causes?: string[];
  /**
   * Error-budget weight per cause (default 1). Use > 1 for violations of hard requirements
   * (e.g. a double charge), so one incident costs as much as many slow requests.
   */
  causeWeights?: Record<string, number>;
  /** Causes that are not "errors" for the errors golden signal (like 'slow'). */
  nonErrorCauses?: string[];
  /** More specific names for 'slow' (set as Batch.slowCause): served, but over the SLO. Never errors. */
  slowCauses?: string[];
  timelineKinds?: string[];
  eventKinds?: string[];
  /**
   * Causes that internal telemetry cannot see (failures outside the monitored system, e.g. an
   * expired edge certificate). With the 'internal' signal view they are left out of the HUD's
   * traffic / errors / SLI and of node failure effects; the error budget still counts them.
   */
  blindCauses?: string[];

  // ---- lifecycle
  /** A wave starts: reset per-wave runtime state. */
  onWaveStart?(sim: Sim): void;
  /** A wave ends (cleared or lost). */
  onWaveEnd?(sim: Sim): void;
  /** A wave event fires. Return true if handled. */
  onEvent?(sim: Sim, ev: WaveEvent): boolean;
  /** Start of every tick, before events and spawning. */
  preTick?(sim: Sim): void;
  /** Once per node per tick, after arrival rates are updated and before serving. */
  beforeServe?(sim: Sim, node: NodeState): void;
  /** End of every tick, after serving and economy. */
  postTick?(sim: Sim): void;

  // ---- node properties (first mechanic returning a number wins)
  capacity?(sim: Sim, node: NodeState): number | undefined;
  queueLimit?(sim: Sim, node: NodeState): number | undefined;
  upkeep?(sim: Sim, node: NodeState): number | undefined;
  /** Per-request service time override (e.g. a degraded dependency). */
  serviceMs?(sim: Sim, node: NodeState): number | undefined;

  // ---- request flow
  /**
   * A batch arrives at a node (after the link). Return undefined to leave it alone, a batch to
   * replace it, or null if the mechanic consumed it (dropped, deferred, answered).
   */
  onArrive?(sim: Sim, node: NodeState, batch: Batch): Batch | null | undefined;
  /**
   * A node served a batch and is about to route it. `stageId` is the stage the batch was
   * waiting for at this node. Return a list to replace the batch (split, tag, drop), or undefined.
   */
  onServed?(sim: Sim, node: NodeState, batch: Batch, stageId: string | undefined): Batch[] | undefined;
  /** Remove downstream links the node will not use for this batch. */
  filterTargets?(sim: Sim, node: NodeState, links: LinkState[], batch: Batch): LinkState[] | undefined;
  /** Relative share per remaining link (first mechanic returning weights wins). */
  weights?(sim: Sim, node: NodeState, links: LinkState[], batch: Batch): number[] | undefined;
  /**
   * A batch is about to travel `link`, after routing split it. Return a list to replace it (add
   * latency, tag, split), an empty list if it was consumed (e.g. the link is cut), or undefined to
   * leave it alone. Mechanics run in order, each on the output of the one before.
   */
  onLink?(sim: Sim, link: LinkState, from: NodeState, to: NodeState, batch: Batch): Batch[] | undefined;
  /** A batch passed all its stages (before tail/SLO accounting). */
  onComplete?(sim: Sim, node: NodeState, batch: Batch): void;
  /**
   * Requests are about to count as bad. Return how many of `count` the mechanic takes over
   * (e.g. it will retry them), from 0 to count. Only called when the batch is known.
   */
  interceptBad?(sim: Sim, nodeId: string, count: number, cause: BadCause, batch: Batch): number;
  /**
   * A request was served but slower than the SLO, blamed on `nodeId`. Return one of the mechanic's
   * `slowCauses` when the reason is not plain queueing. First answer wins; Batch.slowCause goes first.
   */
  slowCauseOf?(sim: Sim, nodeId: string, batch: Batch): BadCause | undefined;

  // ---- player commands
  /** Validate / apply side effects of a config change. Return an error to reject it. */
  onConfigure?(sim: Sim, node: NodeState, key: string, value: Scalar): CommandError | undefined;

  // ---- presentation (sim-side, returns i18n labels)
  /** False hides the node's live metrics (fog of war). First mechanic returning a boolean wins. */
  observed?(sim: Sim, node: NodeState): boolean | undefined;
  /** Replace the one-line info label under a node. */
  nodeInfo?(sim: Sim, node: NodeState): Label | undefined;
  /** Extra inspector lines for a node. */
  inspect?(sim: Sim, node: NodeState): Label[] | undefined;

  /**
   * Calls that do not follow a player link (e.g. a third party's webhook), drawn as dashed arrows so
   * the traffic on screen has a visible origin.
   */
  virtualLinks?(sim: Sim): VirtualLink[] | undefined;

  /** Text and state drawn on a player link (e.g. the round trip between regions). First answer wins. */
  linkInfo?(sim: Sim, link: LinkState): LinkInfo | undefined;

  /** Which perspective the HUD golden signals use: 'internal' (white-box) or 'user' (black-box). Default 'user'. */
  signalView?(sim: Sim): 'internal' | 'user' | undefined;
  /** Entries for the alert panel (newest first, possibly empty). The panel is only shown when some mechanic returns an array. */
  alerts?(sim: Sim): AlertEntry[] | undefined;
}
