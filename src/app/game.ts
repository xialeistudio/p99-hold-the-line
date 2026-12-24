import { Sim, starsFor, summarize, TICK_SEC, type Advice, type Command, type CommandResult, type GapPart, type LevelDef, type NodeState, type Phase, type PlayAction, type PlayLog, type SimState, type WaveReport } from '../sim';
import { content } from '../content';
import { getLocale, t } from '../i18n';
import type { AdvisorReply, AdvisorRequest } from './advisor.worker';
import AdvisorWorker from './advisor.worker?worker';
import type { Renderer, ViewState } from '../render/renderer';
import { recordStars } from '../save/progress';

export type Speed = 1 | 2 | 4;

/** How long the win / loss moment plays before the result dialog opens. */
const FINALE_MS = 1700;

/** One sample of the four golden signals (null = no data yet). */
export interface SignalSample {
  traffic: number | null;
  errors: number | null;
  p99: number | null;
  saturation: number | null;
}

/** Signal samples (0.5 s apart) used for the live cash-flow readout: 5 s. */
const NET_WINDOW_SAMPLES = 10;

/** Owns the running sim, the fixed-timestep loop and player interaction state. UI subscribes to it. */
export class Game {
  sim: Sim | null = null;
  /** Recording of the current session (seed + actions), see src/sim/replay.ts. */
  log: PlayLog | null = null;
  /** Sim state at the start of the current wave's prep phase, for "retry this wave". */
  checkpoint: SimState | null = null;
  /** Sim state right before the current wave was started: what the player had built for it. */
  attempt: SimState | null = null;
  /** Simulated advice for the wave that was just lost (null = none available). */
  advice: { status: 'running' } | { status: 'done'; advice: Advice } | null = null;
  /** Same as `attempt`, for every wave of this play-through. */
  private attempts: SimState[] = [];
  /** After a win with fewer than 3 stars: what a 3-star architecture had before the most expensive wave. */
  threeStarGap: GapPart[] | null = null;
  /** Win / loss moment. The result dialog waits until `until`. */
  finale: { kind: 'won' | 'lost'; until: number } | null = null;
  /** Wave income at recent signal samples, for the live cash-flow readout. */
  incomeMarks: Array<{ tick: number; income: number }> = [];
  readonly view: ViewState = { selectedNode: null, selectedLink: null, placing: null };
  speed: Speed = 1;
  paused = false;
  /** Golden-signal samples over the current wave, one per 0.5 s of sim time. */
  signals: SignalSample[] = [];
  /** Report waiting to be shown (after a wave ends). */
  report: WaveReport | null = null;
  showBrief = false;
  showHelp = false;
  toast: { text: string; until: number } | null = null;

  private acc = 0;
  private lastPhase: Phase = 'prep';
  private listeners = new Set<() => void>();
  private lastNotify = 0;
  private worker: Worker | null = null;
  renderer: Renderer | null = null;

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify(): void {
    this.lastNotify = performance.now();
    for (const fn of this.listeners) fn();
  }

  load(level: LevelDef): void {
    // Seed choice is outside the sim, so wall-clock randomness is fine here.
    const seed = (Math.random() * 2 ** 32) >>> 0;
    this.sim = new Sim(level, content, seed);
    this.checkpoint = structuredClone(this.sim.state);
    this.attempt = null;
    this.attempts = [];
    this.clearResult();
    const started = new Date();
    this.log = {
      version: 1,
      id: `${started.toISOString().replace(/[:.]/g, '-')}_${level.id}`,
      level: level.id,
      seed,
      startedAt: started.toISOString(),
      locale: getLocale(),
      entries: [],
      waves: [],
      end: { phase: 'prep', wave: 0, waveTick: 0 },
    };
    this.view.selectedNode = null;
    this.view.selectedLink = null;
    this.view.placing = null;
    this.signals = [];
    this.incomeMarks = [];
    this.report = null;
    this.showBrief = true;
    this.paused = false;
    this.acc = 0;
    this.lastPhase = 'prep';
    this.renderer?.setSim(this.sim);
    this.notify();
  }

  /** Live net cash flow per second (income over the last few seconds minus current upkeep), or null. */
  netRate(): number | null {
    const sim = this.sim;
    const a = this.incomeMarks[0];
    const b = this.incomeMarks[this.incomeMarks.length - 1];
    if (!sim || sim.state.phase !== 'wave' || !a || !b || b.tick <= a.tick) return null;
    return (b.income - a.income) / ((b.tick - a.tick) * TICK_SEC) - sim.upkeepPerSec();
  }

  /**
   * Go back to the prep phase of the wave that was just lost (money, error budget used so far, RNG
   * state): the same wave replays with the same noise, so a different result comes from a
   * different architecture. `keep` restores the architecture the player had built for the wave
   * (this phase's purchases can still be refunded); otherwise the one the wave was entered with.
   */
  retryWave(keep: boolean): void {
    const sim = this.sim;
    const from = keep ? this.attempt : this.checkpoint;
    if (!sim || !from) return;
    this.record(this.position(), { kind: 'retry-wave', keep });
    this.clearResult();
    const next = new Sim(sim.level, sim.content, sim.state.seed);
    next.state = structuredClone(from);
    this.sim = next;
    this.view.selectedNode = null;
    this.view.selectedLink = null;
    this.view.placing = null;
    this.signals = [];
    this.incomeMarks = [];
    this.report = null;
    this.showBrief = false;
    this.paused = false;
    this.acc = 0;
    this.lastPhase = 'prep';
    this.renderer?.setSim(next);
    this.flushLog();
    this.notify();
  }

  private position(): { phase: Phase; wave: number; waveTick: number } {
    const s = this.sim!.state;
    return { phase: s.phase, wave: s.wave, waveTick: s.waveTick };
  }

  private record(at: { phase: Phase; wave: number; waveTick: number }, action: PlayAction, error?: string): void {
    this.log?.entries.push({ ...at, action, ok: error === undefined, ...(error ? { error } : {}) });
  }

  /**
   * Persist the session log: the last one in localStorage, and in dev also to playlogs/<id>.json
   * via the dev server (see vite.config.ts) so it can be replayed with `pnpm replay`.
   */
  flushLog(): void {
    const log = this.log;
    if (!log || !this.sim) return;
    log.end = this.position();
    const body = JSON.stringify(log);
    try {
      localStorage.setItem('p99.playlog.last', body);
    } catch {
      // storage unavailable: the dev upload below still works
    }
    if (import.meta.env.DEV) {
      void fetch('/__playlog', { method: 'POST', headers: { 'content-type': 'application/json' }, body }).catch(() => undefined);
    }
  }

  /** Error budget left at the retry checkpoint (0..1), or null when there is none. */
  checkpointBudgetLeft(): number | null {
    const c = this.checkpoint;
    if (!c) return null;
    return c.budget > 0 ? Math.max(0, 1 - c.budgetUsed / c.budget) : 1;
  }

  private clearResult(): void {
    this.worker?.terminate();
    this.worker = null;
    this.advice = null;
    this.threeStarGap = null;
    this.finale = null;
    this.showHelp = false;
  }

  /** Run the advisor off the main thread; `done` gets null if it failed. */
  private ask(request: Omit<AdvisorRequest, 'levelId'>, done: (reply: AdvisorReply | null) => void): void {
    const worker = new AdvisorWorker();
    this.worker = worker;
    const finish = (reply: AdvisorReply | null) => {
      if (this.worker !== worker) return;
      worker.terminate();
      this.worker = null;
      done(reply);
      this.notify();
    };
    worker.onmessage = (e: MessageEvent<AdvisorReply>) => finish(e.data);
    worker.onerror = () => finish(null);
    worker.postMessage({ levelId: this.sim!.level.id, ...request } satisfies AdvisorRequest);
  }

  /** Look for changes that would have held the lost wave. */
  private startAdvice(report: WaveReport): void {
    if (!this.sim || !this.attempt) return;
    this.advice = { status: 'running' };
    // Requests with nowhere to go need a connection, which the search does not try.
    const mode = report.badBy[0]?.cause === 'no-route' ? 'compare' : 'search';
    this.ask({ attempt: this.attempt, mode }, (r) => {
      this.advice = r && 'advice' in r ? { status: 'done', advice: r.advice } : null;
    });
  }

  /** The wave that cost the most error budget. */
  worstWave(): WaveReport | undefined {
    return [...(this.sim?.state.reports ?? [])].sort((a, b) => b.budgetUsed - a.budgetUsed)[0];
  }

  /** After a win without full marks: compare the most expensive wave with a 3-star architecture. */
  private startComparison(): void {
    const sim = this.sim;
    const worst = this.worstWave();
    const attempt = worst && this.attempts[worst.wave];
    if (!sim || !attempt || starsFor(sim.budgetLeft(), sim.level) === 3) return;
    this.ask({ attempt, mode: 'three-stars' }, (r) => {
      this.threeStarGap = r && 'gap' in r ? r.gap : null;
    });
  }

  /** Skip the rest of the win / loss moment. */
  skipFinale(): void {
    if (this.finale) this.finale.until = 0;
  }

  unload(): void {
    this.clearResult();
    this.flushLog();
    this.sim = null;
    this.notify();
  }

  command(cmd: Command): CommandResult {
    if (!this.sim) return { ok: false, error: 'not-found' };
    const at = this.position();
    const before = cmd.kind === 'start-wave' && at.phase === 'prep' ? structuredClone(this.sim.state) : null;
    const r = this.sim.command(cmd);
    if (before && r.ok) this.attempts[before.wave] = this.attempt = before;
    this.record(at, cmd, r.ok ? undefined : r.error);
    if (!r.ok) this.flash(t(`error.${r.error}`));
    if (cmd.kind === 'start-wave' && r.ok) {
      this.signals = [];
      this.incomeMarks = [];
      this.view.placing = null;
      this.lastPhase = 'wave';
    }
    this.notify();
    return r;
  }

  flash(text: string): void {
    this.toast = { text, until: performance.now() + 2200 };
    this.notify();
  }

  setSpeed(s: Speed): void {
    this.speed = s;
    this.notify();
  }

  togglePause(): void {
    this.paused = !this.paused;
    this.notify();
  }

  private get blocked(): boolean {
    return this.paused || this.report !== null || this.showBrief || this.showHelp;
  }

  /** Called every animation frame. Steps the sim at a fixed rate and returns interpolation alpha. */
  frame(dtMs: number): number {
    const sim = this.sim;
    if (!sim) return 0;
    if (sim.state.phase === 'wave' && !this.blocked) {
      this.acc += (Math.min(dtMs, 250) / 1000) * this.speed;
      while (this.acc >= TICK_SEC) {
        this.acc -= TICK_SEC;
        sim.step();
        if (sim.state.waveTick % 5 === 0) {
          this.signals.push({
            traffic: sim.liveTraffic(),
            errors: sim.liveErrorRate(),
            p99: sim.liveP99(),
            saturation: sim.liveSaturation()?.value ?? null,
          });
          this.incomeMarks.push({ tick: sim.state.waveTick, income: sim.state.stats.income });
          if (this.incomeMarks.length > NET_WINDOW_SAMPLES + 1) this.incomeMarks.shift();
        }
        if (sim.state.phase !== 'wave') break;
      }
    }
    if (sim.state.phase !== this.lastPhase) {
      if (this.lastPhase === 'wave') {
        this.report = sim.state.reports[sim.state.reports.length - 1] ?? null;
        if (this.report && this.log) {
          const attempt = this.log.waves.filter((w) => w.wave === this.report!.wave).length + 1;
          this.log.waves.push(summarize(sim, this.report, attempt));
          this.flushLog();
        }
        const phase = sim.state.phase;
        if (phase === 'won' || phase === 'lost') {
          // The result dialog comes first; the full postmortem opens from there.
          if (phase === 'won') this.startComparison();
          else if (this.report) this.startAdvice(this.report);
          this.report = null;
          this.finale = { kind: phase, until: performance.now() + FINALE_MS };
          this.view.selectedNode = null;
          this.view.selectedLink = null;
        }
      }
      if (sim.state.phase === 'won') recordStars(sim.level.id, sim.state.stars);
      if (sim.state.phase === 'prep') this.checkpoint = structuredClone(sim.state);
      this.lastPhase = sim.state.phase;
      this.acc = 0;
      this.notify();
    }
    if (this.finale && this.finale.until > 0 && performance.now() > this.finale.until) this.skipFinale();
    if (this.finale && this.finale.until === 0) {
      this.finale = null;
      this.notify();
    }
    if (this.toast && performance.now() > this.toast.until) {
      this.toast = null;
      this.notify();
    }
    if (sim.state.phase === 'wave' && performance.now() - this.lastNotify > 100) this.notify();
    return sim.state.phase === 'wave' ? this.acc / TICK_SEC : 0;
  }

  // ------------------------------------------------------------ renderer events

  cellClick(x: number, y: number): void {
    if (!this.view.placing) return;
    const r = this.command({ kind: 'build', component: this.view.placing, x, y });
    if (r.ok && r.id) this.view.selectedNode = r.id;
    this.notify();
  }

  nodeClick(id: string): void {
    this.view.placing = null;
    this.view.selectedLink = null;
    this.view.selectedNode = this.view.selectedNode === id ? null : id;
    this.notify();
  }

  linkClick(id: string): void {
    this.view.placing = null;
    this.view.selectedNode = null;
    this.view.selectedLink = id;
    this.notify();
  }

  connect(from: string, to: string): void {
    this.command({ kind: 'connect', from, to });
  }

  emptyClick(): void {
    this.view.selectedNode = null;
    this.view.selectedLink = null;
    this.notify();
  }

  /** Node name for postmortems: a node whose telemetry is off (fog of war) is not named. */
  reportNodeLabel(id: string): string {
    const n = this.sim?.node(id);
    return n && this.sim && !this.sim.observed(n) ? t('ui.unmonitored') : this.nodeLabel(id);
  }

  /** Player-facing name of a node, e.g. "App server #2 (Home)". Region ids get their region's name. */
  nodeLabel(id: string): string {
    const sim = this.sim;
    const n = sim?.node(id);
    const region = sim?.level.regions?.find((r) => r.id === (n ? sim.regionOf(n) : id));
    if (!sim || !n) return region ? t(region.nameKey) : id;
    const label = this.nodeName(sim, n);
    return region ? t('advice.inRegion', { comp: label, region: t(region.nameKey) }) : label;
  }

  private nodeName(sim: Sim, n: NodeState): string {
    const def = sim.comp(n);
    const name = t(def.nameKey);
    if (def.source) return name;
    const same = sim.state.nodes.filter((x) => x.component === n.component);
    return same.length > 1 ? `${name} #${same.indexOf(n) + 1}` : name;
  }
}
