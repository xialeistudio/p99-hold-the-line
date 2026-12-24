import type { Mechanic } from '../mechanic';
import type { Sim } from '../sim';
import { TICK_SEC } from '../sim';
import type { Batch, Label, NodeState, Scalar } from '../types';
import { autoscaleState } from './autoscale';

/**
 * GPU inference nodes (component `params.gpus`): capacity and latency follow from the batch size
 * and the token counts of the traffic, not from a fixed rate.
 *
 *   step(b)  = stepMs × (1 + stepBeta × (b − 1))          time per output token
 *   slots    = min(maxBatch, floor(kvTokens / (in + out)))  batch slots per GPU (batching off: 1)
 *   hold(b)  = in × prefillMs + L(b) × step(b)            how long a request occupies its slot
 *   capacity = gpus × slots × 1000 / hold(slots)
 *
 * L is the request's own output length with continuous batching (iteration-level scheduling), and
 * the longest output in the batch with request-level batching.
 *
 * Component params: gpus (independent replicas), stepMs, stepBeta, prefillMs, kvTokens.
 * Config (optional, the component params of the same name are the fallback): batching
 * ('off' | 'request' | 'continuous', default 'continuous'), maxBatch, batchWaitMs,
 * queuePolicy ('fifo' | 'priority').
 * Traffic params: inTok, outTok, offline (batch job: no user waits for it), deadlineSec.
 * Level params: tpotSloMs = the time per token readers of a streamed answer accept.
 * Batch meta read: strm + gw + buf (set by the inference gateway), casc (first stage of a cascade: the
 * whole answer is needed before it can be judged, so it is never streamed).
 * Batch meta written: gq (tick it was queued), jb (ms of its wait caused by offline work), job.
 */

/** Requests being generated: they hold a batch slot and a client connection until `end`. */
export interface InFlight {
  end: number;
  n: number;
  /** Of these, requests already counted as good: lost after all if the node dies before `end`. */
  ok: number;
  /** Inference gateways holding a client connection. */
  gw: readonly string[];
  /** Tokens already reach the user, so losing the node breaks the answer halfway. */
  strm: boolean;
}

interface InferState {
  /** Smoothed traffic mix by type (shares add up to 1). */
  mix: Record<string, number>;
  /** Arrivals this tick, by type. */
  arr: Record<string, number>;
  /** Smoothed arrival rate of online requests (offline jobs excluded), req/s. */
  online: number;
  /** Queue the node would have if no offline work had ever been sent to it. */
  alone: number;
  led: InFlight[];
}

const MIX_ALPHA = 0.05;
const ONLINE_ALPHA = 0.3;
/** Same clamp as the core's queueing formula. */
const MAX_RHO = 0.98;
/** Time per token this far over the target (as a fraction) loses every reader; linear below. */
const TPOT_TOLERANCE = 0.25;

export function isGpu(sim: Sim, node: NodeState): boolean {
  return typeof sim.comp(node).params?.gpus === 'number';
}

const num = (v: Scalar | undefined, fallback: number): number => (typeof v === 'number' ? v : fallback);

function stateOf(node: NodeState): InferState {
  let st = node.ext.inference as InferState | undefined;
  if (!st) {
    st = { mix: {}, arr: {}, online: 0, alone: 0, led: [] };
    node.ext.inference = st;
  }
  return st;
}

/** Requests in generation on a node (empty for anything that is not a GPU node). */
export function inFlight(node: NodeState): readonly InFlight[] {
  return (node.ext.inference as InferState | undefined)?.led ?? [];
}

interface TypeShare {
  share: number;
  inTok: number;
  outTok: number;
}

/** Token profile of the node's recent traffic; before any arrives, of the wave about to run. */
function profile(sim: Sim, node: NodeState): TypeShare[] {
  let mix = (node.ext.inference as InferState | undefined)?.mix ?? {};
  if (Object.keys(mix).length === 0) {
    mix = {};
    for (const s of sim.waveDef()?.traffic ?? []) mix[s.type] = (mix[s.type] ?? 0) + s.rate.reduce((a, [, r]) => a + r, 0) / s.rate.length;
  }
  const out: TypeShare[] = [];
  let total = 0;
  for (const [type, w] of Object.entries(mix)) {
    const p = sim.content.traffic[type]?.params;
    if (w <= 0 || typeof p?.outTok !== 'number') continue;
    out.push({ share: w, inTok: num(p.inTok, 0), outTok: p.outTok });
    total += w;
  }
  if (total <= 0) return [{ share: 1, inTok: 400, outTok: 200 }];
  for (const x of out) x.share /= total;
  return out.sort((a, b) => a.outTok - b.outTok);
}

/** Expected longest output among `b` requests drawn from the mix (sorted by output length). */
function longest(types: readonly TypeShare[], b: number): number {
  let cdf = 0;
  let prev = 0;
  let sum = 0;
  for (const x of types) {
    cdf = Math.min(1, cdf + x.share);
    const p = cdf ** Math.max(1, b);
    sum += x.outTok * (p - prev);
    prev = p;
  }
  return sum;
}

export interface BatchPlan {
  mode: 'off' | 'request' | 'continuous';
  gpus: number;
  /** Batch slots per GPU. */
  slots: number;
  /** Current batch size per GPU (1..slots, fractional: an average). */
  batch: number;
  /** Time per output token at the current batch size, ms. */
  stepMs: number;
  /** Tokens a request of the current batch waits for, when that is not simply its own output. */
  batchTok: number;
  /** Mean time a request waits for the batch to fill (request-level batching), ms. */
  fillMs: number;
  /** Mean time a request occupies a slot, ms. */
  holdMs: number;
  /** Requests per second with every slot filled. */
  capacity: number;
}

/** The node's batching right now, from its config, traffic mix and arrival rate. */
export function batchPlan(sim: Sim, node: NodeState): BatchPlan {
  const def = sim.comp(node);
  const p = def.params ?? {};
  const cfg = (key: string) => node.config[key] ?? p[key];
  const mode = (cfg('batching') ?? 'continuous') as BatchPlan['mode'];
  const instances = def.autoscale ? (autoscaleState(node)?.instances ?? 1) : 1;
  const gpus = num(p.gpus, 1) * Math.max(1, instances);
  const types = profile(sim, node);
  const mean = (f: (x: TypeShare) => number) => types.reduce((a, x) => a + x.share * f(x), 0);
  const inTok = mean((x) => x.inTok);
  const outTok = mean((x) => x.outTok);
  const slots = mode === 'off' ? 1 : Math.max(1, Math.min(num(cfg('maxBatch'), 1), Math.floor(num(p.kvTokens, 1e9) / (inTok + outTok))));
  const step = (b: number) => num(p.stepMs, 20) * (1 + num(p.stepBeta, 0) * (b - 1));
  const L = (b: number) => (mode === 'request' ? longest(types, b) : outTok);
  const hold = (b: number) => inTok * num(p.prefillMs, 0) + L(b) * step(b);
  const rate = node.arrivalRate;
  const wait = mode === 'request' ? num(cfg('batchWaitMs'), 0) : 0;
  const floor = mode === 'request' ? Math.min(slots, 1 + (rate * wait) / 1000) : 1;
  const capacity = (gpus * slots * 1000) / hold(slots);
  let b = floor;
  // A backlog (more than one tick of work) means every slot is taken; otherwise the batch is as
  // large as the load keeps it.
  if (node.queued > capacity * TICK_SEC) b = slots;
  else for (let i = 0; i < 12; i++) b = Math.max(floor, Math.min(slots, ((rate / gpus) * hold(b)) / 1000));
  return {
    mode,
    gpus,
    slots,
    batch: b,
    stepMs: step(b),
    batchTok: L(b),
    fillMs: wait > 0 && rate > 0 ? Math.min(wait, (1000 * (slots - 1)) / rate) / 2 : 0,
    holdMs: hold(b),
    capacity,
  };
}

const offline = (sim: Sim, b: Batch): boolean => sim.content.traffic[b.type]?.params?.offline === true;
const elapsedMs = (sim: Sim, b: Batch): number => Math.max(0, sim.state.tick - num(b.meta?.gq, sim.state.tick)) * TICK_SEC * 1000;

/** Gateways a batch came through (meta values are scalars, so the path is one string). */
export const gatewaysOf = (b: Batch): string[] => (typeof b.meta?.gw === 'string' ? b.meta.gw.split(',') : []);

/** What a request of this type sees after it leaves the queue. */
function visibleMs(sim: Sim, node: NodeState, plan: BatchPlan, b: Batch): { prefill: number; tokens: number; stream: boolean } {
  const t = sim.content.traffic[b.type]!.params ?? {};
  const stream = b.meta?.strm === true && b.meta?.casc !== true && t.offline !== true;
  const own = num(t.outTok, 1);
  return {
    prefill: num(t.inTok, 0) * num(sim.comp(node).params?.prefillMs, 0),
    // Request-level batches finish together: nothing goes out before the longest answer is done.
    tokens: stream ? 1 : plan.mode === 'request' ? Math.max(own, plan.batchTok) : own,
    stream,
  };
}

/** The player can batch on this node but it still works on one request at a time. */
const unbatched = (node: NodeState, plan: BatchPlan): boolean => node.config.batching !== undefined && plan.slots === 1;

/** Cause for a request that gives up after `ms` more at a node: would it have made it without the offline jobs ahead? */
function giveUp(sim: Sim, node: NodeState, plan: BatchPlan, b: Batch, ms: number): string {
  const jobsMs = num(b.meta?.jb, 0);
  if (jobsMs > 0 && b.latencyMs + ms - jobsMs <= sim.content.traffic[b.type]!.timeoutMs) return 'job-starved';
  return unbatched(node, plan) ? 'unbatched' : 'timeout';
}

/** Share of a batch slower than `limit`: fixed part f plus an exponential tail with mean q (see Sim.complete). */
const tail = (limit: number, f: number, q: number): number => (f >= limit ? 1 : q > 0 ? Math.exp(-(limit - f) / q) : 0);

function rhoDelay(rate: number, capacity: number): number {
  const rho = Math.min(rate / Math.max(1e-9, capacity), MAX_RHO);
  return rho / (1 - rho);
}

export const inference: Mechanic = {
  id: 'inference',
  causes: ['queue-behind-jobs', 'job-starved', 'job-late', 'unbatched', 'unbatched-slow', 'batch-straggler', 'buffered-response', 'slow-tokens', 'stream-broken'],
  slowCauses: ['queue-behind-jobs', 'unbatched-slow', 'batch-straggler', 'buffered-response', 'slow-tokens'],

  onWaveStart(sim) {
    for (const n of sim.state.nodes) delete n.ext.inference;
  },
  onWaveEnd(sim) {
    for (const n of sim.state.nodes) delete n.ext.inference;
  },

  capacity(sim, node) {
    return isGpu(sim, node) ? batchPlan(sim, node).capacity : undefined;
  },
  /** Time until some slot frees up, so the core's utilization formula gives the wait for a slot. */
  serviceMs(sim, node) {
    return isGpu(sim, node) ? 1000 / sim.capacity(node) : undefined;
  },

  onArrive(sim, node, batch) {
    if (!isGpu(sim, node)) return undefined;
    const st = stateOf(node);
    st.arr[batch.type] = (st.arr[batch.type] ?? 0) + batch.count;
    if (node.down) return undefined;
    const job = offline(sim, batch);
    const priority = node.config.queuePolicy === 'priority';
    const cap = Math.max(1e-9, sim.capacity(node));
    let jobs = 0;
    for (const q of node.queue) if (q.meta?.job === true) jobs += q.count;
    const ahead = priority && !job ? node.queued - jobs : node.queued;
    // The part of the wait that offline work causes: what is queued beyond the online-only queue.
    const behindJobs = priority ? 0 : Math.max(0, node.queued - st.alone);
    if (!job) st.alone += batch.count;
    const waitMs = (ahead / cap) * 1000;
    const meta = { ...batch.meta, gq: sim.state.tick, ...(job ? { job: true, background: true } : { jb: (behindJobs / cap) * 1000 }) };
    let b: Batch = { ...batch, meta };
    const room = Math.max(0, sim.queueLimit(node) - node.queued);
    if (b.count > room) {
      sim.bad(node.id, b.count - room, 'queue-full', { ...b, count: b.count - room });
      b = { ...b, count: room };
    }
    if (b.count <= 1e-12) return null;
    if (!job) {
      // A client whose request is already certain to exceed its timeout gives up now.
      const plan = batchPlan(sim, node);
      const v = visibleMs(sim, node, plan, b);
      if (b.latencyMs + waitMs + v.prefill + v.tokens * plan.stepMs > sim.content.traffic[b.type]!.timeoutMs) {
        sim.bad(node.id, b.count, giveUp(sim, node, plan, b, waitMs + v.prefill + v.tokens * plan.stepMs), b);
        return null;
      }
    }
    node.queue.push({ ...b, waitMs: 0 });
    node.queued += b.count;
    return null;
  },

  beforeServe(sim, node) {
    if (!isGpu(sim, node)) return;
    const st = stateOf(node);
    const tick = sim.state.tick;
    if (node.down) {
      // Answers that were being written stop in the middle.
      for (const f of st.led) {
        if (f.end <= tick || f.ok <= 0) continue;
        // Counted when generation started; a request ends up in the report once, as good or as bad.
        sim.state.stats.good -= f.ok;
        sim.bad(node.id, f.ok, f.strm ? 'stream-broken' : 'node-down');
      }
      st.led = [];
      st.arr = {};
      st.alone = 0;
      return;
    }
    st.led = st.led.filter((f) => f.end > tick);
    st.alone = Math.max(0, st.alone - sim.capacity(node) * TICK_SEC);

    let arrived = 0;
    let online = 0;
    for (const [type, n] of Object.entries(st.arr)) {
      arrived += n;
      if (sim.content.traffic[type]?.params?.offline !== true) online += n;
    }
    st.online = st.online * (1 - ONLINE_ALPHA) + (online / TICK_SEC) * ONLINE_ALPHA;
    if (arrived > 0) {
      const first = Object.keys(st.mix).length === 0;
      for (const type of new Set([...Object.keys(st.mix), ...Object.keys(st.arr)])) {
        const share = (st.arr[type] ?? 0) / arrived;
        st.mix[type] = first ? share : (st.mix[type] ?? 0) * (1 - MIX_ALPHA) + share * MIX_ALPHA;
      }
    }
    st.arr = {};

    if (node.queue.length === 0) return;
    const plan = batchPlan(sim, node);
    let dropped = 0;
    node.queue = node.queue.filter((q) => {
      const waited = elapsedMs(sim, q);
      q.waitMs = waited;
      const t = sim.content.traffic[q.type]!;
      if (q.meta?.job === true) {
        if (waited <= num(t.params?.deadlineSec, 1e9) * 1000) return true;
        sim.bad(node.id, q.count, 'job-late');
      } else {
        const v = visibleMs(sim, node, plan, q);
        if (q.latencyMs + waited + v.prefill + v.tokens * plan.stepMs <= t.timeoutMs) return true;
        const { waitMs: _w, ...b } = q;
        sim.bad(node.id, q.count, giveUp(sim, node, plan, b, waited + v.prefill + v.tokens * plan.stepMs), b);
      }
      dropped += q.count;
      return false;
    });
    node.queued = node.queue.length === 0 ? 0 : Math.max(0, node.queued - dropped);
    // Stable: arrival order is kept inside each class.
    if (node.config.queuePolicy === 'priority') node.queue.sort((a, b) => Number(a.meta?.job === true) - Number(b.meta?.job === true));
  },

  onServed(sim, node, b, stageId) {
    if (!isGpu(sim, node) || stageId === undefined || !sim.comp(node).provides.includes(stageId)) return undefined;
    const plan = batchPlan(sim, node);
    const v = visibleMs(sim, node, plan, b);
    const st = stateOf(node);
    const slotMs = v.prefill + (plan.mode === 'request' ? Math.max(v.tokens, plan.batchTok) : num(sim.content.traffic[b.type]!.params?.outTok, 1)) * plan.stepMs;
    st.led.push({ end: sim.state.tick + slotMs / (TICK_SEC * 1000), n: b.count, ok: 0, gw: gatewaysOf(b), strm: v.stream });

    // Undo the core's generic service time and jitter, then apply the batch model.
    const cap = Math.max(1e-9, sim.capacity(node));
    const svc = sim.serviceMs(node);
    const qf = sim.comp(node).queueFactor;
    const wait = elapsedMs(sim, b);
    const before = b.jitterMs - svc * qf * rhoDelay(node.arrivalRate, cap);
    const slotWait = (rate: number) => svc * qf * rhoDelay(rate, cap);
    // With priority on, online requests only compete with each other for the next free slot.
    const own = slotWait(node.config.queuePolicy === 'priority' && b.meta?.job !== true ? st.online : node.arrivalRate);
    const batchTail = plan.mode === 'request' ? (Math.min(1, node.arrivalRate / cap) * plan.holdMs) / (2 * plan.gpus) : 0;
    const jitter = Math.max(0, before + own + batchTail);
    const latency = b.latencyMs - svc + v.prefill + v.tokens * plan.stepMs + plan.fillMs;

    const slo = sim.level.slo.latencyMs;
    const slow = (f: number, q: number) => tail(slo, f, q);
    /** Whether taking this much off the latency would have saved most of the slow requests. */
    const blame = (less: number, tail = jitter) => (less > 0 || tail < jitter - 1e-9) && slow(latency - less, tail) < slow(latency, jitter) / 2;
    const ownTok = num(sim.content.traffic[b.type]!.params?.outTok, 1);
    let hot = node.id;
    let slowCause: string | undefined;
    if (typeof b.meta?.buf === 'string' && b.meta.casc !== true && blame((v.tokens - 1) * plan.stepMs)) {
      slowCause = 'buffered-response';
      hot = b.meta.buf;
    } else if (plan.mode === 'request' && blame((v.tokens - ownTok) * plan.stepMs + plan.fillMs, Math.max(0, jitter - batchTail))) {
      slowCause = 'batch-straggler';
    } else if (blame(Math.min(wait, num(b.meta?.jb, 0)), Math.max(0, before + slotWait(st.online) + batchTail))) {
      slowCause = 'queue-behind-jobs';
    } else if (unbatched(node, plan) && blame(wait, Math.max(0, before))) {
      slowCause = 'unbatched-slow';
    }
    const added = wait + v.prefill + v.tokens * plan.stepMs + jitter;
    const hotter = added >= b.hotMs;
    const { gq: _q, jb: _j, ...meta } = b.meta ?? {};
    const out: Batch = {
      ...b,
      meta,
      latencyMs: latency,
      jitterMs: jitter,
      hot: hotter ? hot : b.hot,
      hotMs: hotter ? added : b.hotMs,
      slowCause: hotter ? slowCause : b.slowCause,
    };

    const target = sim.level.params?.tpotSloMs;
    if (v.stream && typeof target === 'number' && plan.stepMs > target) {
      // The first token was fine, but the text then crawls: served and paid for, yet a bad experience.
      const crawl = b.count * Math.min(1, (plan.stepMs / target - 1) / TPOT_TOLERANCE);
      sim.bad(node.id, crawl, 'slow-tokens');
      sim.earn(crawl * sim.content.traffic[b.type]!.price);
      return b.count - crawl > 1e-9 ? [{ ...out, count: b.count - crawl }] : [];
    }
    return [out];
  },

  onComplete(sim, node, b) {
    const t = sim.content.traffic[b.type]!;
    if (b.meta?.job !== true) {
      // The answer is complete for the accounting, but the GPU is still writing it (last ledger entry).
      const f = isGpu(sim, node) ? stateOf(node).led.at(-1) : undefined;
      if (f) f.ok += b.count * (1 - tail(Math.min(sim.level.slo.latencyMs, t.timeoutMs), b.latencyMs, b.jitterMs));
      return;
    }
    if (b.latencyMs > num(t.params?.deadlineSec, 1e9) * 1000) return sim.bad(node.id, b.count, 'job-late');
    sim.good(b.count);
    sim.earn(b.count * t.price);
  },
  interceptBad(sim, nodeId, count, cause, b) {
    if (cause !== 'timeout') return 0;
    // Jobs still queued when the wave drains were not finished in time; no user gave up on them.
    if (b.meta?.job === true) sim.bad(nodeId, count, 'job-late');
    // The slowest of the requests that waited behind jobs: past the timeout, not just the SLO.
    else if (b.slowCause === 'queue-behind-jobs') sim.bad(nodeId, count, 'job-starved');
    else if (b.slowCause === 'unbatched-slow') sim.bad(nodeId, count, 'unbatched');
    else return 0;
    return count;
  },

  nodeInfo(sim, node): Label | undefined {
    if (!isGpu(sim, node) || node.down || sim.state.phase !== 'wave') return undefined;
    const p = batchPlan(sim, node);
    if (node.config.maxBatch !== undefined) return { key: 'info.infer-batch', params: { b: Math.round(p.batch), slots: p.slots, step: Math.round(p.stepMs) } };
    // One request at a time: what matters is how busy the GPUs are and how long users wait for one.
    const as = autoscaleState(node);
    const util = Math.round((node.arrivalRate / Math.max(1e-9, sim.capacity(node))) * 100);
    let waitMs = node.waitMs;
    if (node.config.queuePolicy === 'priority') {
      // Jobs step aside, so users only wait for each other.
      const cap = Math.max(1e-9, sim.capacity(node));
      let online = 0;
      for (const q of node.queue) if (q.meta?.job !== true) online += q.count;
      waitMs = (online / cap) * 1000 + sim.serviceMs(node) * sim.comp(node).queueFactor * rhoDelay(stateOf(node).online, cap);
    }
    const wait = (waitMs / 1000).toFixed(1);
    if (!as) return { key: 'info.infer-queue', params: { util, wait } };
    return { key: 'info.infer-asg', params: { util, wait, inst: as.instances + (as.pending.length ? `+${as.pending.length}` : '') } };
  },
  inspect(sim, node) {
    if (!isGpu(sim, node)) return undefined;
    const p = batchPlan(sim, node);
    if (sim.state.phase !== 'wave') return [{ key: 'inspect.infer-slots', params: { slots: p.slots, gpus: p.gpus } }];
    const out: Label[] = [{ key: 'inspect.infer-batch', params: { b: Math.round(p.batch * 10) / 10, slots: p.slots, gpus: p.gpus, step: Math.round(p.stepMs) } }];
    let jobs = 0;
    for (const q of node.queue) if (q.meta?.job === true) jobs += q.count;
    if (jobs >= 1) out.push({ key: 'inspect.infer-jobs', params: { n: Math.round(Math.max(0, node.queued - jobs)), jobs: Math.round(jobs) } });
    return out;
  },
};
