import type { ReferencePlan, ScriptStep } from '../../../../sim';

/** Transactional outbox: the event is stored with the order and a relay publishes it, retrying while the broker is down. */
const outbox: ScriptStep[] = [
  { disconnect: ['odb', 'mq'] },
  { build: 'relay', at: [7, 1], as: 'relay' },
  { connect: ['odb', 'relay'] },
  { connect: ['relay', 'mq'] },
];

/** Dead-letter queue: after N failed receives a message is parked instead of retried forever. */
const deadLetter = (maxReceives: number): ScriptStep[] => [
  { build: 'dlq', at: [9, 1], as: 'dlq' },
  { connect: ['mq', 'dlq'] },
  { configure: 'dlq', key: 'maxReceives', value: maxReceives },
];

export const refs33: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // Publishing straight after the commit, with a stronger consumer: the events lost while the broker is down stay lost.
    name: 'intuitive: dual write, bigger consumer',
    expect: 'fail',
    before: { 0: [{ upgrade: 'c1' }] },
  },
  {
    // The outbox fixes the lost events; the malformed message then retries forever and blocks the consumer.
    name: 'intuitive: outbox without a dead-letter queue',
    expect: 'fail',
    before: { 1: outbox },
  },
  {
    name: 'viable: outbox + dead-letter queue (3 receives)',
    expect: 'pass',
    before: { 1: outbox, 2: deadLetter(3) },
  },
  {
    // A stronger consumer catches up faster after the outage: costs more, keeps events on time.
    name: 'viable: outbox + dead-letter queue (3 receives) + stronger consumer',
    expect: 'pass',
    before: { 1: [...outbox, { upgrade: 'c1' }], 2: deadLetter(3) },
  },
  {
    // Every extra receive of a poison message takes consumer capacity away from the good ones.
    name: 'intuitive: outbox + dead-letter queue that gives up after 10 receives',
    expect: 'fail',
    before: { 1: outbox, 2: deadLetter(10) },
  },
];
