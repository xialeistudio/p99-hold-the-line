import type { Mechanic } from '../mechanic';
import { TICK_SEC } from '../sim';
import type { Sim } from '../sim';

/** One injected incident (runtime state in sim.state.ext.faults). */
export interface Fault {
  id: number;
  kind: string;
  node: string;
  endTick: number;
  /** Fraction of requests through the node that fail. */
  severity: number;
  /** Seconds the on-call engineer needs to fix it once paged, before fatigue slows them down. */
  fixSec: number;
  /** Detectors that can notice it: 'burn' (SLO burn rate on internal SLI), 'probe' (black-box). */
  seen: string[];
  /** Self-resolving blip: pages about it are noise. */
  transient: boolean;
  detectedTick: number;
  fixTick: number;
  mitigated: boolean;
}

interface FaultsState {
  list: Fault[];
}

const KINDS = ['bad-deploy', 'edge-fault', 'blip'];
/** Default detectors per kind: an edge failure never reaches internal telemetry. */
const SEEN: Record<string, string[]> = { 'bad-deploy': ['burn', 'probe'], 'edge-fault': ['probe'], blip: [] };

/** Faults of the running wave. */
export function faultsOf(sim: Sim): Fault[] {
  let st = sim.state.ext.faults as FaultsState | undefined;
  if (!st) {
    st = { list: [] };
    sim.state.ext.faults = st;
  }
  return st.list;
}

/** A fault that is still hurting requests. */
export function isActive(sim: Sim, f: Fault): boolean {
  return !f.mitigated && sim.state.tick < f.endTick;
}

function active(sim: Sim, kind: string, node: string): Fault[] {
  return faultsOf(sim).filter((f) => f.kind === kind && f.node === node && isActive(sim, f));
}

/**
 * Wave events that break things the player cannot prevent, only notice and fix:
 * - 'bad-deploy' (target node): a fraction of requests served there fail fast; utilization stays low.
 * - 'edge-fault' (target node): a fraction of requests are rejected at the edge (expired
 *   certificate, DNS, BGP) and never reach the internal system: a blind cause.
 * - 'blip': a short self-resolving error spike (noise for alerting).
 * Event params: severity (0..1), fixSec. Params `hidden: true` keeps the event out of the forecast.
 * Mitigation happens in the alerting mechanic (a page starts the on-call response).
 */
export const faults: Mechanic = {
  id: 'faults',
  eventKinds: KINDS,
  causes: KINDS,
  blindCauses: ['edge-fault'],
  timelineKinds: ['fault-start', 'fault-mitigated'],
  onWaveStart(sim) {
    sim.state.ext.faults = { list: [] } satisfies FaultsState;
  },
  onEvent(sim, ev) {
    if (!KINDS.includes(ev.kind)) return false;
    const target = ev.target === 'busiest' ? sim.busiestWorker() : ev.target ? sim.node(ev.target) : undefined;
    if (!target) return true;
    const p = ev.params ?? {};
    const transient = ev.kind === 'blip';
    faultsOf(sim).push({
      id: faultsOf(sim).length + 1,
      kind: ev.kind,
      node: target.id,
      endTick: sim.state.tick + Math.round((ev.duration ?? 10) / TICK_SEC),
      severity: typeof p.severity === 'number' ? p.severity : 0.3,
      fixSec: typeof p.fixSec === 'number' ? p.fixSec : 5,
      seen: SEEN[ev.kind] ?? [],
      transient,
      detectedTick: -1,
      fixTick: -1,
      mitigated: false,
    });
    if (!transient) sim.timeline('fault-start', target.id, ev.kind);
    return true;
  },
  preTick(sim) {
    for (const f of faultsOf(sim)) {
      if (!f.mitigated && f.fixTick >= 0 && sim.state.tick >= f.fixTick) {
        f.mitigated = true;
        sim.timeline('fault-mitigated', f.node, f.kind, Math.round((f.fixTick - f.detectedTick) * TICK_SEC));
      }
    }
  },
  onArrive(sim, node, b) {
    const hits = active(sim, 'edge-fault', node.id);
    if (hits.length === 0) return undefined;
    let keep = 1;
    for (const f of hits) keep *= 1 - f.severity;
    sim.bad(node.id, b.count * (1 - keep), 'edge-fault', b);
    return keep > 1e-9 ? { ...b, count: b.count * keep } : null;
  },
  onServed(sim, node, b, stageId) {
    if (stageId === undefined || !sim.comp(node).provides.includes(stageId)) return undefined;
    const hits = [...active(sim, 'bad-deploy', node.id), ...active(sim, 'blip', node.id)];
    if (hits.length === 0) return undefined;
    let keep = 1;
    for (const f of hits) {
      sim.bad(node.id, b.count * keep * f.severity, f.kind, b);
      keep *= 1 - f.severity;
    }
    return keep > 1e-9 ? [{ ...b, count: b.count * keep }] : [];
  },
};
