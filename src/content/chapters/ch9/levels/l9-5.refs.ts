import type { ReferencePlan, ScriptStep } from '../../../../sim';

const mode = (value: string): ScriptStep => ({ configure: 'control', key: 'failoverMode', value });
const lease = (value: number): ScriptStep => ({ configure: 'control', key: 'leaseSec', value });
/** A third vote, in the third region. */
const witness: ScriptStep[] = [
  { build: 'geo-witness', at: [9, 7], as: 'witness' },
  { connect: ['db-a', 'witness'] },
];

export const refs95: ReferencePlan[] = [
  // Automatic failover on a timeout: perfect in wave 3, two leaders in wave 4.
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // Safe, but neither side of any failure has two votes.
    name: 'intuitive: majority vote with only two voters',
    expect: 'fail',
    before: { 0: [mode('lease-majority')] },
  },
  {
    name: 'viable: manual failover',
    expect: 'pass',
    before: { 0: [mode('manual')] },
  },
  {
    // The network jitter of wave 2 already looks like a dead leader.
    name: 'viable: majority vote with a witness, lease too short',
    expect: 'pass',
    before: { 0: [...witness, mode('lease-majority'), lease(1)] },
  },
  {
    name: 'viable: majority vote with a witness, 5 s lease',
    expect: 'pass',
    before: { 0: [...witness, mode('lease-majority')] },
  },
  {
    name: 'viable: majority vote with a witness, 3 s lease',
    expect: 'pass',
    before: { 0: [...witness, mode('lease-majority'), lease(3)] },
  },
];
