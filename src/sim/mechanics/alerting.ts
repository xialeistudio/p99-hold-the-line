import type { Mechanic } from '../mechanic';
import { TICK_SEC } from '../sim';
import type { Sim } from '../sim';
import type { NodeState } from '../types';
import { faultsOf, isActive } from './faults';

/**
 * Alerting and the on-call engineer. Components with params.alerting (alert manager) and
 * params.probe (black-box prober) raise pages; the engineer's response is modelled, not clicked:
 *
 * - Every page either matches an active, undetected fault that the detector can see
 *   (actionable) or it does not (noise).
 * - Noise builds fatigue (0..1, decays over time). An actionable page starts the fix after
 *   fixSec x (1 + FATIGUE_SLOWDOWN x fatigue) seconds; the fault is then mitigated.
 * - A fault nobody is paged about runs until it ends by itself.
 *
 * Detectors (alert manager config `alertRule`): 'cpu' pages when a node's utilization crosses
 * `alertCpuPercent` (a cause-based alert, blind to errors that do not raise CPU); 'burn' pages when the
 * internal SLI burns the error budget faster than `alertBurnRate` x the sustainable rate (a
 * symptom-based SLO alert); 'both' = the two together; 'none'. The probe pages when the
 * user-visible failure fraction stays above PROBE_FAIL for two consecutive checks.
 */

export interface Page {
  t: number;
  kind: string;
  node: string;
  value: number;
  actionable: boolean;
}

interface AlertingState {
  fatigue: number;
  pages: Page[];
  total: number;
  noise: number;
  /** Detector latch: true while the condition holds (re-arms after it clears). */
  firing: Record<string, boolean>;
  probeFails: number;
  probeNextTick: number;
  probeGood: number;
  probeBad: number;
}

/** Fatigue added by one noise page. */
const FATIGUE_PER_NOISE = 0.1;
/** Fatigue lost per second. */
const FATIGUE_DECAY = 0.015;
/** Response time multiplier at full fatigue is 1 + this. */
const FATIGUE_SLOWDOWN = 6;
/** User-visible failure fraction the probe treats as down. */
const PROBE_FAIL = 0.05;
const PAGES_KEPT = 8;

function fresh(): AlertingState {
  return { fatigue: 0, pages: [], total: 0, noise: 0, firing: {}, probeFails: 0, probeNextTick: 0, probeGood: 0, probeBad: 0 };
}

/** Alerting state of the running wave. */
export function alertingOf(sim: Sim): AlertingState {
  let st = sim.state.ext.alerting as AlertingState | undefined;
  if (!st) {
    st = fresh();
    sim.state.ext.alerting = st;
  }
  return st;
}

const alertManagers = (sim: Sim) => sim.state.nodes.filter((n) => sim.comp(n).params?.alerting === true);
const probes = (sim: Sim) => sim.state.nodes.filter((n) => sim.comp(n).params?.probe === true);

const sum = (a: readonly number[]) => a.reduce((x, y) => x + y, 0);

function totalBad(sim: Sim): number {
  let b = 0;
  for (const v of Object.values(sim.state.stats.bad)) b += v;
  return b;
}

/** A detector fired. Returns whether the page was actionable. */
function page(sim: Sim, kind: string, node: NodeState, value: number): void {
  const st = alertingOf(sim);
  const tick = sim.state.tick;
  const fault = faultsOf(sim).find((f) => isActive(sim, f) && f.detectedTick < 0 && !f.transient && f.seen.includes(kind));
  st.total++;
  if (fault) {
    const response = fault.fixSec * (1 + FATIGUE_SLOWDOWN * st.fatigue);
    fault.detectedTick = tick;
    fault.fixTick = tick + Math.max(1, Math.round(response / TICK_SEC));
    sim.timeline('page-actionable', node.id, kind, Math.round(response));
  } else {
    st.noise++;
    st.fatigue = Math.min(1, st.fatigue + FATIGUE_PER_NOISE);
    if (st.noise % 10 === 0) sim.timeline('alert-storm', node.id, undefined, st.noise);
  }
  st.pages.push({ t: Math.round(sim.state.waveTick * TICK_SEC * 10) / 10, kind, node: node.id, value: Math.round(value), actionable: !!fault });
  if (st.pages.length > PAGES_KEPT) st.pages.shift();
}

export const alerting: Mechanic = {
  id: 'alerting',
  timelineKinds: ['page-actionable', 'alert-storm'],
  onWaveStart(sim) {
    sim.state.ext.alerting = fresh();
  },
  upkeep(sim, node) {
    const def = sim.comp(node);
    if (def.params?.probe !== true) return undefined;
    const every = typeof node.config.probeIntervalSec === 'number' ? node.config.probeIntervalSec : 10;
    // Checking more often costs more.
    return def.tiers[node.tier]!.upkeep + 6 / Math.max(1, every);
  },
  signalView(sim) {
    if (sim.level.params?.blackbox !== true) return undefined;
    return probes(sim).length > 0 ? 'user' : 'internal';
  },
  postTick(sim) {
    if (sim.state.phase !== 'wave') return;
    const st = alertingOf(sim);
    const tick = sim.state.tick;
    st.fatigue = Math.max(0, st.fatigue - FATIGUE_DECAY * TICK_SEC);

    for (const am of alertManagers(sim)) {
      const rule = String(am.config.alertRule ?? 'none');
      if (rule === 'cpu' || rule === 'both') {
        const th = Number(am.config.alertCpuPercent ?? 70) / 100;
        for (const n of sim.state.nodes) {
          const def = sim.comp(n);
          if (def.source || def.provides.length === 0 || def.cacheFor || n.down) continue;
          const key = `cpu|${n.id}`;
          const util = n.arrivalRate / Math.max(1e-9, sim.capacity(n));
          if (!st.firing[key] && util > th) {
            st.firing[key] = true;
            page(sim, 'cpu', n, util * 100);
          } else if (st.firing[key] && util < th - 0.1) {
            st.firing[key] = false;
          }
        }
      }
      if (rule === 'burn' || rule === 'both') {
        // Internal SLI: what the service itself measured. Blind causes never show up in it.
        const good = sum(sim.state.recentGood);
        const bad = Math.max(0, sum(sim.state.recentBad) - sum(sim.state.recentBlind));
        const handled = good + bad;
        const allowed = 1 - sim.level.slo.target;
        const burn = handled >= 5 && allowed > 0 ? bad / handled / allowed : 0;
        const limit = Number(am.config.alertBurnRate ?? 5);
        if (!st.firing.burn && burn >= limit) {
          st.firing.burn = true;
          page(sim, 'burn', am, burn);
        } else if (st.firing.burn && burn < limit / 2) {
          st.firing.burn = false;
        }
      }
    }

    for (const pr of probes(sim)) {
      const every = Math.max(1, Math.round((typeof pr.config.probeIntervalSec === 'number' ? pr.config.probeIntervalSec : 10) / TICK_SEC));
      if (tick < st.probeNextTick) continue;
      const s = sim.state.stats;
      const bad = totalBad(sim);
      const dGood = s.good - st.probeGood;
      const dBad = bad - st.probeBad;
      const handled = dGood + dBad;
      st.probeGood = s.good;
      st.probeBad = bad;
      st.probeNextTick = tick + every;
      if (handled < 1) continue;
      const failing = dBad / handled >= PROBE_FAIL;
      st.probeFails = failing ? st.probeFails + 1 : 0;
      if (st.probeFails >= 2 && !st.firing.probe) {
        st.firing.probe = true;
        page(sim, 'probe', pr, (dBad / handled) * 100);
      } else if (!failing) {
        st.firing.probe = false;
      }
    }
  },
  alerts(sim) {
    if (alertManagers(sim).length === 0 && probes(sim).length === 0) return undefined;
    const st = sim.state.ext.alerting as AlertingState | undefined;
    return [...(st?.pages ?? [])].reverse().map((p) => ({ t: p.t, label: { key: `alert.${p.kind}`, params: { node: p.node, value: p.value } } }));
  },
  inspect(sim, node) {
    const def = sim.comp(node);
    if (def.params?.alerting !== true && def.params?.probe !== true) return undefined;
    const st = alertingOf(sim);
    return [{ key: 'inspect.oncall', params: { pages: st.total, noise: st.noise, load: Math.round(st.fatigue * 100) } }];
  },
};
