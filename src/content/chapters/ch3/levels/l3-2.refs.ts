import type { ReferencePlan, ScriptStep } from '../../../../sim';

/** An idempotency store between the consumer and the ledger: duplicates are recognised by their key and dropped. */
const idempotent: ScriptStep[] = [
  { disconnect: ['c1', 'db'] },
  { build: 'dedup', at: [9, 3], as: 'dedup' },
  { connect: ['c1', 'dedup'] },
  { connect: ['dedup', 'db'] },
];

export const refs32: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // A second consumer: one crash no longer stops processing, but redelivery still charges twice.
    name: 'intuitive: add a second consumer for redundancy',
    expect: 'fail',
    before: {
      1: [
        { build: 'consumer', at: [8, 1], as: 'c2' },
        { connect: ['mq', 'c2'] },
        { connect: ['c2', 'db'] },
      ],
    },
  },
  {
    name: 'viable: idempotency store before the ledger',
    expect: 'pass',
    before: { 1: idempotent },
  },
  {
    // Same fix plus a second consumer: a crash halves the capacity instead of stopping it, so the backlog stays short.
    name: 'viable: idempotency store + two consumers',
    expect: 'pass',
    before: {
      1: [
        ...idempotent,
        { build: 'consumer', at: [8, 1], as: 'c2' },
        { connect: ['mq', 'c2'] },
        { connect: ['c2', 'dedup'] },
      ],
    },
  },
  {
    // One bigger consumer: still stops completely in a crash, but clears the backlog faster afterwards.
    name: 'viable: idempotency store + bigger consumer',
    expect: 'pass',
    before: { 1: [...idempotent, { upgrade: 'c1' }] },
  },
];
