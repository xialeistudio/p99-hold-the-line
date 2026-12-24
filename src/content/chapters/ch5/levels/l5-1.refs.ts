import type { ReferencePlan, ScriptStep } from '../../../../sim';

const instrument = (...nodes: string[]): ScriptStep[] => nodes.map((n) => ({ configure: n, key: 'telemetry', value: true }) as ScriptStep);

export const refs51: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // Latency is up, so "add app servers": without telemetry the app tier is the obvious suspect.
    name: 'intuitive: guess and scale the app tier',
    expect: 'fail',
    before: {
      0: [
        { build: 'obs-app', at: [5, 0], as: 'app-c' },
        { connect: ['lb', 'app-c'] },
        { connect: ['app-c', 'db'] },
      ],
      1: [
        { build: 'obs-app', at: [5, 6], as: 'app-d' },
        { connect: ['lb', 'app-d'] },
        { connect: ['app-d', 'db'] },
      ],
    },
  },
  {
    name: 'viable: instrument everything, then upgrade the database',
    expect: 'pass',
    before: { 0: instrument('app-a', 'app-b', 'db'), 2: [{ upgrade: 'db' }] },
  },
  {
    name: 'viable: instrument the database only, put a cache in front of it',
    expect: 'pass',
    before: {
      0: instrument('db'),
      2: [
        { build: 'cache', at: [7, 3], as: 'cache' },
        { disconnect: ['app-a', 'db'] },
        { disconnect: ['app-b', 'db'] },
        { connect: ['app-a', 'cache'] },
        { connect: ['app-b', 'cache'] },
        { connect: ['cache', 'db'] },
      ],
    },
  },
];
