import type { ReferencePlan, ScriptStep } from '../../../../sim';

/** Put a cache between both app servers and the database. */
const addCache: ScriptStep[] = [
  { build: 'cache', at: [8, 3], as: 'cache' },
  { disconnect: ['app-a', 'db'] },
  { disconnect: ['app-b', 'db'] },
  { connect: ['app-a', 'cache'] },
  { connect: ['app-b', 'cache'] },
  { connect: ['cache', 'db'] },
];

export const refs13: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // The obvious move: more app servers. The database stays the bottleneck.
    name: 'intuitive: add app servers',
    expect: 'fail',
    before: {
      1: [{ build: 'server', at: [5, 3], as: 'c' }, { connect: ['lb', 'c'] }, { connect: ['c', 'db'] }],
      2: [{ upgrade: 'c' }, { build: 'server', at: [5, 1], as: 'd' }, { connect: ['lb', 'd'] }, { connect: ['d', 'db'] }],
    },
  },
  {
    // Scale the database up instead: buys one wave, then hits the ceiling.
    name: 'intuitive: upgrade the database',
    expect: 'fail',
    before: {
      1: [{ upgrade: 'db' }],
      2: [{ build: 'server', at: [5, 3], as: 'c' }, { upgrade: 'c' }, { connect: ['lb', 'c'] }, { connect: ['c', 'db'] }],
    },
  },
  {
    name: 'viable: cache, then a third server for the boss',
    expect: 'pass',
    before: {
      1: addCache,
      2: [{ build: 'server', at: [5, 3], as: 'c' }, { upgrade: 'c' }, { connect: ['lb', 'c'] }, { connect: ['c', 'cache'] }],
    },
  },
  {
    name: 'viable: cache early, bigger cache and server upgrade later',
    expect: 'pass',
    before: {
      0: addCache,
      2: [
        { upgrade: 'cache' },
        { build: 'server', at: [5, 3], as: 'c' },
        { upgrade: 'c' },
        { connect: ['lb', 'c'] },
        { connect: ['c', 'cache'] },
      ],
    },
  },
  {
    // Same idea with headroom at every step: costs the most, never gets close to saturation.
    name: 'viable: cache and a third server from the start, bigger cache later',
    expect: 'pass',
    before: {
      0: [...addCache, { build: 'server', at: [5, 3], as: 'c' }, { connect: ['lb', 'c'] }, { connect: ['c', 'cache'] }],
      1: [{ upgrade: 'c' }],
      2: [{ upgrade: 'cache' }, { build: 'server', at: [5, 5], as: 'd' }, { upgrade: 'd' }, { connect: ['lb', 'd'] }, { connect: ['d', 'cache'] }],
    },
  },
];
