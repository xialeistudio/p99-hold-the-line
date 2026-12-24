import type { Mechanic } from '../mechanic';
import type { Sim } from '../sim';
import { TICK_SEC } from '../sim';
import type { Batch, Label, NodeState, VirtualLink, WaveEvent } from '../types';
import { logOnce, roleOf } from './queue';

/**
 * Payment chain with an unreliable third party (chapter 3, SAGA).
 *
 * - gateway (role 'gateway', serves stage 'pay'): a share of charges is declined, and every
 *   successful charge is followed by an asynchronous callback (webhook) that may be lost or
 *   delivered twice. Rates: level params declineRate / lostCallbackRate / dupCallbackRate, raised
 *   by the 'gateway-degraded' event. Declined payments swap the traffic type to
 *   `params.declinedType` (answered correctly, no income).
 * - saga (role 'saga', node with no incoming traffic, linked to the database): receives the
 *   webhooks and runs the compensations (cancel the order, release the stock) as writes to the
 *   database it is linked to. Without it declined payments leave 'orphan-order' reservations and no
 *   callback is ever processed. Duplicate callbacks are flagged meta.dup = 2: put an idempotency
 *   store (role 'dedup') on its path or they are processed twice ('duplicate-callback').
 * - recon (role 'recon', config `reconIntervalSec`): reconciliation job that compares the gateway's
 *   records with the order state and repairs payments whose callback was lost. A payment that is
 *   still inconsistent after level param `slackSec` is a 'money-mismatch' (charged, order unpaid).
 */

interface Mismatch {
  at: number;
  count: number;
  node: string;
  charged: boolean;
}

export interface SagaState {
  mismatch: Mismatch[];
  nextRecon: number;
  degradedUntil: number;
  degradedDecline: number;
  degradedLost: number;
  degradedDup: number;
  compensated: number;
  confirmed: number;
  repaired: number;
  /** Smoothed webhooks per second, and those received this tick. */
  cbRate: number;
  cbTick: number;
}

export function sagaState(sim: Sim): SagaState {
  let s = sim.state.ext.saga as SagaState | undefined;
  if (!s) {
    s = { mismatch: [], nextRecon: 0, degradedUntil: 0, degradedDecline: 0, degradedLost: 0, degradedDup: 0, compensated: 0, confirmed: 0, repaired: 0, cbRate: 0, cbTick: 0 };
    sim.state.ext.saga = s;
  }
  return s;
}

const job = (count: number, meta: Record<string, number>): Batch => ({
  type: 'saga-job',
  count,
  stage: 0,
  latencyMs: 0,
  jitterMs: 0,
  hot: null,
  hotMs: 0,
  meta: { background: true, ...meta },
});

const firstWithRole = (sim: Sim, role: string): NodeState | undefined => sim.state.nodes.find((n) => roleOf(sim, n) === role && !n.down);

const param = (sim: Sim, key: string, fallback: number): number => Number(sim.level.params?.[key] ?? fallback);

export const saga: Mechanic = {
  id: 'saga',
  causes: ['orphan-order', 'money-mismatch'],
  causeWeights: { 'orphan-order': 3, 'money-mismatch': 10 },
  timelineKinds: ['compensation', 'callback-lost', 'reconcile'],
  eventKinds: ['gateway-degraded'],

  onWaveStart(sim) {
    sim.state.ext.saga = undefined;
    sagaState(sim);
  },

  onEvent(sim, ev: WaveEvent) {
    if (ev.kind !== 'gateway-degraded') return false;
    const s = sagaState(sim);
    s.degradedUntil = sim.state.tick + Math.round((ev.duration ?? 0) / TICK_SEC);
    s.degradedDecline = Number(ev.params?.declineRate ?? 0.3);
    s.degradedLost = Number(ev.params?.lostRate ?? 0.15);
    s.degradedDup = Number(ev.params?.dupRate ?? 0.05);
    return true;
  },

  onServed(sim, node, b, stageId) {
    if (roleOf(sim, node) !== 'gateway' || stageId !== 'pay' || b.meta?.background === true) return undefined;
    const s = sagaState(sim);
    const degraded = sim.state.tick < s.degradedUntil;
    const decline = Math.min(1, param(sim, 'declineRate', 0.03) + (degraded ? s.degradedDecline : 0));
    const lostRate = Math.min(1, param(sim, 'lostCallbackRate', 0) + (degraded ? s.degradedLost : 0));
    const dupRate = Math.min(1, param(sim, 'dupCallbackRate', 0) + (degraded ? s.degradedDup : 0));
    const declined = b.count * decline;
    const ok = b.count - declined;
    const out: Batch[] = [];
    if (ok > 1e-9) out.push({ ...b, count: ok });
    const declinedType = sim.content.traffic[b.type]?.params?.declinedType;
    if (declined > 1e-9) out.push({ ...b, count: declined, type: typeof declinedType === 'string' ? declinedType : b.type });

    const handler = firstWithRole(sim, 'saga');
    if (declined > 1e-9) {
      // The reserved stock and the pending order must be undone: a compensating transaction.
      if (handler) {
        s.cbTick += declined;
        sim.arrive(handler, job(declined, { comp: 1 }));
        logOnce(sim, 'compensation', handler.id, Math.round(declined));
      }
      else sim.bad(node.id, declined, 'orphan-order');
    }
    if (ok > 1e-9) {
      const lost = handler ? ok * lostRate : ok;
      if (handler) {
        s.cbTick += ok - lost + ok * dupRate;
        sim.arrive(handler, job(ok - lost, { cb: 1 }));
        if (ok * dupRate > 1e-9) sim.arrive(handler, job(ok * dupRate, { cb: 1, dup: 2 }));
      }
      if (lost > 1e-9) {
        s.mismatch.push({ at: sim.state.tick, count: lost, node: node.id, charged: false });
        logOnce(sim, 'callback-lost', node.id, Math.round(lost));
      }
    }
    return out;
  },

  postTick(sim) {
    const s = sagaState(sim);
    const now = sim.state.tick;
    s.cbRate = s.cbRate * 0.8 + (s.cbTick / TICK_SEC) * 0.2;
    s.cbTick = 0;
    const slackTicks = Math.round(param(sim, 'slackSec', 12) / TICK_SEC);
    // A payment still inconsistent after the allowed window is an incident, repaired later or not.
    for (const m of s.mismatch) {
      if (!m.charged && now - m.at > slackTicks) {
        m.charged = true;
        sim.bad(m.node, m.count, 'money-mismatch');
      }
    }
    const recon = firstWithRole(sim, 'recon');
    if (recon && now >= s.nextRecon) {
      s.nextRecon = now + Math.max(1, Math.round(Number(recon.config.reconIntervalSec ?? 15) / TICK_SEC));
      let n = 0;
      for (const m of s.mismatch) n += m.count;
      if (n > 1e-9) {
        s.mismatch = [];
        s.repaired += n;
        logOnce(sim, 'reconcile', recon.id, Math.round(n));
        sim.arrive(recon, job(n, { repair: 1 }));
      }
    }
  },

  onComplete(sim, _node, b) {
    const m = b.meta;
    if (m?.background !== true) return;
    const s = sagaState(sim);
    if (m.comp === 1) s.compensated += b.count;
    else if (m.cb === 1 && m.dup !== 2) s.confirmed += b.count;
  },

  virtualLinks(sim) {
    const gw = sim.state.nodes.find((n) => roleOf(sim, n) === 'gateway');
    if (!gw) return undefined;
    const handler = firstWithRole(sim, 'saga');
    const recon = firstWithRole(sim, 'recon');
    const out: VirtualLink[] = [];
    if (handler) out.push({ from: gw.id, to: handler.id, labelKey: 'vlink.webhook', flow: sim.state.phase === 'wave' ? sagaState(sim).cbRate : 0 });
    if (recon) out.push({ from: gw.id, to: recon.id, labelKey: 'vlink.records', flow: 0 });
    return out;
  },

  nodeInfo(sim, node): Label | undefined {
    const role = roleOf(sim, node);
    const s = sagaState(sim);
    if (role === 'saga') return { key: 'info.saga', params: { n: Math.round(s.compensated) } };
    if (role === 'recon') return { key: 'info.recon', params: { n: Math.round(s.repaired) } };
    return undefined;
  },
};
