import type { Mechanic } from '../mechanic';
import type { Batch } from '../types';
import { fresh, queueState } from './queue';

/**
 * Event publishing after a database commit (chapter 3, OUTBOX).
 *
 * A component with `params.emitFor = <stage>` (the order database) publishes an event for every
 * request of a traffic type with `params.emitType = <event type>` once it has committed that stage.
 * The event travels the node's outgoing link as a background batch:
 * - straight to a broker ("dual write"): if the broker is down the event is gone while the order
 *   is committed ('lost-message', see the queue mechanic);
 * - through an outbox relay: the event was stored in the same transaction, so the relay keeps
 *   retrying until the broker is back.
 * During a 'malformed-messages' window a share of the events can never be processed (poison messages).
 */
export const outbox: Mechanic = {
  id: 'outbox',
  causes: ['lost-message'],
  causeWeights: { 'lost-message': 10 },

  onServed(sim, node, b, stageId) {
    if (stageId === undefined || b.meta?.background === true) return undefined;
    if (sim.comp(node).params?.emitFor !== stageId) return undefined;
    const emitType = sim.content.traffic[b.type]?.params?.emitType;
    if (typeof emitType !== 'string') return undefined;
    const q = queueState(sim);
    const ratio = sim.state.tick < q.malformedUntil ? q.malformedRatio : 0;
    const base: Batch = fresh(b, { type: emitType, stage: 0, meta: { background: true, ev: 1 } });
    const events: Batch[] = [];
    if (b.count * (1 - ratio) > 1e-9) events.push({ ...base, count: b.count * (1 - ratio) });
    if (b.count * ratio > 1e-9) events.push({ ...base, count: b.count * ratio, meta: { background: true, ev: 1, poison: 1 } });
    return [b, ...events];
  },
};
