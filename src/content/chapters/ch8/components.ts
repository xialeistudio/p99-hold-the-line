import type { ComponentDef, ComponentTier, ConfigField, Scalar } from '../../../sim';

// Chapter 8 components. Mechanics: src/sim/mechanics/{identity,threat,tenancy,shuffleshard}.ts

const verifyField: ConfigField = { key: 'verifyMode', kind: 'select', options: ['off', 'introspect', 'introspect-cached', 'signed'], default: 'off' };
const ttlField: ConfigField = { key: 'tokenTtlSec', kind: 'number', min: 2, max: 30, step: 1, default: 20, unit: 's' };
const limitField = (value: number): ConfigField => ({ key: 'limitQps', kind: 'number', min: 100, max: 2000, step: 50, default: value, unit: 'QPS', live: true });

type Extra = Partial<ComponentDef> & { params?: Record<string, Scalar> };

function component(id: string, tiers: ComponentTier[], serviceMs: number, rest: Extra): ComponentDef {
  return {
    id,
    nameKey: `component.${id}.name`,
    descKey: `component.${id}.desc`,
    provides: [],
    tiers,
    serviceMs,
    queueFactor: 0.1,
    maxIn: 4,
    maxOut: 2,
    ...rest,
  };
}

/** One size; the queue holds a second of work. */
const tier = (capacity: number, cost: number, upkeep: number): ComponentTier => ({ capacity, queue: capacity, cost, upkeep });

/** Pure forwarder at the entry. */
const forwarder = (id: string, capacity: number, cost: number, upkeep: number, serviceMs: number, rest: Extra = {}) => component(id, [tier(capacity, cost, upkeep)], serviceMs, rest);

/** A service that does one stage of the work. */
const service = (id: string, stage: string, tiers: ComponentTier[], serviceMs: number, rest: Extra = {}) => component(id, tiers, serviceMs, { provides: [stage], queueFactor: 0.5, maxOut: 3, ...rest });

export const components: Record<string, ComponentDef> = {
  // 8-1: identity.
  'id-gateway': forwarder('id-gateway', 2000, 0, 1.5, 1, { config: [verifyField] }),
  'id-order': service('id-order', 'compute', [tier(1600, 0, 3)], 20, { config: [verifyField] }),
  'id-ledger': service('id-ledger', 'ledger', [tier(1600, 0, 3)], 10, { config: [verifyField] }),
  'auth-svc': service('auth-svc', 'auth', [tier(600, 0, 2), tier(1200, 250, 4), tier(2400, 350, 8)], 2, {
    maxOut: 0,
    config: [ttlField],
    params: { authSvc: true, liveCapacity: true },
  }),

  // 8-2: bots. The risk gate is reused in 8-5.
  'ip-limiter': forwarder('ip-limiter', 3000, 80, 0.5, 1, {
    config: [{ key: 'ipLimitLevel', kind: 'select', options: ['loose', 'strict'], default: 'loose' }],
    params: { ipLimiter: true },
  }),
  'risk-gate': forwarder('risk-gate', 3000, 250, 2, 2, {
    config: [
      { key: 'riskThreshold', kind: 'number', min: 10, max: 90, step: 10, default: 50 },
      { key: 'riskAction', kind: 'select', options: ['block', 'challenge'], default: 'block' },
    ],
    params: { riskGate: true },
  }),
  'drop-app': service('drop-app', 'compute', [tier(1500, 0, 3)], 20),
  'drop-stock': service('drop-stock', 'stock', [tier(1200, 0, 3)], 10, {
    maxOut: 0,
    config: [{ key: 'purchaseLimit', kind: 'toggle', default: false }],
    params: { purchaseLimitMs: 5 },
  }),

  // 8-3: tenants.
  // One way out: as a load balancer over several stacks it would replace fairness with capacity.
  'quota-gate': forwarder('quota-gate', 3000, 150, 1.5, 1, {
    maxOut: 1,
    // The limit comes first: among equally good fixes the loss advice names the earlier field, and a
    // player who already shares fairly needs a limit that fits, not a fixed quota.
    config: [limitField(2000), { key: 'quotaMode', kind: 'select', options: ['global', 'hard', 'fair-share'], default: 'global' }],
    params: { quotaGate: true },
  }),
  // One database per app stack: more databases only help together with routing.
  'tenant-app': service('tenant-app', 'compute', [tier(1500, 150, 2)], 20, { maxOut: 1 }),
  'tenant-db': service('tenant-db', 'data', [tier(700, 250, 4), tier(1000, 350, 7)], 5, { queueFactor: 0.8, maxIn: 8, maxOut: 0 }),
  'tenant-router': forwarder('tenant-router', 3000, 100, 1, 1, { params: { tenantRouter: true } }),

  // 8-4: customers sharing a worker pool.
  'shard-assigner': forwarder('shard-assigner', 3000, 0, 1.5, 1, {
    maxOut: 12,
    config: [
      { key: 'isolation', kind: 'select', options: ['none', 'fixed', 'shuffle'], default: 'none' },
      { key: 'shardSize', kind: 'number', min: 2, max: 3, step: 1, default: 2 },
      { key: 'shardFailover', kind: 'toggle', default: false },
    ],
    params: { shardAssigner: true, clients: 28, failoverMs: 20 },
  }),
  'tenant-worker': service('tenant-worker', 'compute', [tier(140, 120, 1.5), tier(200, 100, 2.5)], 20, { maxOut: 0, params: { shardWorker: true } }),

  // 8-5: layered defence.
  'edge-shield': forwarder('edge-shield', 50000, 250, 4, 1, { params: { scrubber: true } }),
  'search-svc': service('search-svc', 'search', [tier(200, 0, 4), tier(400, 300, 7)], 40, { maxIn: 8, maxOut: 0 }),
};
