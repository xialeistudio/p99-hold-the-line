import type { Mechanic } from '../mechanic';
import type { Sim } from '../sim';
import { TICK_SEC } from '../sim';
import type { Batch, Label, NodeState, Scalar } from '../types';
import { roleOf } from './queue';

/**
 * Stream processing (chapter 7): events -> event log -> stream job (tumbling windows, in-memory
 * state) -> result store.
 *
 * Components (ComponentDef.params):
 * - `eventLog`: stamps events with the time they happened (meta.evt, in 0.5 s buckets) and holds
 *   back the late ones. Level params: `lateMeanSec` (exponential delay), `lateMaxSec` (uniform
 *   delay), `lateTail` / `lateTailSec` (share of events that is late by a fixed time).
 * - `streamJob`: adds events to windows. Settings come from the node's config, else from the
 *   component's params: windowSec, timeSemantics (processing | event), watermarkDelaySec,
 *   allowedLatenessSec, checkpointSec (0 = off), sinkMode (append | idempotent | transactional).
 * - `resultStore`: receives one write per key and window (`streamKeys`, a level param).
 *
 * Every user event is settled once: when its window has been written completely it counts as a
 * request whose latency is the freshness of the result (now - end of the window). Events that end
 * up in no window or in the wrong one are bad. Background events (CDC) only create load. All times
 * are seconds since the wave started; state is reset every wave.
 */

interface Win {
  /** User events; background events are not counted (their windows still get written). */
  n: number;
  type: string;
}
interface Emit {
  win: number;
  gen: number;
  left: number;
  per: number;
  n: number;
  type: string;
  /** Covered by a completed checkpoint: survives a crash. */
  safe: boolean;
}
interface Snapshot {
  maxEvt: number;
  wm: number;
  wins: Record<string, Win>;
}
interface JobState extends Snapshot {
  emit: Emit[];
  gen: number;
  snap: Snapshot;
  /** Second of the last checkpoint. */
  snapAt: number;
  /** Events processed since the last checkpoint, in processing order. */
  since: Array<{ p: number; evt: number; type: string; n: number; bg: boolean }>;
}
interface Rec {
  gen: number;
  want: number;
  got: number;
  n: number;
  type: string;
  job: string;
  firedAt: number;
  writtenAt: number;
  /** Visible to readers. */
  done: boolean;
  /** Share of this window that is written a second time (append only). */
  twice: number;
  safe: boolean;
}
interface StoreState {
  recs: Record<string, Rec>;
  /** End of the newest window readers can see. */
  lastEnd: number;
}

const EVT_BUCKET = 0.5;
/** Results of one window are written over at most this long. */
const WRITE_SPREAD_SEC = 2;
/** A checkpoint takes the equivalent of this much processing time... */
const CHECKPOINT_COST_SEC = 1;
/** ...so an interval of 1 s leaves almost nothing for events (a fifth of the capacity). */
const MIN_CHECKPOINT_SEC = 1.25;
/** Extra cost of keeping one upsert key per window and account. */
const IDEMPOTENT_FACTOR = 1.5;
/** Extra upkeep per second of allowed lateness (window state is kept longer). */
const LATENESS_UPKEEP = 0.02;
/** Settle whatever is left just before the core's drain limit. */
const FORCE_SETTLE_SEC = 29;
const EPS = 1e-6;

const params = (sim: Sim, node: NodeState | undefined): Record<string, Scalar> => (node && sim.comp(node).params) || {};
const setting = (sim: Sim, node: NodeState, key: string): Scalar | undefined => node.config[key] ?? params(sim, node)[key];
const seconds = (sim: Sim, node: NodeState, key: string): number => Number(setting(sim, node, key) ?? 0);
const clock = (sim: Sim): number => Math.round(sim.state.waveTick) * TICK_SEC;

const emptySnap = (): Snapshot => ({ maxEvt: -1e6, wm: -1e6, wins: {} });
const copySnap = (s: Snapshot): Snapshot => ({
  maxEvt: s.maxEvt,
  wm: s.wm,
  wins: Object.fromEntries(Object.entries(s.wins).map(([k, w]) => [k, { ...w }])),
});

function job(node: NodeState): JobState {
  return (node.ext.stream ??= { ...emptySnap(), emit: [], gen: 0, snap: emptySnap(), snapAt: 0, since: [] } satisfies JobState) as JobState;
}
function store(node: NodeState): StoreState {
  return (node.ext.stream ??= { recs: {}, lastEnd: 0 } satisfies StoreState) as StoreState;
}

/** End of the newest visible window (seconds since the wave started). Read-only: also used for labels. */
export function publishedUntil(node: NodeState): number {
  return (node.ext.stream as StoreState | undefined)?.lastEnd ?? 0;
}

/** How events are delayed on their way to the log: [delay in seconds, share]. */
export function lateness(p: Record<string, Scalar> | undefined): Array<[number, number]> {
  const tail = Number(p?.lateTail ?? 0);
  const mean = Number(p?.lateMeanSec ?? 0);
  const max = Number(p?.lateMaxSec ?? 0);
  const out: Array<[number, number]> = [];
  if (mean > 0) {
    // Exponential distribution in fixed steps, so that batches stay few and mergeable.
    const edges = [0, 0.5, 1, 1.5, 2, 3, 4, 6, Infinity].map((x) => x * mean);
    for (let i = 0; i + 1 < edges.length; i++) {
      const lo = edges[i]!;
      const hi = edges[i + 1]!;
      const mass = Math.exp(-lo / mean) - (hi === Infinity ? 0 : Math.exp(-hi / mean));
      out.push([hi === Infinity ? lo + mean : (lo + hi) / 2, mass * (1 - tail)]);
    }
  } else if (max > 0) out.push([max * 0.25, 0.5 * (1 - tail)], [max * 0.75, 0.5 * (1 - tail)]);
  else out.push([0, 1 - tail]);
  if (tail > 0) out.push([Number(p?.lateTailSec ?? 15), tail]);
  return out;
}

const sinkOf = (sim: Sim, node: NodeState): NodeState | undefined =>
  sim
    .outLinks(node.id)
    .map((l) => sim.node(l.to))
    .find((t) => params(sim, t).resultStore);

const isDedup = (sim: Sim, id: string): boolean => {
  const n = sim.node(id);
  return !!n && roleOf(sim, n) === 'dedup';
};

const write = (count: number, meta: Record<string, Scalar>): Batch => ({
  type: 'agg-write',
  count,
  stage: 0,
  latencyMs: 0,
  jitterMs: 0,
  hot: null,
  hotMs: 0,
  meta: { background: true, ...meta },
});

/** A result became visible: its events count as answered, `freshness` seconds after the window ended. */
function publish(sim: Sim, at: NodeState, win: number, r: Rec): void {
  const s = store(at);
  const src = sim.node(r.job);
  const size = src ? seconds(sim, src, 'windowSec') : 0;
  const end = (win + 1) * size;
  const now = clock(sim);
  s.lastEnd = Math.max(s.lastEnd, end);
  r.done = true;
  const n = r.n * (1 - r.twice);
  if (r.twice > 0) sim.bad(at.id, r.n * r.twice, 'double-count');
  if (n <= EPS) return;
  const wait = src && setting(sim, src, 'timeSemantics') === 'event' ? seconds(sim, src, 'watermarkDelaySec') : 0;
  // Which part of the delay is the largest: chosen waiting, catching up, commit wait, or slow writes.
  const parts: Array<[string, number, string]> = [
    ['watermark-wait', wait, r.job],
    ['replay-lag', r.firedAt - end - wait, r.job],
    ['checkpoint-wait', now - r.writtenAt, r.job],
    ['slow', r.writtenAt - r.firedAt, at.id],
  ];
  const [cause, , hot] = parts.reduce((a, b) => (b[1] > a[1] ? b : a));
  const ms = (now - end) * 1000;
  if (ms > sim.content.traffic[r.type]!.timeoutMs) {
    // Later than anybody would wait: still name the reason, not a generic timeout.
    sim.bad(hot, n, cause);
    return;
  }
  sim.complete(at, { type: r.type, count: n, stage: 1, latencyMs: Math.max(0, ms), jitterMs: 0, hot, hotMs: Math.max(0, ms), slowCause: cause });
}

function processEvent(sim: Sim, node: NodeState, b: Batch): void {
  const s = job(node);
  const bg = b.meta?.background === true;
  const now = clock(sim);
  const evt = Number(b.meta?.evt ?? now);
  if (seconds(sim, node, 'checkpointSec') > 0) {
    const p = Math.floor(now / EVT_BUCKET);
    let same: JobState['since'][number] | undefined;
    for (let i = s.since.length - 1; i >= 0 && s.since[i]!.p === p && !same; i--) {
      const x = s.since[i]!;
      if (x.evt === evt && x.type === b.type && x.bg === bg) same = x;
    }
    if (same) same.n += b.count;
    else s.since.push({ p, evt, type: b.type, n: b.count, bg });
  }
  const size = seconds(sim, node, 'windowSec');
  const byEvent = setting(sim, node, 'timeSemantics') === 'event';
  const own = Math.floor(evt / size + EPS);
  const win = byEvent ? own : Math.floor(now / size + EPS);
  if (!byEvent && !bg && win !== own) {
    // The number is published on time, in the wrong period.
    sim.bad(node.id, b.count, 'wrong-window');
    return;
  }
  s.maxEvt = Math.max(s.maxEvt, byEvent ? evt : now);
  const end = (win + 1) * size;
  if (end <= s.wm + EPS) {
    if (bg) return;
    const sink = sinkOf(sim, node);
    if (sink && end + seconds(sim, node, 'allowedLatenessSec') > s.wm) {
      // The window is still in memory: publish a corrected result.
      sim.route(node, write(b.count, { upd: 1 }));
      sim.earn(b.count * sim.content.traffic[b.type]!.price);
      sim.bad(node.id, b.count, 'late-update');
      logLate(sim, node, b.count);
    } else sim.bad(node.id, b.count, 'late-dropped');
    return;
  }
  const w = (s.wins[win] ??= { n: 0, type: b.type });
  if (!bg) {
    w.n += b.count;
    w.type = b.type;
  }
}

function logLate(sim: Sim, node: NodeState, n: number): void {
  const e = (sim.state.ext.stream ??= { corrected: 0, logged: false }) as { corrected: number; logged: boolean };
  e.corrected += n;
  if (e.logged || e.corrected < 1) return;
  e.logged = true;
  sim.timeline('window-late', node.id);
}

/** Publish every window the watermark has passed. */
function fire(sim: Sim, node: NodeState): void {
  const s = job(node);
  const now = clock(sim);
  const byEvent = setting(sim, node, 'timeSemantics') === 'event';
  if (!byEvent) s.maxEvt = now;
  else if (now > sim.waveDef()!.duration && node.queued <= sim.capacity(node) * TICK_SEC) {
    // The source ended and the job has caught up: only stragglers are left, so event time follows the clock.
    s.maxEvt = Math.max(s.maxEvt, now - 0.6);
  }
  s.wm = Math.max(s.wm, s.maxEvt - (byEvent ? seconds(sim, node, 'watermarkDelaySec') : 0));
  const size = seconds(sim, node, 'windowSec');
  const mode = setting(sim, node, 'sinkMode');
  const sink = sinkOf(sim, node);
  for (const k of Object.keys(s.wins).map(Number).sort((a, b) => a - b)) {
    if ((k + 1) * size > s.wm + EPS) break;
    const w = s.wins[k]!;
    delete s.wins[k];
    if (!sink) {
      sim.bad(node.id, w.n, 'no-route');
      continue;
    }
    const want = Number(sim.level.params?.streamKeys ?? 600) * (mode === 'idempotent' ? IDEMPOTENT_FACTOR : 1);
    const gen = ++s.gen;
    const recs = store(sink).recs;
    const old = recs[k];
    // Written before the crash and written again by the replay: only an append adds it up twice.
    const twice = old && mode === 'append' ? (old.done ? 1 : Math.min(1, old.got / old.want)) : 0;
    // Overwriting a visible result changes nothing for its events: they are settled already.
    const n = old?.done && mode !== 'append' ? 0 : w.n;
    recs[k] = { gen, want, got: 0, n, type: w.type, job: node.id, firedAt: now, writtenAt: 0, done: false, twice, safe: false };
    s.emit.push({ win: k, gen, left: want, per: want / Math.round(Math.min(size, WRITE_SPREAD_SEC) / TICK_SEC), n, type: w.type, safe: false });
  }
  for (const e of s.emit) {
    const x = Math.min(e.left, e.per);
    e.left -= x;
    if (sink) sim.route(node, write(x, { win: e.win, gen: e.gen }));
  }
  s.emit = s.emit.filter((e) => e.left > EPS);
}

function checkpoint(sim: Sim, node: NodeState): void {
  const every = seconds(sim, node, 'checkpointSec');
  const s = job(node);
  if (every <= 0 || clock(sim) - s.snapAt < every - EPS) return;
  s.snapAt = clock(sim);
  s.snap = copySnap(s);
  s.since = [];
  for (const e of s.emit) e.safe = true;
  const sink = sinkOf(sim, node);
  if (!sink) return;
  for (const [k, r] of Object.entries(store(sink).recs)) {
    r.safe = true;
    if (!r.done && r.got >= r.want - EPS) publish(sim, sink, Number(k), r);
  }
}

function crash(sim: Sim, node: NodeState, sec: number): void {
  const s = job(node);
  node.down = true;
  node.downSinceTick = sim.state.tick;
  node.downUntilTick = sim.state.tick + Math.round(sec / TICK_SEC);
  sim.timeline('node-down', node.id);
  const sink = sinkOf(sim, node);
  const recs = sink ? store(sink).recs : {};
  if (seconds(sim, node, 'checkpointSec') <= 0) {
    // No snapshot: half-built windows and results on their way out are gone.
    let lost = 0;
    for (const w of Object.values(s.wins)) lost += w.n;
    for (const e of s.emit) {
      lost += e.n;
      delete recs[e.win];
    }
    s.wins = {};
    s.emit = [];
    sim.bad(node.id, lost, 'state-lost');
    return;
  }
  s.emit = s.emit.filter((e) => e.safe);
  // An open transaction is aborted; the replay produces its results again.
  if (setting(sim, node, 'sinkMode') === 'transactional') for (const [k, r] of Object.entries(recs)) if (!r.done && !r.safe) delete recs[k];
  Object.assign(s, copySnap(s.snap));
  const all = s.since.reduce((a, x) => a + x.n, 0);
  if (sim.inLinks(node.id).some((l) => isDedup(sim, l.from))) {
    // The deduplicator was not rolled back with the job: it has "seen" the replayed events and drops
    // them. Only windows that were complete before the crash and are not reopened by it stay right.
    const size = seconds(sim, node, 'windowSec');
    for (const [k, r] of Object.entries(recs)) if (!r.done && !r.safe && r.got < r.want - EPS) delete recs[k];
    const lost = s.since.reduce((a, x) => {
      const k = Math.floor(x.evt / size + EPS);
      return a + (x.bg || (recs[k] && !s.wins[k]) ? 0 : x.n);
    }, 0);
    sim.bad(node.id, lost, 'state-lost');
  } else {
    sim.timeline('checkpoint-restore', node.id, undefined, Math.round(all));
    node.queue.unshift(
      ...s.since.map((x) => ({
        type: x.type, count: x.n, stage: 0, latencyMs: 0, jitterMs: 0, hot: null, hotMs: 0, waitMs: 0,
        meta: { evt: x.evt, ...(x.bg ? { background: true } : {}) },
      })),
    );
    node.queued += all;
  }
  s.since = [];
}

/** User events whose window is not visible yet: the wave must not end before they are settled. */
function unsettled(sim: Sim): boolean {
  for (const n of sim.state.nodes) {
    const p = params(sim, n);
    if (!n.ext.stream) continue;
    if (p.streamJob && Object.values(job(n).wins).some((w) => w.n > EPS)) return true;
    if (p.resultStore && Object.values(store(n).recs).some((r) => !r.done && r.n > EPS)) return true;
  }
  return false;
}

/** The core stops draining soon: settle what is still open instead of letting events vanish. */
function settleAll(sim: Sim): void {
  for (const n of sim.state.nodes) {
    if (!n.ext.stream) continue;
    if (params(sim, n).streamJob) {
      const s = job(n);
      for (const w of Object.values(s.wins)) sim.bad(n.id, w.n, 'replay-lag');
      s.wins = {};
      s.emit = [];
    } else {
      for (const [k, r] of Object.entries(store(n).recs)) if (!r.done && r.n > EPS) publish(sim, n, Number(k), { ...r, writtenAt: r.writtenAt || clock(sim) }), (r.done = true);
    }
  }
  const s = sim.state;
  const mine = (b: Batch) => b.meta?.background === true && (b.type === 'agg-write' || b.type === 'cdc-event');
  s.transit = s.transit.filter((b) => !mine(b));
  s.scheduled = s.scheduled.filter((x) => !mine(x.batch));
  for (const n of s.nodes) {
    n.queue = n.queue.filter((b) => !mine(b));
    n.queued = n.queue.reduce((a, b) => a + b.count, 0);
  }
}

export const stream: Mechanic = {
  id: 'stream',
  causes: ['wrong-window', 'late-dropped', 'late-update', 'watermark-wait', 'state-lost', 'double-count', 'checkpoint-wait', 'replay-lag', 'stale-board'],
  // A settlement that is wrong is worse than one that is late; a corrected result is only a nuisance.
  causeWeights: { 'late-update': 0.2, 'state-lost': 3, 'double-count': 3, 'stale-board': 3 },
  slowCauses: ['watermark-wait', 'checkpoint-wait', 'replay-lag', 'late-update'],
  timelineKinds: ['window-late', 'checkpoint-restore'],
  eventKinds: ['offline-burst', 'job-crash'],

  onWaveStart(sim) {
    delete sim.state.ext.stream;
    delete sim.state.ext.offline;
    for (const n of sim.state.nodes) delete n.ext.stream;
  },

  onEvent(sim, ev) {
    if (ev.kind === 'offline-burst') {
      const from = clock(sim);
      sim.state.ext.offline = { until: from + (ev.duration ?? 0), ratio: Number(ev.params?.pct ?? 10) / 100 };
      return true;
    }
    if (ev.kind !== 'job-crash') return false;
    // Every job is hit, so a spare one that reads nothing is no lightning rod.
    for (const n of sim.state.nodes) if (params(sim, n).streamJob && !n.down) crash(sim, n, ev.duration ?? 0);
    return true;
  },

  capacity(sim, node) {
    const p = params(sim, node);
    if (!p.streamJob) return undefined;
    const every = seconds(sim, node, 'checkpointSec');
    return every > 0 ? sim.comp(node).tiers[node.tier]!.capacity * (1 - CHECKPOINT_COST_SEC / Math.max(every, MIN_CHECKPOINT_SEC)) : undefined;
  },
  upkeep(sim, node) {
    if (!params(sim, node).streamJob) return undefined;
    const late = seconds(sim, node, 'allowedLatenessSec');
    return late > 0 ? sim.comp(node).tiers[node.tier]!.upkeep * (1 + LATENESS_UPKEEP * late) : undefined;
  },

  onArrive(sim, node, b) {
    const p = params(sim, node);
    // A drain marker: keeps the wave open while results are still on their way.
    if (b.meta?.mark) return null;
    if (p.eventLog) {
      if (b.meta?.evt !== undefined) return undefined;
      const now = clock(sim);
      const tagged: Batch = { ...b, meta: { ...b.meta, evt: Math.floor(now / EVT_BUCKET + EPS) * EVT_BUCKET } };
      if (b.meta?.background === true) return tagged;
      const off = sim.state.ext.offline as { until: number; ratio: number } | undefined;
      const held = off && now < off.until - EPS ? off.ratio : 0;
      if (held > 0) sim.schedule(node.id, { ...tagged, count: b.count * held }, off!.until - now);
      const rest = b.count * (1 - held);
      let onTime = 0;
      for (const [delay, share] of lateness(sim.level.params)) {
        if (delay <= 0) onTime += share;
        else sim.schedule(node.id, { ...tagged, count: rest * share }, delay);
      }
      return onTime > 0 ? { ...tagged, count: rest * onTime } : null;
    }
    if (p.streamJob && (node.down || node.queued + b.count <= sim.queueLimit(node))) {
      // The backlog lives in the log: events wait there however long it takes and never time out.
      node.queue.push({ ...b, waitMs: 0 });
      node.queued += b.count;
      return null;
    }
    return undefined;
  },

  onServed(sim, node, b, stageId) {
    const p = params(sim, node);
    if (p.eventLog) return b.meta?.background === true && sim.outLinks(node.id).length === 0 ? [] : undefined;
    if (p.streamJob) {
      processEvent(sim, node, b);
      return [];
    }
    if (p.resultStore && stageId === 'data' && sim.content.traffic[b.type]?.params?.board) {
      const max = Number(sim.level.params?.boardMaxLagSec ?? Infinity);
      if (clock(sim) - publishedUntil(node) > max + EPS) {
        sim.bad(node.id, b.count, 'stale-board', b);
        return [];
      }
    }
    return undefined;
  },

  onComplete(sim, node, b) {
    if (b.type !== 'agg-write' || b.meta?.win === undefined || !params(sim, node).resultStore) return;
    const r = store(node).recs[String(b.meta.win)];
    if (!r || r.gen !== b.meta.gen || r.done) return;
    r.got += b.count;
    if (r.got < r.want - EPS) return;
    r.writtenAt = clock(sim);
    const src = sim.node(r.job);
    // A transaction becomes visible with the next checkpoint.
    if (src && setting(sim, src, 'sinkMode') === 'transactional') return;
    publish(sim, node, Number(b.meta.win), r);
  },

  postTick(sim) {
    const wave = sim.waveDef()!;
    const now = clock(sim);
    let any: NodeState | undefined;
    for (const n of sim.state.nodes) {
      if (!params(sim, n).streamJob) continue;
      any = n;
      if (n.down) continue;
      fire(sim, n);
      checkpoint(sim, n);
    }
    if (!any || now < wave.duration - 1) return;
    if (now >= wave.duration + FORCE_SETTLE_SEC) settleAll(sim);
    else if (unsettled(sim)) sim.schedule(any.id, write(0, { mark: 1 }), TICK_SEC);
  },

  interceptBad(sim, nodeId, count, cause, b) {
    if (b.meta?.background !== true) return 0;
    if (b.type === 'cdc-event') {
      // Change events are not user requests. Only this chapter's nodes; the search index reports its own.
      const p = params(sim, sim.node(nodeId));
      return p.eventLog || p.streamJob ? count : 0;
    }
    if (b.type !== 'agg-write') return 0;
    // The sink refused or timed out: the job keeps the result and writes it again.
    // Not once the wave is being closed: the core charges whatever is still scheduled as user failures.
    const node = sim.node(nodeId);
    const open = clock(sim) < sim.waveDef()!.duration + FORCE_SETTLE_SEC;
    if (node && open && (cause === 'queue-full' || cause === 'timeout' || cause === 'node-down')) sim.schedule(nodeId, { ...b, count, latencyMs: 0 }, 0.5);
    return count;
  },

  nodeInfo(sim, node): Label | undefined {
    const p = params(sim, node);
    if (p.streamJob) return { key: 'ch7.info.stream', params: { win: seconds(sim, node, 'windowSec'), backlog: Math.round(node.queued) } };
    if (p.resultStore) return { key: 'ch7.info.store', params: { lag: sim.state.phase === 'wave' ? Math.max(0, clock(sim) - publishedUntil(node)).toFixed(0) : 0 } };
    return undefined;
  },
  inspect(sim, node) {
    const p = params(sim, node);
    if (!p.streamJob) return undefined;
    if (sim.state.phase !== 'wave' || !node.ext.stream) return undefined;
    const s = job(node);
    if (s.wm < -1e5) return undefined;
    return [{ key: 'ch7.inspect.watermark', params: { lag: Math.max(0, clock(sim) - s.wm).toFixed(1), open: Object.keys(s.wins).length } }];
  },
};
