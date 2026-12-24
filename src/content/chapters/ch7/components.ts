import type { ComponentDef, ComponentTier, ConfigField } from '../../../sim';

const c = (id: string) => ({ nameKey: `component.${id}.name`, descKey: `component.${id}.desc` });
const BACKLOG = 20000;

// ---- stream jobs: one engine, one price list; each level opens the settings it teaches.

const JOB_TIERS: ComponentTier[] = [
  { capacity: 400, queue: BACKLOG, cost: 150, upkeep: 2.5 },
  { capacity: 800, queue: BACKLOG, cost: 150, upkeep: 5 },
  { capacity: 1600, queue: BACKLOG, cost: 260, upkeep: 10 },
];
const windowSec: ConfigField = { key: 'windowSec', kind: 'select', options: ['1', '2', '5', '10'], default: '10' };
const watermarkDelaySec: ConfigField = { key: 'watermarkDelaySec', kind: 'number', min: 0, max: 20, step: 1, default: 0, unit: 's' };
const checkpointSec: ConfigField = { key: 'checkpointSec', kind: 'number', min: 0, max: 30, step: 1, default: 0, unit: 's' };
const sinkMode: ConfigField = { key: 'sinkMode', kind: 'select', options: ['append', 'idempotent', 'transactional'], default: 'append' };

const streamJob = (id: string, config: ConfigField[], params: ComponentDef['params']): ComponentDef => ({
  id,
  ...c(id),
  provides: ['agg'],
  tiers: JOB_TIERS,
  serviceMs: 2,
  queueFactor: 0.3,
  maxIn: 1,
  maxOut: 1,
  config,
  // Settings a level does not open are fixed here.
  params: { streamJob: 1, liveCapacity: true, ...params },
});

/** Chapter 7 components. Behaviour is driven by `params` (see src/sim/mechanics/stream.ts and friends). */
export const components: Record<string, ComponentDef> = {
  'event-source': {
    id: 'event-source',
    ...c('event-source'),
    source: true,
    provides: [],
    tiers: [{ capacity: 1e9, queue: 1e9, cost: 0, upkeep: 0 }],
    serviceMs: 0,
    queueFactor: 0,
    maxIn: 0,
    maxOut: 1,
  },
  'event-log': {
    id: 'event-log',
    ...c('event-log'),
    provides: [],
    tiers: [{ capacity: 5000, queue: BACKLOG, cost: 150, upkeep: 1.5 }],
    serviceMs: 2,
    queueFactor: 0.3,
    maxIn: 4,
    // One consumer: two jobs would each see half of every window.
    maxOut: 1,
    params: { eventLog: 1, cdcSink: 1, lagSec: 0.1 },
  },
  'result-store': {
    id: 'result-store',
    ...c('result-store'),
    provides: ['data'],
    tiers: [
      { capacity: 800, queue: BACKLOG, cost: 120, upkeep: 1.5 },
      { capacity: 1600, queue: BACKLOG, cost: 120, upkeep: 3 },
    ],
    serviceMs: 1,
    queueFactor: 0.3,
    maxIn: 8,
    maxOut: 0,
    params: { resultStore: 1, serves: 'board' },
  },

  // 7-1: choose the window.
  'stream-window': streamJob('stream-window', [windowSec], { timeSemantics: 'processing', sinkMode: 'idempotent' }),
  // 7-2: choose the clock and how long to wait for late events.
  'stream-event': streamJob(
    'stream-event',
    [{ key: 'timeSemantics', kind: 'select', options: ['processing', 'event'], default: 'processing' }, watermarkDelaySec, { key: 'allowedLatenessSec', kind: 'number', min: 0, max: 30, step: 1, default: 0, unit: 's' }],
    { windowSec: 2, sinkMode: 'idempotent' },
  ),
  // 7-3: choose how to survive a crash.
  'stream-ckpt': streamJob('stream-ckpt', [checkpointSec, sinkMode], { windowSec: 2, timeSemantics: 'event', watermarkDelaySec: 2 }),

  // ---- 7-4 online services and batch jobs on the same machines
  'shared-pool': {
    id: 'shared-pool',
    ...c('shared-pool'),
    provides: ['compute'],
    tiers: [
      { capacity: 400, queue: 400, cost: 200, upkeep: 4 },
      { capacity: 800, queue: 800, cost: 260, upkeep: 8 },
      { capacity: 1600, queue: 1600, cost: 500, upkeep: 16 },
    ],
    serviceMs: 20,
    queueFactor: 0.5,
    maxIn: 4,
    maxOut: 2,
    params: { colocate: 1, liveCapacity: true },
    config: [
      { key: 'batchPolicy', kind: 'select', options: ['none', 'quota', 'priority'], default: 'none' },
      { key: 'batchQuotaPct', kind: 'number', min: 10, max: 60, step: 5, default: 30, unit: '%' },
    ],
  },
  'batch-pool': {
    id: 'batch-pool',
    ...c('batch-pool'),
    provides: [],
    // Per unit of work dearer than idle time on the shared cluster, which is already paid for.
    tiers: [{ capacity: 300, queue: 0, cost: 180, upkeep: 3.5 }],
    serviceMs: 0,
    queueFactor: 0,
    maxIn: 0,
    maxOut: 0,
    params: { batchPool: 1 },
  },
  'batch-scheduler': {
    id: 'batch-scheduler',
    ...c('batch-scheduler'),
    provides: [],
    tiers: [{ capacity: 1, queue: 0, cost: 0, upkeep: 0 }],
    serviceMs: 0,
    queueFactor: 0,
    maxIn: 0,
    maxOut: 0,
    params: { batchScheduler: 1 },
  },

  // ---- 7-5 real-time risk
  'risk-engine': {
    id: 'risk-engine',
    ...c('risk-engine'),
    provides: ['risk'],
    tiers: [
      { capacity: 400, queue: 400, cost: 200, upkeep: 3 },
      { capacity: 800, queue: 800, cost: 200, upkeep: 6 },
    ],
    serviceMs: 10,
    queueFactor: 0.5,
    maxIn: 4,
    maxOut: 3,
    params: { riskEngine: 1, lookupTimeoutMs: 50 },
    config: [{ key: 'staleFeaturePolicy', kind: 'select', options: ['allow', 'challenge'], default: 'allow' }],
  },
  // Everything learned so far, with a different answer.
  'stream-risk': streamJob('stream-risk', [windowSec, watermarkDelaySec, checkpointSec, sinkMode], { timeSemantics: 'event' }),
};
