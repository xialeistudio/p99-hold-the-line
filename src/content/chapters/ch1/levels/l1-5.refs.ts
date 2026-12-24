import type { ReferencePlan, ScriptStep } from '../../../../sim';

const server = (as: string, x: number, y: number, upgrades: number): ScriptStep[] => [
  { build: 'server', at: [x, y], as },
  ...Array.from({ length: upgrades }, () => ({ upgrade: as }) as ScriptStep),
  { connect: ['lb', as] },
  { connect: [as, 'cache'] },
];

/** What the player rebuilds from the chapter: lb, two tier-2 servers, a cache in front of the database. */
const base: ScriptStep[] = [
  { build: 'lb', at: [2, 3], as: 'lb' },
  { connect: ['internet', 'lb'] },
  { build: 'cache', at: [8, 3], as: 'cache' },
  { connect: ['cache', 'db'] },
  ...server('app-a', 5, 2, 1),
  ...server('app-b', 5, 4, 1),
];

export const refs15: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  // Forgetting the chapter-1 cache: the database alone cannot carry the read traffic.
  { name: 'intuitive: servers only, no cache', expect: 'fail', before: { 0: [
    { build: 'lb', at: [2, 3], as: 'lb' },
    { connect: ['internet', 'lb'] },
    ...['a', 'b', 'c', 'd', 'e'].flatMap((id, i) => [
      { build: 'server', at: [5, 1 + i], as: id } as ScriptStep,
      { upgrade: id } as ScriptStep,
      { connect: ['lb', id] } as ScriptStep,
      { connect: [id, 'db'] } as ScriptStep,
    ]),
  ] } },
  {
    // Capacity equal to the forecast peak (4 x 200 = 800): no room for the knee, none for a failure.
    name: 'intuitive: capacity = forecast peak',
    expect: 'fail',
    before: {
      0: base,
      1: [...server('c', 5, 1, 1)],
      2: [...server('d', 5, 5, 1)],
    },
  },
  {
    // Autoscaling at default settings for the surge.
    name: 'intuitive: autoscaling with default minimum',
    expect: 'fail',
    before: {
      0: base,
      1: [...server('c', 5, 1, 1)],
      2: [
        { build: 'asg', at: [5, 5], as: 'asg' },
        { connect: ['lb', 'asg'] },
        { connect: ['asg', 'cache'] },
        { configure: 'lb', key: 'policy', value: 'weighted' },
      ],
    },
  },
  {
    // Same, but raising the minimum during the boss wave once the surge shows: too late, the
    // new instances are still warming up.
    name: 'intuitive: autoscaling, raise the minimum when the surge hits',
    expect: 'fail',
    before: {
      0: base,
      1: [...server('c', 5, 1, 1)],
      2: [
        { build: 'asg', at: [5, 5], as: 'asg' },
        { connect: ['lb', 'asg'] },
        { connect: ['asg', 'cache'] },
        { configure: 'lb', key: 'policy', value: 'weighted' },
      ],
    },
    during: { 2: [{ at: 14, steps: [{ configure: 'asg', key: 'minInstances', value: 10 }] }] },
  },
  {
    name: 'viable: N+1 with large servers',
    expect: 'pass',
    before: {
      0: base,
      1: [...server('c', 5, 1, 1), { upgrade: 'app-a' }],
      2: [{ upgrade: 'app-b' }, { upgrade: 'c' }, ...server('d', 5, 5, 2), { configure: 'lb', key: 'policy', value: 'weighted' }],
    },
  },
  {
    name: 'viable: pre-scaled autoscaling minimum + bigger cache',
    expect: 'pass',
    before: {
      0: base,
      1: [...server('c', 5, 1, 1)],
      2: [
        { upgrade: 'cache' },
        { build: 'asg', at: [5, 5], as: 'asg' },
        { connect: ['lb', 'asg'] },
        { connect: ['asg', 'cache'] },
        { configure: 'asg', key: 'minInstances', value: 7 },
        { configure: 'lb', key: 'policy', value: 'weighted' },
      ],
    },
  },
];
