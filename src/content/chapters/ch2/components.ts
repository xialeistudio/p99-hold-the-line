import type { ComponentDef, ConfigField, ComponentTier } from '../../../sim';

// Chapter 2 components. The base `server` is untouched: stability needs services with a worker
// pool (Little's Law), so chapter 2 has its own app service with `workers` per size.
// Mechanics: src/sim/mechanics/{workers,calls,retry,dependency,shed,flash}.ts

const timeoutField: ConfigField = { key: 'timeoutMs', kind: 'number', min: 50, max: 10000, step: 50, default: 10000, unit: 'ms' };
const propagateField: ConfigField = { key: 'propagateDeadline', kind: 'toggle', default: false };
const retriesField: ConfigField = { key: 'retries', kind: 'number', min: 0, max: 5, step: 1, default: 0 };
const retryBudgetField: ConfigField = { key: 'retryBudget', kind: 'toggle', default: false };
const breakerField: ConfigField = { key: 'breaker', kind: 'toggle', default: false };
const fallbackField: ConfigField = { key: 'fallback', kind: 'toggle', default: false };
const bulkheadField: ConfigField = { key: 'bulkhead', kind: 'toggle', default: false };
const bulkheadPctField: ConfigField = { key: 'bulkheadPct', kind: 'number', min: 10, max: 60, step: 5, default: 25, unit: '%' };
const limitField: ConfigField = { key: 'limitQps', kind: 'number', min: 100, max: 2000, step: 50, default: 2000, unit: 'QPS', live: true };
const priorityField: ConfigField = { key: 'priority', kind: 'toggle', default: false, live: true };
const ttlJitterField: ConfigField = { key: 'ttlJitter', kind: 'toggle', default: false };
const singleFlightField: ConfigField = { key: 'singleFlight', kind: 'toggle', default: false };
const negativeCacheField: ConfigField = { key: 'negativeCache', kind: 'toggle', default: false };
const degradeField: ConfigField = { key: 'degrade', kind: 'toggle', default: false, live: true };

/** App service sizes: capacity (QPS) and the worker pool grow together. */
const SVC_TIERS: ComponentTier[] = [
  { capacity: 400, queue: 150, cost: 150, upkeep: 2, params: { workers: 24 } },
  { capacity: 800, queue: 300, cost: 200, upkeep: 4, params: { workers: 48 } },
  { capacity: 1600, queue: 600, cost: 400, upkeep: 8, params: { workers: 96 } },
];

function appService(id: string, config: ConfigField[], extra: Record<string, number | boolean> = {}): ComponentDef {
  return {
    id,
    nameKey: `component.${id}.name`,
    descKey: `component.${id}.desc`,
    provides: ['compute'],
    tiers: SVC_TIERS,
    serviceMs: 20,
    queueFactor: 0.5,
    maxIn: 4,
    maxOut: 3,
    config,
    params: { caller: true, collapse: 0.6, ...extra },
  };
}

function dependency(id: string, stage: string, o: { serviceMs: number; capacity: number; queue: number; workers: number; collapse?: number }): ComponentDef {
  return {
    id,
    nameKey: `component.${id}.name`,
    descKey: `component.${id}.desc`,
    provides: [stage],
    tiers: [{ capacity: o.capacity, queue: o.queue, cost: 0, upkeep: 0 }],
    serviceMs: o.serviceMs,
    queueFactor: 0.5,
    maxIn: 4,
    maxOut: 0,
    params: { workers: o.workers, ...(o.collapse ? { collapse: o.collapse } : {}) },
  };
}

export const components: Record<string, ComponentDef> = {
  // 2-1: timeouts and deadline propagation.
  svc: appService('svc', [timeoutField, propagateField]),
  // 2-2: retries.
  'svc-retry': appService('svc-retry', [timeoutField, retriesField, retryBudgetField], { collapse: 0 }),
  // 2-3: circuit breaker and fallback.
  'svc-cb': appService('svc-cb', [timeoutField, breakerField, fallbackField]),
  // 2-4: bulkhead (separate worker pools).
  'svc-pool': appService('svc-pool', [bulkheadField, bulkheadPctField]),
  // 2-5: degradation switch (limiter is a separate component).
  'svc-shed': appService('svc-shed', [degradeField]),

  // 2-5: admission control in front of the service.
  limiter: {
    id: 'limiter',
    nameKey: 'component.limiter.name',
    descKey: 'component.limiter.desc',
    provides: [],
    tiers: [{ capacity: 3000, queue: 3000, cost: 100, upkeep: 1 }],
    serviceMs: 1,
    queueFactor: 0.1,
    maxIn: 2,
    maxOut: 2,
    config: [limitField, priorityField],
    params: { limiter: true },
  },

  // 2-6: a funnel in front of the hot row: admits only what the row can take.
  funnel: {
    id: 'funnel',
    nameKey: 'component.funnel.name',
    descKey: 'component.funnel.desc',
    provides: [],
    tiers: [{ capacity: 3000, queue: 3000, cost: 100, upkeep: 1 }],
    serviceMs: 1,
    queueFactor: 0.1,
    maxIn: 2,
    maxOut: 1,
    config: [{ ...limitField, default: 1000 }],
    params: { limiter: true, onlyStage: 'stock' },
  },
  // 2-6: cache with explicit failure modes (breakdown, avalanche, penetration).
  'kv-cache': {
    id: 'kv-cache',
    nameKey: 'component.kv-cache.name',
    descKey: 'component.kv-cache.desc',
    provides: [],
    tiers: [{ capacity: 5000, queue: 5000, cost: 150, upkeep: 1.5, hitRatio: 0.95 }],
    serviceMs: 0.5,
    queueFactor: 0.1,
    maxIn: 4,
    maxOut: 1,
    config: [ttlJitterField, singleFlightField, negativeCacheField],
    params: { kv: true, cacheStage: 'data' },
  },

  // Dependencies (prebuilt by the levels).
  'recs-svc': dependency('recs-svc', 'recs', { serviceMs: 30, capacity: 300, queue: 80, workers: 12 }),
  // A scaled-out recommendation cluster (2-5): more capacity, still a fixed ceiling.
  'recs-cluster': dependency('recs-cluster', 'recs', { serviceMs: 30, capacity: 450, queue: 120, workers: 18 }),
  // The hot row: one product's stock, updated under a row lock, so capacity is low and does not scale out.
  'stock-svc': dependency('stock-svc', 'stock', { serviceMs: 20, capacity: 150, queue: 40, workers: 6, collapse: 1 }),
  'inventory-svc': dependency('inventory-svc', 'inventory', { serviceMs: 25, capacity: 300, queue: 90, workers: 9, collapse: 4 }),
  'report-db': dependency('report-db', 'report', { serviceMs: 200, capacity: 200, queue: 60, workers: 8 }),
};
