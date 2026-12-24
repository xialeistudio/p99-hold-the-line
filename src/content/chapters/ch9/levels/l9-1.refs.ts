import type { ReferencePlan, ScriptStep } from '../../../../sim';

/** Put a point of presence between the overseas users and the origin. */
const pop: ScriptStep[] = [
  { build: 'geo-pop', at: [2, 3], as: 'pop' },
  { disconnect: ['overseas-users', 'home-lb'] },
  { connect: ['overseas-users', 'pop'] },
  { connect: ['pop', 'home-lb'] },
];
const fullSite: ScriptStep = { configure: 'pop', key: 'popMode', value: 'full-site' };
/** A bigger server at home only helps if the load balancer sends it more. */
const growHome: ScriptStep[] = [{ upgrade: 'home-app1' }, { configure: 'home-lb', key: 'policy', value: 'weighted' }];
const localApi: ScriptStep[] = [{ build: 'server', at: [3, 5], as: 'far-app' }, { connect: ['pop', 'far-app'] }];

export const refs91: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // Utilization halves, the P99 does not move: the time is spent under the ocean.
    name: 'intuitive: bigger servers at home',
    expect: 'fail',
    before: { 1: [{ upgrade: 'home-app1' }], 2: [{ upgrade: 'home-app2' }] },
  },
  {
    // Static files are fast now, dynamic requests still open their connections across the ocean.
    name: 'intuitive: edge cache for static files only',
    expect: 'fail',
    before: { 0: pop, 2: growHome },
  },
  {
    name: 'viable: edge terminates connections for the whole site',
    expect: 'pass',
    before: { 0: [...pop, fullSite], 2: growHome },
  },
  {
    name: 'viable: edge plus the API in the overseas region',
    expect: 'pass',
    before: { 0: [...pop, fullSite], 1: localApi, 2: [{ upgrade: 'far-app' }] },
  },
  {
    name: 'viable: complete copy overseas without an edge cache',
    expect: 'pass',
    before: {
      0: [
        { build: 'lb', at: [2, 3], as: 'far-lb' },
        { disconnect: ['overseas-users', 'home-lb'] },
        { connect: ['overseas-users', 'far-lb'] },
        { build: 'server', at: [4, 2], as: 'far-app1' },
        { connect: ['far-lb', 'far-app1'] },
      ],
      1: [{ build: 'server', at: [4, 4], as: 'far-app2' }, { connect: ['far-lb', 'far-app2'] }],
    },
  },
];
