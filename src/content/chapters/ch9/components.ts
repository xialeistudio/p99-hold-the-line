import type { ComponentDef } from '../../../sim';

const c = (id: string) => ({ nameKey: `component.${id}.name`, descKey: `component.${id}.desc` });
const INF = 1e9;

const dbTiers = [
  { capacity: 300, queue: 300, cost: 250, upkeep: 3 },
  { capacity: 450, queue: 450, cost: 350, upkeep: 4.5 },
];

const proxy = {
  provides: [],
  tiers: [{ capacity: 2000, queue: 2000, cost: 120, upkeep: 1.5 }],
  serviceMs: 1,
  queueFactor: 0.1,
  maxIn: 6,
  maxOut: 8,
  healthCheckSec: 1,
  // Read/write splitting by role and distance, see src/sim/mechanics/georep.ts.
  params: { geo: 'proxy', windowSec: 1 },
} satisfies Partial<ComponentDef>;

/** Chapter 9 components. Which region a node belongs to depends on where it is placed. */
export const components: Record<string, ComponentDef> = {
  'geo-users': {
    id: 'geo-users',
    ...c('geo-users'),
    source: true,
    provides: [],
    tiers: [{ capacity: INF, queue: INF, cost: 0, upkeep: 0 }],
    serviceMs: 0,
    queueFactor: 0,
    maxIn: 0,
    maxOut: 1,
  },

  // ---- 9-1
  'geo-pop': {
    id: 'geo-pop',
    ...c('geo-pop'),
    provides: [],
    tiers: [{ capacity: 5000, queue: 5000, cost: 120, upkeep: 1.5, hitRatio: 0.95 }],
    serviceMs: 1,
    queueFactor: 0.1,
    maxIn: 2,
    // The origin's entry and an entry in its own region.
    maxOut: 2,
    params: { pop: 1 },
    config: [{ key: 'popMode', kind: 'select', options: ['static-only', 'full-site'], default: 'static-only' }],
  },

  // ---- 9-6
  'geo-cell-router': {
    id: 'geo-cell-router',
    ...c('geo-cell-router'),
    provides: [],
    tiers: [{ capacity: 3000, queue: 3000, cost: 0, upkeep: 0.5 }],
    serviceMs: 1,
    queueFactor: 0.1,
    maxIn: 2,
    maxOut: 8,
    params: { cellRouter: 1 },
    config: [{ key: 'cellRouting', kind: 'select', options: ['nearest', 'home'], default: 'nearest' }],
  },
  // App and data in one box. Two small cells cost more than one big one: the price of a smaller blast radius.
  'geo-cell': {
    id: 'geo-cell',
    ...c('geo-cell'),
    provides: ['cell'],
    tiers: [
      { capacity: 150, queue: 150, cost: 200, upkeep: 2.5 },
      { capacity: 300, queue: 300, cost: 160, upkeep: 4.5 },
      { capacity: 600, queue: 600, cost: 450, upkeep: 8.5 },
    ],
    serviceMs: 25,
    queueFactor: 0.3,
    maxIn: 3,
    maxOut: 0,
    params: { geoCell: 1 },
  },
  'geo-monolith': {
    id: 'geo-monolith',
    ...c('geo-monolith'),
    provides: ['cell'],
    tiers: [{ capacity: 900, queue: 900, cost: 0, upkeep: 12 }],
    serviceMs: 25,
    queueFactor: 0.3,
    maxIn: 3,
    maxOut: 0,
    params: { geoCell: 1 },
  },

  // ---- replication group (9-2 to 9-5)
  'geo-proxy': {
    id: 'geo-proxy',
    ...c('geo-proxy'),
    ...proxy,
    config: [{ key: 'geoReads', kind: 'select', options: ['leader', 'local', 'window-pin', 'session-token'], default: 'leader' }],
  },
  // No setting to get wrong: behaves like `session-token`.
  'geo-proxy-basic': { id: 'geo-proxy-basic', ...c('geo-proxy-basic'), ...proxy },
  // 9-4: one policy per kind of write for the time the leader cannot be reached.
  'geo-proxy-cap': {
    id: 'geo-proxy-cap',
    ...c('geo-proxy-cap'),
    ...proxy,
    config: [
      { key: 'partitionCart', kind: 'select', options: ['reject', 'accept', 'pending'], default: 'reject' },
      { key: 'partitionCheckout', kind: 'select', options: ['reject', 'accept', 'pending'], default: 'reject' },
    ],
  },
  'geo-pending': {
    id: 'geo-pending',
    ...c('geo-pending'),
    provides: [],
    tiers: [{ capacity: 400, queue: 400, cost: 120, upkeep: 1.5 }],
    serviceMs: 2,
    queueFactor: 0.2,
    maxIn: 2,
    maxOut: 0,
    params: { geo: 'pending' },
  },
  'geo-db': {
    id: 'geo-db',
    ...c('geo-db'),
    provides: ['data'],
    // Same size and price as the chapter 6 data center database.
    tiers: dbTiers,
    serviceMs: 5,
    queueFactor: 0.8,
    maxIn: 6,
    maxOut: 4,
    params: { geo: 'db', lagSec: 0.3 },
  },
  // 9-7: one size more, enough to take over the writes of a lost region.
  'geo-db-l': {
    id: 'geo-db-l',
    ...c('geo-db-l'),
    provides: ['data'],
    tiers: [...dbTiers, { capacity: 700, queue: 700, cost: 450, upkeep: 7 }],
    serviceMs: 5,
    queueFactor: 0.8,
    maxIn: 6,
    maxOut: 4,
    params: { geo: 'db', lagSec: 0.3 },
  },
  // Votes on commits and elections, but holds no full copy: no reads, never a leader.
  'geo-witness': {
    id: 'geo-witness',
    ...c('geo-witness'),
    provides: [],
    tiers: [{ capacity: 1000, queue: 1000, cost: 80, upkeep: 0.5 }],
    serviceMs: 1,
    queueFactor: 0,
    maxIn: 4,
    maxOut: 0,
    params: { geo: 'witness' },
  },
  'geo-group-ha': {
    id: 'geo-group-ha',
    ...c('geo-group-ha'),
    provides: [],
    tiers: [{ capacity: 1, queue: 0, cost: 0, upkeep: 0 }],
    serviceMs: 0,
    queueFactor: 0,
    maxIn: 0,
    maxOut: 0,
    params: { geo: 'group' },
    config: [
      { key: 'failoverMode', kind: 'select', options: ['auto-timeout', 'manual', 'lease-majority'], default: 'auto-timeout' },
      { key: 'leaseSec', kind: 'number', min: 1, max: 10, step: 0.5, default: 5 },
    ],
  },
  'geo-group': {
    id: 'geo-group',
    ...c('geo-group'),
    provides: [],
    tiers: [{ capacity: 1, queue: 0, cost: 0, upkeep: 0 }],
    serviceMs: 0,
    queueFactor: 0,
    maxIn: 0,
    maxOut: 0,
    params: { geo: 'group' },
    config: [{ key: 'commitMode', kind: 'select', options: ['async', 'semi-sync', 'sync-all', 'quorum'], default: 'async' }],
  },

  // ---- 9-7
  'geo-dns': {
    id: 'geo-dns',
    ...c('geo-dns'),
    provides: [],
    tiers: [{ capacity: 5000, queue: 5000, cost: 0, upkeep: 1 }],
    serviceMs: 1,
    queueFactor: 0,
    maxIn: 4,
    maxOut: 6,
    healthCheckSec: 3,
    params: { global: true, nearest: 1 },
  },
  'geo-asg': {
    id: 'geo-asg',
    ...c('geo-asg'),
    provides: ['compute'],
    tiers: [{ capacity: 0, queue: 0, cost: 150, upkeep: 0 }],
    // Runs hotter than the base group (75% instead of 50%): with 50% three regions would survive by accident.
    autoscale: { unitCapacity: 100, unitQueue: 100, unitUpkeep: 1, maxInstances: 14, defaultMin: 2, targetUtil: 0.75, warmupSec: 5, scaleInSec: 8 },
    config: [{ key: 'minInstances', kind: 'number', min: 1, max: 14, step: 1, default: 2, live: true }],
    serviceMs: 20,
    queueFactor: 0.5,
    maxIn: 4,
    maxOut: 2,
  },
};
