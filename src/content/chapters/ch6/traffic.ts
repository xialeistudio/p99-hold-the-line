import type { TrafficTypeDef } from '../../../sim';

const n = (id: string) => ({ id, nameKey: `traffic.${id}.name` });

/**
 * Chapter 6 traffic. `params` drive the mechanics: op (read | write), fresh (reads the user's own
 * just-written data), by (attribute a read is keyed on), class (dedicated-node routing),
 * skew (share of requests belonging to one huge tenant), cacheable, idCollide, ampPush/ampPull/ampHybrid.
 */
export const traffic: Record<string, TrafficTypeDef> = {
  'shop-read': { ...n('shop-read'), stages: ['compute', 'data'], price: 0.06, timeoutMs: 1000, params: { op: 'read' } },
  'order-submit': { ...n('order-submit'), stages: ['compute', 'data'], price: 0.12, timeoutMs: 1000, params: { op: 'write', idCollide: 0.12 } },
  'order-confirm': {
    ...n('order-confirm'),
    stages: ['compute', 'data'],
    price: 0.06,
    timeoutMs: 1000,
    // The confirmation page loads ~200 ms after the order was submitted.
    params: { op: 'read', fresh: 1, freshAfterSec: 0.2 },
  },
  'orders-by-user': { ...n('orders-by-user'), stages: ['compute', 'data'], price: 0.06, timeoutMs: 1000, params: { op: 'read', by: 'user-id' } },
  'order-lookup': {
    ...n('order-lookup'),
    stages: ['compute', 'data'],
    price: 0.08,
    timeoutMs: 1000,
    params: { op: 'read', by: 'order-id', class: 'lookup' },
  },
  'cdc-event': { ...n('cdc-event'), stages: ['index'], price: 0, timeoutMs: 20000, params: { op: 'write' } },
  'seller-write': {
    ...n('seller-write'),
    stages: ['compute', 'data'],
    price: 0.12,
    timeoutMs: 1000,
    params: { op: 'write', skew: 0.5, idCollide: 0.12 },
  },
  'seller-read': {
    ...n('seller-read'),
    stages: ['compute', 'data'],
    price: 0.06,
    timeoutMs: 1000,
    params: { op: 'read', by: 'user-id', skew: 0.5, cacheable: 0.85 },
  },
  'order-view': { ...n('order-view'), stages: ['compute', 'data'], price: 0.06, timeoutMs: 1000, params: { op: 'read' } },
  'order-place': { ...n('order-place'), stages: ['compute', 'data'], price: 0.12, timeoutMs: 1000, params: { op: 'write' } },
  'history-read': {
    ...n('history-read'),
    stages: ['compute', 'data'],
    price: 0.1,
    timeoutMs: 3000,
    params: { op: 'read', class: 'cold' },
  },
  'feed-read': {
    ...n('feed-read'),
    stages: ['compute', 'feed'],
    price: 0.05,
    timeoutMs: 1000,
    // push: one inbox read; pull: merge ~40 followees' posts; hybrid: inbox + ~3 celebrity timelines.
    params: { op: 'read', ampPush: 1, ampPull: 40, ampHybrid: 4, cacheable: 0.9 },
  },
  post: {
    ...n('post'),
    stages: ['compute'],
    price: 0.05,
    timeoutMs: 1000,
    // Write fan-out: an ordinary user has ~40 followers, written into their inboxes in the background.
    params: { op: 'write', ampPush: 40, ampPull: 1, ampHybrid: 40 },
  },
  'celeb-post': {
    ...n('celeb-post'),
    stages: ['compute'],
    price: 0.05,
    timeoutMs: 1000,
    params: { op: 'write', ampPush: 3000, ampPull: 1, ampHybrid: 1 },
  },
  'fanout-write': { ...n('fanout-write'), stages: ['feed'], price: 0, timeoutMs: 20000, params: { op: 'write' } },
};
