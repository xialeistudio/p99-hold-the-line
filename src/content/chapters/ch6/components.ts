import type { ComponentDef } from '../../../sim';

const c = (id: string) => ({ nameKey: `component.${id}.name`, descKey: `component.${id}.desc` });

/** Chapter 6 components. Behaviour is driven by `params` (see src/sim/mechanics/*.ts). */
export const components: Record<string, ComponentDef> = {
  // ---- 6-1 read replicas
  'db-proxy': {
    id: 'db-proxy',
    ...c('db-proxy'),
    provides: [],
    tiers: [{ capacity: 2000, queue: 2000, cost: 120, upkeep: 1.5 }],
    serviceMs: 1,
    queueFactor: 0.1,
    maxIn: 4,
    maxOut: 8,
    params: { rwSplit: 1 },
    config: [{ key: 'readConsistency', kind: 'select', options: ['eventual', 'read-your-writes'], default: 'eventual' }],
  },
  primary: {
    id: 'primary',
    ...c('primary'),
    provides: ['data'],
    // Same size and price curve as the base db: one primary only scales up so far.
    tiers: [
      { capacity: 300, queue: 300, cost: 250, upkeep: 3 },
      { capacity: 450, queue: 450, cost: 350, upkeep: 6 },
    ],
    serviceMs: 5,
    queueFactor: 0.8,
    maxIn: 4,
    maxOut: 2,
    params: { role: 'primary' },
  },
  replica: {
    id: 'replica',
    ...c('replica'),
    provides: ['data'],
    tiers: [
      { capacity: 300, queue: 300, cost: 180, upkeep: 2.5 },
      { capacity: 450, queue: 450, cost: 260, upkeep: 4.5 },
    ],
    serviceMs: 4,
    queueFactor: 0.8,
    maxIn: 4,
    maxOut: 0,
    // Asynchronous replication: a healthy replica trails the primary by a few hundred ms.
    params: { role: 'replica', lagSec: 0.4 },
  },

  // ---- 6-2 / 6-3 sharding
  'shard-router': {
    id: 'shard-router',
    ...c('shard-router'),
    provides: [],
    tiers: [{ capacity: 3000, queue: 3000, cost: 120, upkeep: 1.5 }],
    serviceMs: 1,
    queueFactor: 0.1,
    maxIn: 4,
    maxOut: 8,
    params: { router: 1 },
    config: [
      { key: 'shardKey', kind: 'select', options: ['created-at', 'user-id', 'order-id'], default: 'created-at' },
      { key: 'idScheme', kind: 'select', options: ['auto-increment', 'snowflake'], default: 'auto-increment' },
    ],
  },
  shard: {
    id: 'shard',
    ...c('shard'),
    provides: ['data'],
    tiers: [
      { capacity: 200, queue: 60, cost: 150, upkeep: 2 },
      { capacity: 320, queue: 100, cost: 170, upkeep: 3.5 },
      { capacity: 450, queue: 140, cost: 220, upkeep: 6 },
    ],
    serviceMs: 5,
    queueFactor: 0.8,
    maxIn: 4,
    maxOut: 1,
    params: { shard: 1, role: 'shard' },
  },
  'search-index': {
    id: 'search-index',
    ...c('search-index'),
    provides: ['data', 'index'],
    tiers: [
      { capacity: 400, queue: 400, cost: 200, upkeep: 3 },
      { capacity: 800, queue: 800, cost: 220, upkeep: 6 },
    ],
    serviceMs: 8,
    queueFactor: 0.6,
    maxIn: 8,
    maxOut: 0,
    // Fed asynchronously by change data capture: seconds behind the shards.
    params: { serves: 'lookup', cdcSink: 1, lagSec: 2 },
  },

  // ---- 6-4 hot shard
  'directory-router': {
    id: 'directory-router',
    ...c('directory-router'),
    provides: [],
    tiers: [{ capacity: 3000, queue: 3000, cost: 150, upkeep: 2 }],
    serviceMs: 1,
    queueFactor: 0.1,
    maxIn: 4,
    maxOut: 8,
    params: { router: 1 },
    config: [
      { key: 'shardKey', kind: 'select', options: ['user-id', 'order-id'], default: 'user-id' },
      { key: 'idScheme', kind: 'select', options: ['auto-increment', 'snowflake'], default: 'snowflake' },
      { key: 'hotTenants', kind: 'select', options: ['hash', 'dedicated', 'salted'], default: 'hash' },
    ],
  },
  'read-cache': {
    id: 'read-cache',
    ...c('read-cache'),
    provides: [],
    // Caches only reads, and only the part of them a traffic type declares cacheable.
    tiers: [
      { capacity: 30000, queue: 30000, cost: 120, upkeep: 1, hitRatio: 0.9 },
      { capacity: 30000, queue: 30000, cost: 120, upkeep: 2, hitRatio: 0.97 },
    ],
    serviceMs: 0.5,
    queueFactor: 0.1,
    maxIn: 4,
    maxOut: 1,
    params: { readCache: 1 },
  },

  // ---- 6-5 tiering
  'order-db': {
    id: 'order-db',
    ...c('order-db'),
    provides: ['data'],
    // Ten years of orders on provisioned storage and IOPS: expensive to keep online.
    tiers: [
      { capacity: 500, queue: 500, cost: 0, upkeep: 24 },
      { capacity: 700, queue: 700, cost: 250, upkeep: 30 },
    ],
    serviceMs: 5,
    queueFactor: 0.8,
    maxIn: 4,
    maxOut: 0,
    params: { retention: 1, recentUpkeepFactor: 0.2 },
    config: [{ key: 'retention', kind: 'select', options: ['all', 'recent'], default: 'all' }],
  },
  'object-archive': {
    id: 'object-archive',
    ...c('object-archive'),
    provides: ['data'],
    // Object storage behind a query layer: cheap to keep, ~100x slower than the online database.
    tiers: [
      { capacity: 120, queue: 400, cost: 80, upkeep: 1 },
      { capacity: 240, queue: 800, cost: 80, upkeep: 2 },
    ],
    serviceMs: 150,
    queueFactor: 1.2,
    maxIn: 4,
    maxOut: 0,
    params: { serves: 'cold' },
  },

  // ---- 6-6 feed
  'feed-service': {
    id: 'feed-service',
    ...c('feed-service'),
    provides: ['compute'],
    tiers: [
      { capacity: 400, queue: 400, cost: 120, upkeep: 2 },
      { capacity: 800, queue: 800, cost: 150, upkeep: 4 },
    ],
    serviceMs: 15,
    queueFactor: 0.5,
    maxIn: 4,
    maxOut: 1,
    params: { feedService: 1 },
    config: [{ key: 'fanout', kind: 'select', options: ['push', 'pull', 'hybrid'], default: 'push' }],
  },
  'feed-store': {
    id: 'feed-store',
    ...c('feed-store'),
    provides: ['feed'],
    // In-memory timeline store: capacity counts store operations, not user requests.
    tiers: [
      { capacity: 3500, queue: 3500, cost: 150, upkeep: 4 },
      { capacity: 7000, queue: 7000, cost: 200, upkeep: 8 },
      { capacity: 14000, queue: 14000, cost: 350, upkeep: 16 },
    ],
    serviceMs: 1,
    queueFactor: 0.3,
    maxIn: 4,
    maxOut: 0,
    params: { feedStore: 1 },
  },

  // ---- 6-X failover
  gslb: {
    id: 'gslb',
    ...c('gslb'),
    provides: [],
    tiers: [{ capacity: 3000, queue: 3000, cost: 0, upkeep: 1 }],
    serviceMs: 1,
    queueFactor: 0.1,
    maxIn: 2,
    maxOut: 4,
    healthCheckSec: 3,
    params: { gslb: 1 },
    config: [{ key: 'dcRouting', kind: 'select', options: ['primary-backup', 'active-active', 'dc-b-only'], default: 'primary-backup', live: true }],
  },
  'dc-app': {
    id: 'dc-app',
    ...c('dc-app'),
    provides: ['compute'],
    tiers: [
      { capacity: 100, queue: 100, cost: 100, upkeep: 0.5 },
      { capacity: 200, queue: 200, cost: 120, upkeep: 1 },
      { capacity: 400, queue: 400, cost: 260, upkeep: 2 },
    ],
    serviceMs: 20,
    queueFactor: 0.5,
    maxIn: 4,
    maxOut: 2,
    // A standby that never took traffic is cold: caches empty, pools unconnected.
    params: { warmupSec: 10 },
  },
  'dc-db': {
    id: 'dc-db',
    ...c('dc-db'),
    provides: ['data'],
    tiers: [
      { capacity: 300, queue: 300, cost: 250, upkeep: 3 },
      { capacity: 450, queue: 450, cost: 350, upkeep: 4.5 },
    ],
    serviceMs: 5,
    queueFactor: 0.8,
    maxIn: 4,
    maxOut: 0,
    // Async cross-site replication trails by about a second; sync pays a cross-site round trip.
    params: { dcDb: 1, asyncLagSec: 1, syncMs: 15 },
    config: [{ key: 'replication', kind: 'select', options: ['async', 'sync'], default: 'async' }],
  },
};
