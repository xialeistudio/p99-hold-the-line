import type { ReferencePlan, ScriptStep } from '../../../../sim';

const bigServer: ScriptStep[] = [
  { build: 'server', at: [4, 3], as: 's' },
  { upgrade: 's' },
  { connect: ['internet', 's'] },
];

/** 3 medium + 2 small behind one LB; only the routing policy differs between the two plans below. */
function mixedFleet(policy?: 'weighted'): ReferencePlan['before'] {
  return {
    0: [
      { build: 'lb', at: [3, 3], as: 'lb' },
      { connect: ['internet', 'lb'] },
      { build: 'server', at: [6, 2], as: 'a' },
      { build: 'server', at: [6, 4], as: 'b' },
      { connect: ['lb', 'a'] },
      { connect: ['lb', 'b'] },
      ...(policy ? [{ configure: 'lb', key: 'policy', value: policy } as const] : []),
    ],
    1: [{ upgrade: 'a' }, { upgrade: 'b' }],
    2: [{ build: 'server', at: [6, 3], as: 'c' }, { upgrade: 'c' }, { connect: ['lb', 'c'] }],
    3: [
      { build: 'server', at: [6, 1], as: 'd' },
      { connect: ['lb', 'd'] },
      { build: 'server', at: [6, 5], as: 'e' },
      { connect: ['lb', 'e'] },
    ],
  };
}

export const refs12: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // Vertical scaling only: hits the largest size, P99 blows up in wave 3.
    name: 'intuitive: one server, upgrade to max',
    expect: 'fail',
    before: { 0: bigServer, 1: [{ upgrade: 's' }] },
  },
  {
    // Enough capacity on paper (3 x 200 for 400 rps), but no spare: losing one server overloads the rest.
    name: 'lb + 3 medium, no spare',
    expect: 'fail',
    before: {
      0: [
        { build: 'lb', at: [3, 3], as: 'lb' },
        { connect: ['internet', 'lb'] },
        { build: 'server', at: [6, 2], as: 'a' },
        { build: 'server', at: [6, 4], as: 'b' },
        { connect: ['lb', 'a'] },
        { connect: ['lb', 'b'] },
      ],
      1: [{ upgrade: 'a' }, { upgrade: 'b' }],
      2: [{ build: 'server', at: [6, 1], as: 'c' }, { upgrade: 'c' }, { connect: ['lb', 'c'] }],
    },
  },
  {
    name: 'viable: lb + 4 medium (N+1)',
    expect: 'pass',
    before: {
      0: [
        { build: 'lb', at: [3, 3], as: 'lb' },
        { connect: ['internet', 'lb'] },
        { build: 'server', at: [6, 2], as: 'a' },
        { build: 'server', at: [6, 4], as: 'b' },
        { connect: ['lb', 'a'] },
        { connect: ['lb', 'b'] },
      ],
      1: [{ upgrade: 'a' }, { upgrade: 'b' }],
      2: [{ build: 'server', at: [6, 1], as: 'c' }, { upgrade: 'c' }, { connect: ['lb', 'c'] }],
      3: [{ build: 'server', at: [6, 5], as: 'd' }, { upgrade: 'd' }, { connect: ['lb', 'd'] }],
    },
  },
  {
    // Plenty of total capacity, but round robin gives small servers the same share as large ones.
    name: 'mixed sizes, round robin',
    expect: 'fail',
    before: mixedFleet(),
  },
  {
    name: 'viable: mixed sizes, weighted round robin',
    expect: 'pass',
    before: mixedFleet('weighted'),
  },
  {
    name: 'viable: lb + 6 small',
    expect: 'pass',
    before: {
      0: [
        { build: 'lb', at: [3, 3], as: 'lb' },
        { connect: ['internet', 'lb'] },
        { build: 'server', at: [6, 2], as: 'a' },
        { build: 'server', at: [6, 4], as: 'b' },
        { connect: ['lb', 'a'] },
        { connect: ['lb', 'b'] },
      ],
      1: [{ build: 'server', at: [6, 3], as: 'c' }, { connect: ['lb', 'c'] }, { build: 'server', at: [6, 1], as: 'd' }, { connect: ['lb', 'd'] }],
      2: [{ build: 'server', at: [6, 5], as: 'e' }, { connect: ['lb', 'e'] }],
      3: [{ build: 'server', at: [6, 0], as: 'f' }, { connect: ['lb', 'f'] }],
    },
  },
  {
    // More, smaller servers and headroom from the start: one failure takes a seventh of the traffic.
    name: 'viable: lb + 7 small, one ahead of demand',
    expect: 'pass',
    before: {
      0: [
        { build: 'lb', at: [3, 3], as: 'lb' },
        { connect: ['internet', 'lb'] },
        ...[2, 3, 4].flatMap((y): ScriptStep[] => [{ build: 'server', at: [6, y], as: `s${y}` }, { connect: ['lb', `s${y}`] }]),
      ],
      1: [{ build: 'server', at: [6, 1], as: 's1' }, { connect: ['lb', 's1'] }],
      2: [0, 5].flatMap((y): ScriptStep[] => [{ build: 'server', at: [6, y], as: `s${y}` }, { connect: ['lb', `s${y}`] }]),
      3: [{ build: 'server', at: [6, 6], as: 's6' }, { connect: ['lb', 's6'] }],
    },
  },
];
