import type { Mechanic } from '../mechanic';
import type { NodeState } from '../types';
import { TICK_SEC, type Sim } from '../sim';

/** Runtime state of an autoscaling group (node.ext.autoscale). */
export interface AutoscaleState {
  instances: number;
  /** Ready tick of each instance still warming up. */
  pending: number[];
  lowSinceTick: number;
}

/** Autoscaling state of a node, or undefined if it is not an autoscaling group. */
export function autoscaleState(node: NodeState): AutoscaleState | undefined {
  return node.ext.autoscale as AutoscaleState | undefined;
}

function ensure(node: NodeState, min: number): AutoscaleState {
  let st = autoscaleState(node);
  if (!st) {
    st = { instances: min, pending: [], lowSinceTick: -1 };
    node.ext.autoscale = st;
  }
  return st;
}

/**
 * The control plane that starts instances is unavailable until this tick (sim.state.ext.launchBlock).
 * Running instances are not affected.
 */
interface LaunchBlock {
  until: number;
  /** Groups that already reported a failed launch. */
  told: string[];
}

export function blockLaunches(sim: Sim, untilTick: number): void {
  sim.state.ext.launchBlock = { until: untilTick, told: [] } satisfies LaunchBlock;
}

const launchBlock = (sim: Sim): LaunchBlock | undefined => {
  const block = sim.state.ext.launchBlock as LaunchBlock | undefined;
  return block && sim.state.tick < block.until ? block : undefined;
};

const minOf = (node: NodeState, fallback: number) => (typeof node.config.minInstances === 'number' ? node.config.minInstances : fallback);

/**
 * Target-tracking autoscaling groups (ComponentDef.autoscale): capacity = instances × unit,
 * launches instances that serve after a warm-up delay, scales in after load stays low.
 * No launches while the control plane is blocked (blockLaunches); `launch-blocked` on the timeline.
 * Config `minInstances` sets the floor; it can be changed during a wave (new instances warm up).
 */
export const autoscale: Mechanic = {
  id: 'autoscale',
  // Slow because the instances that were counted on never started.
  causes: ['launch-blocked'],
  slowCauses: ['launch-blocked'],
  timelineKinds: ['scale-out', 'scale-in', 'launch-blocked'],
  capacity(sim, node) {
    const as = sim.comp(node).autoscale;
    return as ? ensure(node, minOf(node, as.defaultMin)).instances * as.unitCapacity : undefined;
  },
  queueLimit(sim, node) {
    const as = sim.comp(node).autoscale;
    return as ? Math.max(1, ensure(node, minOf(node, as.defaultMin)).instances) * as.unitQueue : undefined;
  },
  upkeep(sim, node) {
    const as = sim.comp(node).autoscale;
    if (!as) return undefined;
    const st = ensure(node, minOf(node, as.defaultMin));
    return (st.instances + st.pending.length) * as.unitUpkeep;
  },
  onConfigure(sim, node, key, value) {
    const as = sim.comp(node).autoscale;
    if (!as || key !== 'minInstances') return undefined;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > as.maxInstances) return 'invalid-config';
    // In prep the floor is simply the starting fleet. During a wave a higher floor launches
    // instances that still need their warm-up (beforeServe); a lower one scales in as usual.
    if (sim.state.phase !== 'wave') ensure(node, value).instances = value;
    return undefined;
  },
  onWaveStart(sim) {
    delete sim.state.ext.launchBlock;
    for (const n of sim.state.nodes) {
      const as = sim.comp(n).autoscale;
      if (as) n.ext.autoscale = { instances: minOf(n, as.defaultMin), pending: [], lowSinceTick: -1 } satisfies AutoscaleState;
    }
  },
  slowCauseOf(sim, nodeId) {
    return launchBlock(sim)?.told.includes(nodeId) ? 'launch-blocked' : undefined;
  },
  nodeInfo(sim, node) {
    return sim.comp(node).autoscale && launchBlock(sim)?.told.includes(node.id) ? { key: 'ch9.info.launch-blocked', params: { n: autoscaleState(node)!.instances } } : undefined;
  },
  beforeServe(sim, n) {
    const as = sim.comp(n).autoscale;
    if (!as || n.down) return;
    const st = ensure(n, minOf(n, as.defaultMin));
    const tick = sim.state.tick;
    const ready = st.pending.filter((t) => t <= tick).length;
    if (ready) {
      st.instances += ready;
      st.pending = st.pending.filter((t) => t > tick);
    }
    const min = minOf(n, as.defaultMin);
    const desired = Math.min(as.maxInstances, Math.max(min, Math.ceil(n.arrivalRate / (as.unitCapacity * as.targetUtil) - 1e-9)));
    const planned = st.instances + st.pending.length;
    const block = desired > planned ? launchBlock(sim) : undefined;
    if (block) {
      if (!block.told.includes(n.id)) {
        block.told.push(n.id);
        sim.timeline('launch-blocked', n.id, undefined, desired);
      }
    } else if (desired > planned) {
      const readyAt = tick + Math.round(as.warmupSec / TICK_SEC);
      for (let i = planned; i < desired; i++) st.pending.push(readyAt);
      sim.timeline('scale-out', n.id, undefined, desired);
    }
    if (desired < st.instances && st.pending.length === 0) {
      if (st.lowSinceTick < 0) st.lowSinceTick = tick;
      else if ((tick - st.lowSinceTick) * TICK_SEC >= as.scaleInSec) {
        st.instances = desired;
        st.lowSinceTick = -1;
        sim.timeline('scale-in', n.id, undefined, desired);
      }
    } else {
      st.lowSinceTick = -1;
    }
  },
};
