import type { ReferencePlan } from '../../../../sim';

export const refs11: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // One small server forever: fine at first, P99 degrades in wave 2, collapses in wave 3.
    name: 'intuitive: one small server',
    expect: 'fail',
    before: { 0: [{ build: 'server', at: [4, 3], as: 's' }, { connect: ['internet', 's'] }] },
  },
  {
    name: 'viable: upgrade before wave 2',
    expect: 'pass',
    before: {
      0: [{ build: 'server', at: [4, 3], as: 's' }, { connect: ['internet', 's'] }],
      1: [{ upgrade: 's' }],
    },
  },
  {
    name: 'viable: upgrade just before the boss',
    expect: 'pass',
    before: {
      0: [{ build: 'server', at: [4, 3], as: 's' }, { connect: ['internet', 's'] }],
      2: [{ upgrade: 's' }],
    },
  },
];
