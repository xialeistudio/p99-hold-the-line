import type { TrafficTypeDef } from '../../../sim';

export const traffic: Record<string, TrafficTypeDef> = {
  // Product page: app service, then the recommendation service.
  // Browsing is low priority and its recommendations are optional (see load shedding, 2-5).
  page: { id: 'page', nameKey: 'traffic.page.name', stages: ['compute', 'recs'], price: 0.06, timeoutMs: 1000, params: { low: true, optionalStage: 'recs' } },
  // Checkout: app service, then the inventory service.
  'checkout-call': { id: 'checkout-call', nameKey: 'traffic.checkout-call.name', stages: ['compute', 'inventory'], price: 0.08, timeoutMs: 1000 },
  // Order: app service, then the orders database (base `db`).
  'order-call': { id: 'order-call', nameKey: 'traffic.order-call.name', stages: ['compute', 'data'], price: 0.1, timeoutMs: 1000 },
  // Report: slow analytical query on the reporting database; flagged bulk so a bulkhead can isolate it.
  report: { id: 'report', nameKey: 'traffic.report.name', stages: ['compute', 'report'], price: 0.05, timeoutMs: 3000, params: { bulk: true } },
  // 2-6 flash sale. Product page reads: one very hot key, served from the cache.
  view: { id: 'view', nameKey: 'traffic.view.name', stages: ['compute', 'data'], price: 0.04, timeoutMs: 1000, params: { cacheKey: 'hot' } },
  // Lookups for ids that do not exist (scrapers, scanners): they can never hit the cache.
  probe: { id: 'probe', nameKey: 'traffic.probe.name', stages: ['compute', 'data'], price: 0, timeoutMs: 1000, params: { cacheKey: 'absent' } },
  // Purchase: decrement the stock of the single hot item.
  buy: { id: 'buy', nameKey: 'traffic.buy.name', stages: ['compute', 'stock'], price: 0.5, timeoutMs: 1000 },
};
