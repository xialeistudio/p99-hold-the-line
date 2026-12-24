import type { ComponentDef, ConfigField } from '../../../sim';

const text = (id: string) => ({ nameKey: `component.${id}.name`, descKey: `component.${id}.desc` });

/**
 * Chapter 10 components. A GPU node is one 8-GPU server running 8 independent copies of the model.
 * `tiers[].capacity` is only the figure in the build palette (default batch size, typical prompts);
 * the real capacity comes from the batch model in src/sim/mechanics/inference.ts.
 * Prices are compressed: a real 8-GPU server costs ~40-140x a small CPU server, here it is ~5x
 * (said on the gpu-queue card).
 */
const LARGE = { gpus: 8, stepMs: 20, stepBeta: 0.03, prefillMs: 0.2, kvTokens: 20000, modelTier: 'large', liveCapacity: true };
const SMALL = { gpus: 8, stepMs: 8, stepBeta: 0.02, prefillMs: 0.05, kvTokens: 20000, modelTier: 'small', liveCapacity: true };

const gpu = { provides: ['infer'], serviceMs: 1000, queueFactor: 1, maxIn: 8, maxOut: 0 };
const queuePolicy: ConfigField = { key: 'queuePolicy', kind: 'select', options: ['fifo', 'priority'], default: 'fifo', live: true };
const maxBatch = (dflt: number): ConfigField => ({ key: 'maxBatch', kind: 'number', min: 1, max: 64, step: 1, default: dflt });

export const components: Record<string, ComponentDef> = {
  // ---- 10-1: one request per GPU at a time
  'gpu-fixed': {
    id: 'gpu-fixed',
    ...text('gpu-fixed'),
    ...gpu,
    tiers: [{ capacity: 3.8, queue: 400, cost: 500, upkeep: 4 }],
    params: { ...LARGE, maxBatch: 1, batching: 'off' },
    config: [queuePolicy],
  },
  'gpu-asg': {
    id: 'gpu-asg',
    ...text('gpu-asg'),
    ...gpu,
    tiers: [{ capacity: 0, queue: 0, cost: 200, upkeep: 0 }],
    autoscale: {
      // 8 GPUs / (500 tokens x 0.2 ms + 100 tokens x 20 ms) for the 10-1 summaries; not recomputed for other traffic.
      unitCapacity: 3.8,
      unitQueue: 400,
      unitUpkeep: 6,
      maxInstances: 2,
      defaultMin: 1,
      targetUtil: 0.7,
      warmupSec: 25,
      scaleInSec: 15,
    },
    params: { ...LARGE, maxBatch: 1, batching: 'off' },
    config: [queuePolicy, { key: 'minInstances', kind: 'number', min: 1, max: 2, step: 1, default: 1, live: true }],
  },

  // ---- 10-2: batching is up to the player
  'gpu-node': {
    id: 'gpu-node',
    ...text('gpu-node'),
    ...gpu,
    tiers: [{ capacity: 2, queue: 400, cost: 500, upkeep: 4 }],
    params: LARGE,
    config: [
      { key: 'batching', kind: 'select', options: ['off', 'request', 'continuous'], default: 'off' },
      maxBatch(1),
      { key: 'batchWaitMs', kind: 'number', min: 0, max: 5000, step: 100, default: 0, unit: 'ms' },
    ],
  },

  // ---- 10-3 on: continuous batching built in
  'gpu-serve': {
    id: 'gpu-serve',
    ...text('gpu-serve'),
    ...gpu,
    tiers: [{ capacity: 33, queue: 400, cost: 500, upkeep: 4 }],
    params: LARGE,
    config: [maxBatch(32)],
  },
  'gpu-small': {
    id: 'gpu-small',
    ...text('gpu-small'),
    ...gpu,
    // A cascade hands answers it does not trust on to a large model.
    maxOut: 4,
    tiers: [{ capacity: 98, queue: 400, cost: 150, upkeep: 1 }],
    params: SMALL,
    config: [maxBatch(32)],
  },
  'ai-gateway': {
    id: 'ai-gateway',
    ...text('ai-gateway'),
    provides: [],
    tiers: [
      { capacity: 2000, queue: 2000, cost: 150, upkeep: 1, params: { connLimit: 320 } },
      { capacity: 2000, queue: 2000, cost: 150, upkeep: 2, params: { connLimit: 1600 } },
    ],
    serviceMs: 1,
    queueFactor: 0.1,
    maxIn: 8,
    maxOut: 8,
    healthCheckSec: 1,
    config: [{ key: 'responseMode', kind: 'select', options: ['buffered', 'stream'], default: 'buffered' }],
  },

  // ---- 10-4
  'model-router': {
    id: 'model-router',
    ...text('model-router'),
    provides: [],
    tiers: [{ capacity: 1000, queue: 1000, cost: 150, upkeep: 1.5 }],
    serviceMs: 20,
    queueFactor: 0.1,
    maxIn: 8,
    maxOut: 8,
    healthCheckSec: 1,
    params: { modelRouter: true },
    config: [{ key: 'routeMode', kind: 'select', options: ['all-large', 'all-small', 'conservative', 'balanced', 'aggressive', 'cascade'], default: 'all-large' }],
  },

  // ---- 10-5
  'exact-cache': {
    id: 'exact-cache',
    ...text('exact-cache'),
    provides: [],
    tiers: [{ capacity: 5000, queue: 5000, cost: 100, upkeep: 1 }],
    serviceMs: 1,
    queueFactor: 0.1,
    maxIn: 8,
    maxOut: 8,
    healthCheckSec: 1,
    params: { answerCache: 'exact', warmReq: 300 },
  },
  'sem-cache': {
    id: 'sem-cache',
    ...text('sem-cache'),
    provides: [],
    tiers: [{ capacity: 1000, queue: 1000, cost: 200, upkeep: 2 }],
    // Embedding the prompt plus a vector search: far slower than a key lookup, far faster than generation.
    serviceMs: 30,
    queueFactor: 0.1,
    maxIn: 8,
    maxOut: 8,
    healthCheckSec: 1,
    params: { answerCache: 'semantic', warmReq: 300 },
    config: [
      { key: 'simThreshold', kind: 'number', min: 0.8, max: 0.99, step: 0.01, default: 0.85 },
      { key: 'cacheScope', kind: 'select', options: ['all', 'public'], default: 'all' },
    ],
  },
};
