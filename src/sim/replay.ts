import { Sim } from './sim';
import type { Command, ContentDB, LevelDef, Phase, Scalar, WaveReport } from './types';

/**
 * A play session as recorded by the game: the seed plus every player action and the sim time at
 * which it was applied. The sim is deterministic, so this replays the session exactly.
 */
export interface PlayLog {
  version: 1;
  id: string;
  level: string;
  seed: number;
  /** Wall-clock start (ISO), informational only. */
  startedAt: string;
  locale: string;
  entries: PlayLogEntry[];
  /** One summary per finished wave attempt (a retried wave appears more than once). */
  waves: WaveSummary[];
  /** Where the session stopped. */
  end: { phase: Phase; wave: number; waveTick: number };
}

/** `keep`: retry with the architecture the wave was lost with, instead of the one it was entered with. */
export type PlayAction = Command | { kind: 'retry-wave'; keep?: boolean };

export interface PlayLogEntry {
  /** Sim position when the action was applied. */
  phase: Phase;
  wave: number;
  waveTick: number;
  action: PlayAction;
  ok: boolean;
  error?: string;
}

export interface ArchNode {
  id: string;
  component: string;
  tier: number;
  x: number;
  y: number;
  config: Record<string, Scalar>;
}

export interface WaveSummary {
  wave: number;
  /** 1 for the first try, 2+ after "retry wave". */
  attempt: number;
  outcome: WaveReport['outcome'];
  lossReason?: WaveReport['lossReason'];
  sli: number;
  p99Ms: number;
  bad: number;
  budgetUsed: number;
  /** Level-wide error budget left after this wave (0..1). */
  budgetLeft: number;
  money: number;
  income: number;
  upkeep: number;
  topBad: Array<{ cause: string; node: string; count: number }>;
  /** Architecture the wave was played with. */
  arch: { nodes: ArchNode[]; links: Array<[string, string]> };
}

export function archOf(sim: Sim): WaveSummary['arch'] {
  return {
    nodes: sim.state.nodes.map((n) => ({ id: n.id, component: n.component, tier: n.tier, x: n.x, y: n.y, config: { ...n.config } })),
    links: sim.state.links.map((l) => [l.from, l.to] as [string, string]),
  };
}

export function summarize(sim: Sim, report: WaveReport, attempt: number): WaveSummary {
  return {
    wave: report.wave,
    attempt,
    outcome: report.outcome,
    lossReason: report.lossReason,
    sli: report.sli,
    p99Ms: report.p99Ms,
    bad: report.bad,
    budgetUsed: report.budgetUsed,
    budgetLeft: sim.budgetLeft(),
    money: sim.state.money,
    income: report.income,
    upkeep: report.upkeep,
    topBad: report.badBy.slice(0, 5).map((b) => ({ cause: b.cause, node: b.node, count: b.count })),
    arch: archOf(sim),
  };
}

/**
 * Replay a recorded session. Returns the sim at the recorded end point and the wave summaries the
 * replay produced (compare them with `log.waves` to check the log is complete).
 */
export function replayLog(level: LevelDef, content: ContentDB, log: PlayLog): { sim: Sim; waves: WaveSummary[] } {
  let sim = new Sim(level, content, log.seed);
  let checkpoint = structuredClone(sim.state);
  let lastTry = checkpoint;
  const waves: WaveSummary[] = [];
  const attempts: Record<number, number> = {};

  // Advance the sim through the current wave up to `waveTick` (or to its end when undefined).
  const advance = (waveTick?: number) => {
    while (sim.state.phase === 'wave' && (waveTick === undefined || sim.state.waveTick < waveTick)) {
      sim.step();
      if (sim.state.phase !== 'wave') {
        const r = sim.state.reports[sim.state.reports.length - 1]!;
        attempts[r.wave] = (attempts[r.wave] ?? 0) + 1;
        waves.push(summarize(sim, r, attempts[r.wave]!));
        if (sim.state.phase === 'prep') checkpoint = structuredClone(sim.state);
      }
    }
  };

  for (const e of log.entries) {
    advance(e.phase === 'wave' && sim.state.wave === e.wave ? e.waveTick : undefined);
    if (e.action.kind === 'retry-wave') {
      const next = new Sim(level, content, log.seed);
      next.state = structuredClone(e.action.keep ? lastTry : checkpoint);
      sim = next;
      continue;
    }
    if (e.action.kind === 'start-wave' && sim.state.phase === 'prep') lastTry = structuredClone(sim.state);
    sim.command(e.action);
  }
  advance(log.end.phase === 'wave' && sim.state.wave === log.end.wave ? log.end.waveTick : undefined);
  return { sim, waves };
}
