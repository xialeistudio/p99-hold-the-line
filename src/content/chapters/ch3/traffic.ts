import type { TrafficTypeDef } from '../../../sim';

/** Background work keeps its place in the queue for minutes, not seconds. */
const BACKGROUND_TIMEOUT_MS = 120_000;

export const traffic: Record<string, TrafficTypeDef> = {
  // 3-1: an order write that the broker may acknowledge instead of the database.
  order: {
    id: 'order',
    nameKey: 'traffic.order.name',
    stages: ['compute', 'data'],
    price: 0.12,
    timeoutMs: 1000,
    params: { asyncType: 'job' },
  },
  // 3-2: a payment that must be charged exactly once.
  payment: {
    id: 'payment',
    nameKey: 'traffic.payment.name',
    stages: ['compute', 'data'],
    price: 0.2,
    timeoutMs: 1000,
    params: { asyncType: 'job' },
  },
  // The queued copy of a write, processed in the background after the user was answered.
  job: {
    id: 'job',
    nameKey: 'traffic.job.name',
    stages: ['compute', 'data'],
    price: 0,
    timeoutMs: BACKGROUND_TIMEOUT_MS,
  },
  // 3-3: an order commit that also publishes an "order placed" event.
  checkout: {
    id: 'checkout',
    nameKey: 'traffic.checkout.name',
    stages: ['compute', 'data'],
    price: 0.2,
    timeoutMs: 1000,
    params: { emitType: 'evt' },
  },
  evt: {
    id: 'evt',
    nameKey: 'traffic.evt.name',
    stages: ['deliver'],
    price: 0,
    timeoutMs: BACKGROUND_TIMEOUT_MS,
  },
  // 3-4: an order that reserves stock until it is paid (or the reservation times out).
  reserve: {
    id: 'reserve',
    nameKey: 'traffic.reserve.name',
    stages: ['compute', 'data'],
    price: 0.3,
    timeoutMs: 1000,
    params: { ttlSec: 20, closeType: 'close' },
  },
  close: {
    id: 'close',
    nameKey: 'traffic.close.name',
    stages: ['data'],
    price: 0,
    timeoutMs: 60_000,
  },
  scan: {
    id: 'scan',
    nameKey: 'traffic.scan.name',
    stages: ['data'],
    price: 0,
    timeoutMs: 60_000,
  },
  // 3-5: a checkout that reserves stock, then charges through a third-party gateway.
  'pay-order': {
    id: 'pay-order',
    nameKey: 'traffic.pay-order.name',
    stages: ['compute', 'data', 'pay'],
    price: 0.25,
    timeoutMs: 1000,
    params: { declinedType: 'pay-declined' },
  },
  'pay-declined': {
    id: 'pay-declined',
    nameKey: 'traffic.pay-declined.name',
    stages: ['compute', 'data', 'pay'],
    price: 0,
    timeoutMs: 1000,
  },
  'saga-job': {
    id: 'saga-job',
    nameKey: 'traffic.saga-job.name',
    stages: ['data'],
    price: 0,
    timeoutMs: 60_000,
  },
};
