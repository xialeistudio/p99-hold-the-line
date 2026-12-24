import type { Mechanic } from '../mechanic';
import type { Sim } from '../sim';
import { TICK_SEC } from '../sim';
import type { Batch, NodeState } from '../types';

/** Runtime state of a versioned service during one release cycle (node.ext.release). */
export interface ReleaseState {
  active: boolean;
  /** Whether the new version carries a defect (decided by the level, never random). */
  faulty: boolean;
  /** Fraction of new-version requests that fail when faulty. */
  err: number;
  /** 'build' = a broken binary; 'feature' = a defect behind a feature flag. */
  scope: string;
  /** Fraction of traffic currently served by the new version. */
  share: number;
  stage: number;
  stageTick: number;
  startTick: number;
  /** Tick when an ongoing rollback completes, or -1. */
  rollTo: number;
  done: 'none' | 'promoted' | 'rolled-back';
  /** New-version requests seen / failed (what the canary analysis looks at). */
  samples: number;
  failed: number;
  /** Blue environment is kept (and billed) until this tick. */
  bgUntil: number;
}

export const releaseState = (node: NodeState): ReleaseState | undefined => node.ext.release as ReleaseState | undefined;

const num = (sim: Sim, node: NodeState, key: string, fallback: number): number => {
  const v = sim.comp(node).params?.[key];
  return typeof v === 'number' ? v : fallback;
};

/**
 * Fail a fraction of a batch because the node runs a defective version/config. Returns the
 * surviving part of the batch (or an empty list). `track` receives the exposed and failed counts.
 */
export function failShare(
  sim: Sim,
  node: NodeState,
  b: Batch,
  exposed: number,
  err: number,
  cause: string,
  track: { samples: number; failed: number },
): Batch[] {
  const seen = b.count * exposed;
  const fail = seen * err;
  track.samples += seen;
  track.failed += fail;
  if (fail <= 0) return [b];
  sim.bad(node.id, fail, cause, { ...b, count: fail });
  const rest = b.count - fail;
  return rest > 1e-12 ? [{ ...b, count: rest }] : [];
}

function rollbackSec(sim: Sim, node: NodeState, st: ReleaseState): number {
  if (st.scope === 'feature' && node.config.featureFlag === true) return num(sim, node, 'flagSec', 0.3);
  const mode = node.config.rollout;
  if (mode === 'blue-green') return num(sim, node, 'switchSec', 1);
  if (mode === 'canary') return num(sim, node, 'canaryDrainSec', 2);
  // In place: rolling back means building and redeploying the previous version.
  return num(sim, node, 'redeploySec', 25);
}

function startRollback(sim: Sim, node: NodeState, st: ReleaseState, sec: number): void {
  if (!st.active || st.rollTo >= 0 || st.share <= 0) return;
  st.rollTo = sim.state.tick + Math.max(1, Math.round(sec / TICK_SEC));
  sim.timeline('release-rollback', node.id, undefined, Math.round(sec * 10) / 10);
}

const isReleasable = (sim: Sim, node: NodeState) => sim.comp(node).params?.release === 1;

/**
 * Versioned releases: wave event 'deploy' ships a new version to every node whose component has
 * params.release. The rollout strategy (config `rollout`) decides how much traffic sees it at
 * once: all-at-once, or a canary that ramps up on a timer. A defective version (event params
 * bug=1, err, scope) fails `err` of the requests it serves with cause 'bad-release'.
 * Rollback speed depends on the strategy (in-place redeploy is slow, blue/green switch and a
 * feature-flag flip are fast). `autoRollback` rolls back when the new version's error rate
 * exceeds a threshold; `rollback` (live toggle) is the manual escape hatch.
 */
export const release: Mechanic = {
  id: 'release',
  causes: ['bad-release'],
  eventKinds: ['deploy'],
  timelineKinds: ['release-start', 'release-promote', 'release-rollback', 'release-rolledback'],
  onWaveStart(sim) {
    for (const n of sim.state.nodes) {
      if (!isReleasable(sim, n)) continue;
      delete n.ext.release;
      if ('rollback' in n.config) n.config.rollback = false;
    }
  },
  onEvent(sim, ev) {
    if (ev.kind !== 'deploy') return false;
    const tick = sim.state.tick;
    for (const n of sim.state.nodes) {
      if (!isReleasable(sim, n) || (ev.target && ev.target !== n.id)) continue;
      const canary = n.config.rollout === 'canary';
      const pct = typeof n.config.canaryPct === 'number' ? n.config.canaryPct / 100 : 0.05;
      const st: ReleaseState = {
        active: true,
        faulty: ev.params?.bug === 1,
        err: typeof ev.params?.err === 'number' ? ev.params.err : 0.5,
        scope: typeof ev.params?.scope === 'string' ? ev.params.scope : 'build',
        share: canary ? pct : 1,
        stage: 0,
        stageTick: tick,
        startTick: tick,
        rollTo: -1,
        done: canary ? 'none' : 'promoted',
        samples: 0,
        failed: 0,
        bgUntil: n.config.rollout === 'blue-green' ? tick + Math.round(num(sim, n, 'bgBakeSec', 20) / TICK_SEC) : -1,
      };
      n.ext.release = st;
      sim.timeline('release-start', n.id, undefined, Math.round(st.share * 100));
    }
    return true;
  },
  onServed(sim, node, b, stageId) {
    const st = releaseState(node);
    if (!st || !st.active || st.share <= 0 || stageId === undefined || !sim.comp(node).provides.includes(stageId)) return undefined;
    if (!st.faulty) {
      st.samples += b.count * st.share;
      return undefined;
    }
    return failShare(sim, node, b, st.share, st.err, 'bad-release', st);
  },
  postTick(sim) {
    const tick = sim.state.tick;
    for (const n of sim.state.nodes) {
      const st = releaseState(n);
      if (!st || !st.active) continue;
      if (st.rollTo >= 0) {
        if (tick >= st.rollTo) {
          st.share = 0;
          st.active = false;
          st.done = 'rolled-back';
          sim.timeline('release-rolledback', n.id);
        }
        continue;
      }
      if (n.config.rollout === 'canary' && st.share < 1 && (tick - st.stageTick) * TICK_SEC >= num(sim, n, 'bakeSec', 8)) {
        const steps = [typeof n.config.canaryPct === 'number' ? n.config.canaryPct / 100 : 0.05, 0.25, 0.5, 1];
        st.stage = Math.min(steps.length - 1, st.stage + 1);
        st.share = Math.max(st.share, steps[st.stage]!);
        st.stageTick = tick;
        if (st.share >= 1) st.done = 'promoted';
        sim.timeline('release-promote', n.id, undefined, Math.round(st.share * 100));
      }
      if (
        n.config.autoRollback === true &&
        st.samples >= num(sim, n, 'minSamples', 50) &&
        st.failed / st.samples > num(sim, n, 'errThreshold', 0.05) &&
        (tick - st.startTick) * TICK_SEC >= num(sim, n, 'detectSec', 3)
      ) {
        startRollback(sim, n, st, rollbackSec(sim, n, st));
      }
    }
  },
  upkeep(sim, node) {
    const st = releaseState(node);
    // Blue/green keeps a second full environment running while the old one is the fallback.
    if (st && st.bgUntil > sim.state.tick) return sim.comp(node).tiers[node.tier]!.upkeep * 2;
    return undefined;
  },
  onConfigure(sim, node, key, value) {
    const st = releaseState(node);
    if (!st || !st.active || sim.state.phase !== 'wave') return undefined;
    if (key === 'rollback' && value === true) startRollback(sim, node, st, rollbackSec(sim, node, st));
    // Flipping the flag off is a kill switch: no redeploy needed.
    if (key === 'featureFlag' && value === false && st.scope === 'feature') startRollback(sim, node, st, num(sim, node, 'flagSec', 0.3));
    return undefined;
  },
  nodeInfo(_sim, node) {
    const st = releaseState(node);
    if (!st) return undefined;
    if (st.rollTo >= 0 && st.active) return { key: 'release.info.rolling-back' };
    if (st.done === 'rolled-back') return { key: 'release.info.rolled-back' };
    if (st.share >= 1) return { key: 'release.info.full' };
    return { key: 'release.info.canary', params: { pct: Math.round(st.share * 100) } };
  },
  inspect(_sim, node) {
    const st = releaseState(node);
    if (!st) return undefined;
    const out = [{ key: 'release.share', params: { pct: Math.round(st.share * 100) } }];
    if (st.samples >= 20) out.push({ key: 'release.err', params: { pct: Math.round((st.failed / st.samples) * 1000) / 10 } });
    return out;
  },
};
