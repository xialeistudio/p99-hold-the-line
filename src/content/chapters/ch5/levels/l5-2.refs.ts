import type { ReferencePlan, ScriptStep } from '../../../../sim';

/** Insert a result cache between the app tier and the shard pool. */
const cacheInFront: ScriptStep[] = [
  { build: 'cache', at: [8, 3], as: 'cache' },
  { disconnect: ['app-a', 'pool'] },
  { disconnect: ['app-b', 'pool'] },
  { connect: ['app-a', 'cache'] },
  { connect: ['app-b', 'cache'] },
  { connect: ['cache', 'pool'] },
];

export const refs52: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // P99 is bad, so add capacity: more app servers and a bigger shard pool. Nothing is saturated.
    name: 'intuitive: add capacity (more apps, bigger shards)',
    expect: 'fail',
    before: {
      0: [
        { build: 'server', at: [5, 0], as: 'app-c' },
        { connect: ['lb', 'app-c'] },
        { connect: ['app-c', 'pool'] },
        { upgrade: 'pool' },
      ],
    },
  },
  {
    name: 'viable: trace it, hedge requests, give the shards headroom',
    expect: 'pass',
    before: { 0: [{ build: 'tracer', at: [3, 0], as: 'tracer' }, { configure: 'pool', key: 'hedgedRequests', value: true }, { upgrade: 'pool' }] },
  },
  {
    name: 'viable: result cache + fewer, larger shards',
    expect: 'pass',
    before: {
      0: [{ build: 'tracer', at: [3, 0], as: 'tracer' }, ...cacheInFront, { upgrade: 'cache' }, { configure: 'pool', key: 'shardCount', value: '20' }],
    },
  },
  {
    name: 'viable: hedge + result cache',
    expect: 'pass',
    before: { 0: [{ configure: 'pool', key: 'hedgedRequests', value: true }, ...cacheInFront] },
  },
  {
    // Look first, act second: wave 1 pays for the diagnosis, the fix is in place for the growth.
    name: 'viable: trace in wave 1, hedge and add headroom in wave 2',
    expect: 'pass',
    before: {
      0: [{ build: 'tracer', at: [3, 0], as: 'tracer' }],
      1: [{ configure: 'pool', key: 'hedgedRequests', value: true }, { upgrade: 'pool' }],
    },
  },
];
