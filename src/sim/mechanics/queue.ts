import type { Mechanic } from '../mechanic';
import type { Sim } from '../sim';
import { TICK_SEC } from '../sim';
import type { Batch, Label, NodeState, WaveEvent } from '../types';

/**
 * Message queues (chapter 3): a broker acknowledges a write and hands it to a consumer group, so
 * the user is answered before the work is done ("background" batches, see docs/engine.md).
 *
 * Component roles (ComponentDef.params.role):
 * - broker:   params.asyncFor = <stage> (answers that stage for the user, queues the work),
 *             tier.params.retention = max backlog (messages). Backpressure = producers rejected
 *             ('backlog-full') once the backlog reaches the retention limit.
 * - consumer: drains the backlog at its capacity. Its (huge) queue IS the broker's backlog.
 * - relay:    outbox relay, stamps events so a broker outage does not lose them.
 * - dedup:    idempotency store, drops redelivered duplicates (batch.meta.dup).
 * - dlq:      dead-letter queue, config `maxReceives` (receives before a message is parked).
 * Traffic params: asyncType = traffic type of the background copy (long timeout, no income).
 * Level params: maxLagSec (processing deadline), ackWindowSec (consumer-crash redelivery window, 0 = redelivery is harmless),
 * maxRedeliver (downstream refusals before a message is given up).
 *
 * Background batch meta: q (broker id), enq (enqueue tick), att (failed attempts), rd (redelivery
 * in flight), dup (1 = redelivered after being processed; 2 = duplicate callback), poison, dead,
 * ev (published event), ob (published through an outbox relay), rl (relay id), scan (housekeeping).
 */

export interface QueueState {
  redelivered: number;
  dead: number;
  dedupHits: number;
  poisonFails: number;
  maxLag: number;
  malformedUntil: number;
  malformedRatio: number;
  logged: Record<string, true>;
}

interface ConsumerState {
  ring: number[];
  lastType: string;
  lastStage: number;
  lastQ: string;
  /** Crashed and not back yet: the group rebalances once it returns. */
  crashed?: boolean;
}

const REDELIVERY_DELAY_SEC = 1;
const POISON_RETRY_SEC = 0.5;
const RING_TICKS = 50;

export function roleOf(sim: Sim, node: NodeState): string | undefined {
  const r = sim.comp(node).params?.role;
  return typeof r === 'string' ? r : undefined;
}

export function queueState(sim: Sim): QueueState {
  let s = sim.state.ext.queue as QueueState | undefined;
  if (!s) {
    s = { redelivered: 0, dead: 0, dedupHits: 0, poisonFails: 0, maxLag: 0, malformedUntil: 0, malformedRatio: 0, logged: {} };
    sim.state.ext.queue = s;
  }
  return s;
}

/** Add a postmortem timeline line once per wave and node. */
export function logOnce(sim: Sim, kind: string, node: string, value?: number): void {
  const s = queueState(sim);
  const key = `${kind}|${node}`;
  if (s.logged[key]) return;
  s.logged[key] = true;
  sim.timeline(kind, node, undefined, value);
}

function consumerState(node: NodeState): ConsumerState {
  let c = node.ext.queue as ConsumerState | undefined;
  if (!c) {
    c = { ring: [0], lastType: '', lastStage: 0, lastQ: '' };
    node.ext.queue = c;
  }
  return c;
}

export const fresh = (b: Batch, patch: Partial<Batch> = {}): Batch => ({ ...b, latencyMs: 0, jitterMs: 0, hot: null, hotMs: 0, slowCause: undefined, ...patch });

function targetsWithRole(sim: Sim, node: NodeState, role: string): NodeState[] {
  const out: NodeState[] = [];
  for (const l of sim.outLinks(node.id)) {
    const t = sim.node(l.to);
    if (t && roleOf(sim, t) === role) out.push(t);
  }
  return out;
}

/** Messages waiting for (or on their way to) the broker's consumers. */
export function backlogOf(sim: Sim, broker: NodeState): number {
  const consumers = targetsWithRole(sim, broker, 'consumer');
  const ids = new Set(consumers.map((c) => c.id));
  let n = 0;
  for (const c of consumers) n += c.queued;
  for (const b of sim.state.transit) if (ids.has(b.to)) n += b.count;
  return n;
}

/** Seconds the current backlog needs to drain at the consumers' capacity. */
export function lagSecOf(sim: Sim, broker: NodeState): number {
  let cap = 0;
  for (const c of targetsWithRole(sim, broker, 'consumer')) if (!c.down) cap += sim.capacity(c);
  const backlog = backlogOf(sim, broker);
  return cap > 0 ? backlog / cap : backlog > 0 ? Infinity : 0;
}

function retentionOf(sim: Sim, broker: NodeState): number {
  const r = sim.comp(broker).tiers[broker.tier]!.params?.retention;
  return typeof r === 'number' ? r : Infinity;
}

function maxReceivesOf(sim: Sim, broker: NodeState): number | undefined {
  const dlq = targetsWithRole(sim, broker, 'dlq')[0];
  const v = dlq?.config.maxReceives;
  return typeof v === 'number' ? v : undefined;
}

/**
 * Share a broker's backlog among the consumers that are up, by capacity. With none up the backlog
 * stays where it is: it lives in the broker, so a dead consumer delays work but loses nothing and
 * producers do not notice.
 */
function rebalance(sim: Sim, broker: NodeState): void {
  const all = targetsWithRole(sim, broker, 'consumer');
  const up = all.filter((c) => !c.down);
  const total = up.reduce((a, c) => a + sim.capacity(c), 0);
  if (total <= 0) return;
  const mine = (b: Batch) => b.meta?.q === broker.id;
  const pool = all.flatMap((c) => c.queue.filter(mine)).sort((a, b) => Number(a.meta!.enq ?? 0) - Number(b.meta!.enq ?? 0));
  for (const c of all) c.queue = c.queue.filter((b) => !mine(b));
  for (const c of up) {
    const share = sim.capacity(c) / total;
    c.queue.push(...pool.map((b) => ({ ...b, count: b.count * share })));
  }
  for (const c of all) c.queued = c.queue.reduce((a, b) => a + b.count, 0);
}

const brokersOf = (sim: Sim, consumer: NodeState): NodeState[] =>
  sim.inLinks(consumer.id).flatMap((l) => {
    const n = sim.node(l.from);
    return n && roleOf(sim, n) === 'broker' ? [n] : [];
  });

function redeliver(sim: Sim, b: Batch, att: number, delaySec: number): void {
  const q = b.meta!.q as string;
  sim.schedule(q, fresh(b, { meta: { ...b.meta, att, rd: 1 } }), delaySec);
  // Bounces off a node that is merely down are not counted again: only real retries.
  if (att > Number(b.meta!.att ?? 0)) queueState(sim).redelivered += b.count;
  logOnce(sim, 'redelivery', q);
}

export const queue: Mechanic = {
  id: 'queue',
  causes: ['backlog-full', 'processing-lag', 'duplicate-charge', 'duplicate-callback'],
  // A late background job was still done: it costs a quarter of a failed request.
  causeWeights: { 'duplicate-charge': 20, 'duplicate-callback': 20, 'processing-lag': 0.25 },
  timelineKinds: ['redelivery', 'dead-letter', 'lag-breach', 'dedup', 'poison-fail'],
  eventKinds: ['consumer-crash', 'broker-outage', 'malformed-messages'],

  onWaveStart(sim) {
    sim.state.ext.queue = undefined;
    queueState(sim);
    for (const n of sim.state.nodes) n.ext.queue = undefined;
  },

  onEvent(sim, ev: WaveEvent) {
    const tick = sim.state.tick;
    const downFor = Math.round((ev.duration ?? 0) / TICK_SEC);
    if (ev.kind === 'consumer-crash') {
      const alive = sim.state.nodes.filter((n) => roleOf(sim, n) === 'consumer' && !n.down);
      alive.sort((a, b) => b.served - a.served);
      const node = alive[0];
      if (!node) return true;
      const c = consumerState(node);
      const window = Math.round(Number(sim.level.params?.ackWindowSec ?? 1.5) / TICK_SEC);
      const inFlight = c.ring.slice(0, window).reduce((a, x) => a + x, 0);
      node.down = true;
      node.downSinceTick = tick;
      node.downUntilTick = tick + downFor;
      sim.timeline('node-down', node.id);
      c.crashed = true;
      // Unprocessed messages wait in the broker or go to the other consumers; messages processed but
      // not yet acknowledged are redelivered later: duplicates unless the consumer is idempotent.
      for (const broker of brokersOf(sim, node)) rebalance(sim, broker);
      if (inFlight > 1e-9 && c.lastType && c.lastQ) {
        const meta = { background: true, q: c.lastQ, enq: tick, att: 1, dup: 1, rd: 1 };
        sim.schedule(c.lastQ, { type: c.lastType, count: inFlight, stage: c.lastStage, latencyMs: 0, jitterMs: 0, hot: null, hotMs: 0, meta }, REDELIVERY_DELAY_SEC);
        queueState(sim).redelivered += inFlight;
      }
      return true;
    }
    if (ev.kind === 'broker-outage') {
      for (const n of sim.state.nodes) {
        if (roleOf(sim, n) !== 'broker' || n.down) continue;
        n.down = true;
        n.downSinceTick = tick;
        n.downUntilTick = tick + downFor;
        sim.timeline('node-down', n.id);
        sim.dropQueue(n, 'node-down');
      }
      return true;
    }
    if (ev.kind === 'malformed-messages') {
      const s = queueState(sim);
      s.malformedUntil = tick + downFor;
      s.malformedRatio = Number(ev.params?.ratio ?? 0.05);
      return true;
    }
    return false;
  },

  postTick(sim) {
    for (const n of sim.state.nodes) {
      const c = n.ext.queue as ConsumerState | undefined;
      if (c) {
        c.ring.unshift(0);
        if (c.ring.length > RING_TICKS) c.ring.pop();
        if (c.crashed && !n.down) {
          c.crashed = false;
          for (const broker of brokersOf(sim, n)) rebalance(sim, broker);
        }
      }
    }
  },

  onArrive(sim, node, b) {
    const role = roleOf(sim, node);
    const m = b.meta;
    if (role === 'relay' && m?.background === true) return { ...b, meta: { ...m, ob: 1, rl: node.id } };
    if (role === 'consumer' && node.down && m?.background === true) {
      // Nobody is reading: the message simply stays in the backlog.
      node.queue.push({ ...b, waitMs: 0 });
      node.queued += b.count;
      return null;
    }
    if (role !== 'broker' || m?.background !== true) return undefined;
    // A redelivery re-enters the broker, which parks it once it has been received too often.
    if (m.rd === 1) {
      const max = maxReceivesOf(sim, node);
      const dead = max !== undefined && Number(m.att ?? 0) >= max;
      return { ...b, meta: { ...m, rd: 0, ...(dead ? { dead: 1 } : {}) } };
    }
    if (typeof m.q !== 'string') return { ...b, meta: { ...m, q: node.id, enq: sim.state.tick, att: 0 } };
    return undefined;
  },

  onServed(sim, node, b, stageId) {
    const role = roleOf(sim, node);
    const m = b.meta;
    const bg = m?.background === true;
    if (role === 'broker' && !bg && stageId !== undefined && sim.comp(node).params?.asyncFor === stageId) {
      const traffic = sim.content.traffic[b.type]!;
      const asyncType = traffic.params?.asyncType;
      if (typeof asyncType !== 'string' || targetsWithRole(sim, node, 'consumer').length === 0) return undefined;
      const room = Math.max(0, retentionOf(sim, node) - backlogOf(sim, node));
      const accepted = Math.min(b.count, room);
      if (b.count - accepted > 1e-9) {
        // Backpressure: the producer is told to slow down (rejected) instead of the queue growing without bound.
        sim.bad(node.id, b.count - accepted, 'backlog-full', { ...b, count: b.count - accepted });
      }
      if (accepted <= 1e-9) return [];
      const user: Batch = { ...b, count: accepted, stage: b.stage + 1 };
      const job = fresh(b, {
        count: accepted,
        type: asyncType,
        meta: { background: true, q: node.id, enq: sim.state.tick, att: 0 },
      });
      return [user, job];
    }
    if (!bg || !m) return undefined;
    if (role === 'consumer') {
      const c = consumerState(node);
      // The batch was already advanced past the stage this node completed; redeliveries start before it.
      const before = stageId !== undefined && sim.comp(node).provides.includes(stageId) ? b.stage - 1 : b.stage;
      if (m.poison === 1 && typeof m.q === 'string') {
        // The message can never be processed: it is not acknowledged and comes back, over and over.
        queueState(sim).poisonFails += b.count;
        logOnce(sim, 'poison-fail', node.id);
        sim.schedule(m.q, fresh(b, { stage: before, meta: { ...m, att: Number(m.att ?? 0) + 1, rd: 1 } }), POISON_RETRY_SEC);
        return [];
      }
      c.ring[0] = (c.ring[0] ?? 0) + b.count;
      c.lastType = b.type;
      c.lastStage = before;
      c.lastQ = typeof m.q === 'string' ? m.q : c.lastQ;
      return undefined;
    }
    if (role === 'dedup' && typeof m.dup === 'number' && m.dup > 0) {
      queueState(sim).dedupHits += b.count;
      logOnce(sim, 'dedup', node.id);
      return [];
    }
    if (role === 'dlq') {
      queueState(sim).dead += b.count;
      logOnce(sim, 'dead-letter', node.id);
      return [];
    }
    return undefined;
  },

  filterTargets(sim, node, links, b) {
    if (roleOf(sim, node) !== 'broker') return undefined;
    const isDlq = (l: { to: string }) => {
      const t = sim.node(l.to);
      return !!t && roleOf(sim, t) === 'dlq';
    };
    if (b.meta?.dead === 1) {
      const dl = links.filter(isDlq);
      return dl.length ? dl : undefined;
    }
    return links.filter((l) => !isDlq(l));
  },

  weights(sim, node, links) {
    // Consumers pull at their own pace: shares are proportional to capacity.
    if (roleOf(sim, node) !== 'broker') return undefined;
    const w = links.map((l) => {
      const t = sim.node(l.to);
      return t && !t.down ? sim.capacity(t) : 0;
    });
    // Every consumer is down: spread evenly, the refused deliveries are redelivered later.
    return w.some((x) => x > 0) ? w : undefined;
  },

  interceptBad(sim, nodeId, count, cause, b) {
    const m = b.meta;
    if (!m || m.background !== true) return 0;
    if (m.scan === 1) return count; // housekeeping scans that fail are simply not reported
    // Outbox relay: the broker is unreachable, so the event stays in the outbox and is retried.
    if (m.ob === 1 && cause === 'node-down' && typeof m.rl === 'string') {
      sim.schedule(m.rl, fresh(b), REDELIVERY_DELAY_SEC);
      return count;
    }
    // Dual write: the event was published straight to a broker that was down or missing: gone for good.
    if (m.ev === 1 && m.ob !== 1 && (cause === 'node-down' || cause === 'no-route')) {
      sim.bad(nodeId, count, 'lost-message');
      return count;
    }
    if (typeof m.q !== 'string') return 0;
    if (cause === 'timeout') {
      sim.bad(nodeId, count, 'processing-lag');
      return count;
    }
    const att = Number(m.att ?? 0);
    if (cause === 'node-down') {
      redeliver(sim, b, att, REDELIVERY_DELAY_SEC);
      return count;
    }
    if (cause === 'queue-full') {
      // The downstream refused the work: not acknowledged, redelivered later, up to a limit.
      if (att >= Number(sim.level.params?.maxRedeliver ?? 6)) return 0;
      redeliver(sim, b, att + 1, REDELIVERY_DELAY_SEC);
      return count;
    }
    return 0;
  },

  onComplete(sim, node, b) {
    const m = b.meta;
    if (!m || m.background !== true) return;
    if (typeof m.enq === 'number') {
      const lag = (sim.state.tick - m.enq) * TICK_SEC;
      const s = queueState(sim);
      if (lag > s.maxLag) s.maxLag = lag;
      const limit = sim.level.params?.maxLagSec;
      if (typeof limit === 'number' && lag > limit) {
        sim.bad(node.id, b.count, 'processing-lag');
        logOnce(sim, 'lag-breach', node.id, Math.round(lag));
      }
    }
    if (m.dup === 1) sim.bad(node.id, b.count, 'duplicate-charge');
    else if (m.dup === 2) sim.bad(node.id, b.count, 'duplicate-callback');
  },

  nodeInfo(sim, node): Label | undefined {
    const role = roleOf(sim, node);
    if (role === 'broker') {
      const lag = lagSecOf(sim, node);
      return { key: 'info.queue', params: { backlog: Math.round(backlogOf(sim, node)), lag: Number.isFinite(lag) ? Math.round(lag) : 99 } };
    }
    if (role === 'dlq') return { key: 'info.dlq', params: { n: Math.round(queueState(sim).dead) } };
    if (role === 'dedup') return { key: 'info.dedup', params: { n: Math.round(queueState(sim).dedupHits) } };
    return undefined;
  },

  inspect(sim, node): Label[] | undefined {
    const role = roleOf(sim, node);
    if (role === 'broker') {
      const lag = lagSecOf(sim, node);
      const ret = retentionOf(sim, node);
      return [
        { key: 'inspect.backlog', params: { v: Math.round(backlogOf(sim, node)), max: Number.isFinite(ret) ? ret : 0 } },
        { key: 'inspect.lag', params: { v: Number.isFinite(lag) ? lag.toFixed(1) : '∞' } },
        { key: 'inspect.redelivered', params: { v: Math.round(queueState(sim).redelivered) } },
      ];
    }
    return undefined;
  },
};
