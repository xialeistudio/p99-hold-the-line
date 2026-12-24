import type { ReferencePlan, ScriptStep } from '../../../../sim';

/** Proxy between the app servers and the databases. */
const addProxy: ScriptStep[] = [
  { build: 'db-proxy', at: [7, 3], as: 'proxy' },
  { disconnect: ['app-a', 'primary'] },
  { disconnect: ['app-b', 'primary'] },
  { disconnect: ['app-c', 'primary'] },
  { connect: ['app-a', 'proxy'] },
  { connect: ['app-b', 'proxy'] },
  { connect: ['app-c', 'proxy'] },
  { connect: ['proxy', 'primary'] },
];

const replica = (as: string, y: number): ScriptStep[] => [{ build: 'replica', at: [10, y], as }, { connect: ['proxy', as] }];
const ryw: ScriptStep = { configure: 'proxy', key: 'readConsistency', value: 'read-your-writes' };

export const refs61: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // Scale the primary up: one wave of relief, then the largest size is not enough.
    name: 'intuitive: upgrade the primary',
    expect: 'fail',
    before: { 1: [{ upgrade: 'primary' }] },
  },
  {
    // Replicas with default (eventual) reads: the confirmation page misses the order it just wrote.
    name: 'intuitive: replicas, eventual reads',
    expect: 'fail',
    before: { 0: [...addProxy, ...replica('r1', 1), ...replica('r2', 5)] },
  },
  {
    name: 'viable: two replicas, read-your-writes',
    expect: 'pass',
    before: { 0: [...addProxy, ...replica('r1', 1), ...replica('r2', 5), ryw] },
  },
  {
    // Grow with the traffic: replicas only when needed, primary upgraded for the boss.
    name: 'viable: replicas added per wave, primary upgraded',
    expect: 'pass',
    before: {
      0: [...addProxy, ...replica('r1', 1), ryw],
      1: [...replica('r2', 5)],
      2: [{ upgrade: 'r1' }, { upgrade: 'r2' }],
    },
  },
  {
    // A third replica instead of bigger ones: same headroom, and losing one costs less.
    name: 'viable: third replica before the boss',
    expect: 'pass',
    before: { 0: [...addProxy, ...replica('r1', 1), ...replica('r2', 5), ryw], 2: replica('r3', 6) },
  },
];
