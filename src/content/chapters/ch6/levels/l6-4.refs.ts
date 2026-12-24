import type { ReferencePlan, ScriptStep } from '../../../../sim';

const apps = ['app-a', 'app-b', 'app-c'];
const shards = ['shard-a', 'shard-b', 'shard-c', 'shard-d'];

/** Read cache between the app servers and the router. */
const addCache: ScriptStep[] = [
  { build: 'read-cache', at: [6, 3], as: 'cache' },
  ...apps.map((a): ScriptStep => ({ disconnect: [a, 'router'] })),
  ...apps.map((a): ScriptStep => ({ connect: [a, 'cache'] })),
  { connect: ['cache', 'router'] },
];

const policy = (value: string): ScriptStep => ({ configure: 'router', key: 'hotTenants', value });

export const refs64: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // More shards: the giant seller still hashes to exactly one of them, and the money is gone.
    name: 'intuitive: add shards',
    expect: 'fail',
    before: {
      1: [
        { build: 'shard', at: [10, 1], as: 'e', },
        { upgrade: 'e' },
        { connect: ['router', 'e'] },
        { build: 'shard', at: [10, 5], as: 'f' },
        { connect: ['router', 'f'] },
      ],
    },
  },
  {
    // Salting spreads the giant seller's writes, but its reads now hit every shard.
    name: 'intuitive: salt the hot key, no cache',
    expect: 'fail',
    before: { 0: [policy('salted')] },
  },
  {
    name: 'viable: read cache in front of the router',
    expect: 'pass',
    before: { 1: addCache },
  },
  {
    // Directory-based: the giant seller owns the last shard, which is upgraded to fit it.
    name: 'viable: dedicated shard for the giant seller',
    expect: 'pass',
    before: { 1: [policy('dedicated'), { upgrade: 'shard-d' }] },
  },
  {
    name: 'viable: salted keys plus read cache',
    expect: 'pass',
    before: { 1: [policy('salted'), ...addCache] },
  },
  {
    // The cache takes the hot reads, the dedicated shard takes the hot writes.
    name: 'viable: dedicated shard plus read cache',
    expect: 'pass',
    before: { 1: [policy('dedicated'), ...addCache] },
  },
];
