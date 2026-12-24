import type { ReferencePlan, ScriptStep } from '../../../../sim';

/** Put a cache between the gateway and the GPU nodes. */
const cache = (component: string): ScriptStep[] => [
  { build: component, at: [5, 3], as: 'cache' },
  { disconnect: ['gateway', 'gpu-a'] },
  { disconnect: ['gateway', 'gpu-b'] },
  { connect: ['gateway', 'cache'] },
  { connect: ['cache', 'gpu-a'] },
  { connect: ['cache', 'gpu-b'] },
];
const semantic = (threshold: number, publicOnly = true): ScriptStep[] => [
  ...cache('sem-cache'),
  { configure: 'cache', key: 'simThreshold', value: threshold },
  ...(publicOnly ? [{ configure: 'cache', key: 'cacheScope', value: 'public' }] : []),
];
const third = (from: string): ScriptStep[] => [{ build: 'gpu-serve', at: [9, 6], as: 'gpu-c' }, { connect: [from, 'gpu-c'] }];

export const refs105: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  { name: 'intuitive: a third GPU node, no cache', expect: 'fail', before: { 2: third('gateway') } },
  { name: 'intuitive: exact-match cache and a third GPU node', expect: 'fail', before: { 0: cache('exact-cache'), 2: third('cache') } },
  // Default settings: similar enough at 0.85, shared by everyone.
  { name: 'intuitive: semantic cache with default settings', expect: 'fail', before: { 0: cache('sem-cache') } },
  {
    name: 'viable: threshold 0.97, public questions only, third GPU node',
    expect: 'pass',
    before: { 0: semantic(0.97), 2: third('cache') },
  },
  {
    name: 'viable: threshold 0.95, public questions only, third GPU node',
    expect: 'pass',
    before: { 0: semantic(0.95), 2: third('cache') },
  },
  {
    // Trades wrong answers for a GPU node.
    name: 'viable: threshold 0.90, public questions only, two GPU nodes',
    expect: 'pass',
    before: { 0: semantic(0.9) },
  },
];
