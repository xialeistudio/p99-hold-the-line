import type { TrafficTypeDef } from '../../../sim';

const n = (id: string) => ({ id, nameKey: `traffic.${id}.name` });
// Long enough that a request which crosses regions shows up as slow, not as a timeout.
const timeoutMs = 2000;

/**
 * Chapter 9 traffic. `params`: edgeCacheable (fraction a point of presence may cache), dbTrips (serial
 * database queries, each a round trip), op (read | write), fresh / freshAfterSec (reads the user's own
 * write that many seconds later), mergeable (writes both sides of a partition can accept and merge) / invariant (writes that
 * must not happen twice, like selling the last item), low (a rate limiter may shed it first).
 */
export const traffic: Record<string, TrafficTypeDef> = {
  'geo-static': { ...n('geo-static'), stages: ['compute'], price: 0.03, timeoutMs, params: { edgeCacheable: 1 } },
  'geo-api': { ...n('geo-api'), stages: ['compute'], price: 0.06, timeoutMs, params: { edgeCacheable: 0 } },
  'geo-browse': { ...n('geo-browse'), stages: ['compute', 'data'], price: 0.06, timeoutMs, params: { op: 'read', dbTrips: 3, low: true } },
  'geo-view': { ...n('geo-view'), stages: ['compute', 'data'], price: 0.06, timeoutMs, params: { op: 'read' } },
  'geo-order': { ...n('geo-order'), stages: ['compute', 'data'], price: 0.12, timeoutMs, params: { op: 'write' } },
  'geo-cart': { ...n('geo-cart'), stages: ['compute', 'data'], price: 0.05, timeoutMs, params: { op: 'write', mergeable: 1 } },
  'geo-checkout': { ...n('geo-checkout'), stages: ['compute', 'data'], price: 0.12, timeoutMs, params: { op: 'write', invariant: 1 } },
  'geo-cell-order': { ...n('geo-cell-order'), stages: ['cell'], price: 0.1, timeoutMs, params: { op: 'write' } },
  // The confirmation page loads right after the order, the order list a moment later.
  'geo-confirm': { ...n('geo-confirm'), stages: ['compute', 'data'], price: 0.06, timeoutMs, params: { op: 'read', fresh: 1, freshAfterSec: 0.2 } },
  'geo-my-orders': { ...n('geo-my-orders'), stages: ['compute', 'data'], price: 0.06, timeoutMs, params: { op: 'read', fresh: 1, freshAfterSec: 2, dbTrips: 3 } },
};
