import type { ReferencePlan, ScriptStep } from '../../../../sim';

/** The front end the player builds first: lb + two large application servers. */
const front: ScriptStep[] = [
  { build: 'lb', at: [2, 3], as: 'lb' },
  { connect: ['internet', 'lb'] },
  ...['app-a', 'app-b'].flatMap((id, i): ScriptStep[] => [
    { build: 'server', at: [4, 1 + i * 4], as: id },
    { upgrade: id },
    { upgrade: id },
    { connect: ['lb', id] },
  ]),
];

/** Queue between the application servers and the database, consumers feeding the database. */
const queueIn: ScriptStep[] = [
  ...front,
  { build: 'mq', at: [6, 3], as: 'mq' },
  { connect: ['app-a', 'mq'] },
  { connect: ['app-b', 'mq'] },
];

export const refs31: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // Buy the biggest database there is: 450 QPS is still less than the 700 QPS peak.
    name: 'intuitive: scale the database up',
    expect: 'fail',
    before: { 0: [...front, { connect: ['app-a', 'db'] }, { connect: ['app-b', 'db'] }, { upgrade: 'db' }] },
  },
  {
    // A queue with one small consumer: the burst fills it faster than it drains.
    name: 'intuitive: queue with a single small consumer',
    expect: 'fail',
    before: {
      0: [...queueIn, { build: 'consumer', at: [8, 3], as: 'c1' }, { connect: ['mq', 'c1'] }, { connect: ['c1', 'db'] }],
    },
  },
  {
    // A consumer that drains faster than the database can write: the overflow comes back as refused writes.
    name: 'intuitive: queue, consumer faster than the database',
    expect: 'fail',
    before: {
      0: [
        ...queueIn,
        { upgrade: 'mq' },
        { build: 'consumer', at: [8, 3], as: 'c1' },
        { upgrade: 'c1' },
        { upgrade: 'c1' },
        { connect: ['mq', 'c1'] },
        { connect: ['c1', 'db'] },
      ],
    },
  },
  {
    // Bigger database, big consumer, big retention: the most expensive way to pass.
    name: 'viable: queue + large consumer + upgraded database',
    expect: 'pass',
    before: {
      0: [
        ...queueIn,
        { upgrade: 'mq' },
        { upgrade: 'db' },
        { build: 'consumer', at: [8, 3], as: 'c1' },
        { upgrade: 'c1' },
        { upgrade: 'c1' },
        { connect: ['mq', 'c1'] },
        { connect: ['c1', 'db'] },
      ],
    },
  },
  {
    // Retention sized for the burst alone: when the only consumer restarts mid-burst, the backlog overflows.
    name: 'intuitive: queue (default retention) + one large consumer + upgraded database',
    expect: 'fail',
    before: {
      0: [
        ...queueIn,
        { upgrade: 'db' },
        { build: 'consumer', at: [8, 3], as: 'c1' },
        { upgrade: 'c1' },
        { upgrade: 'c1' },
        { connect: ['mq', 'c1'] },
        { connect: ['c1', 'db'] },
      ],
    },
  },
  {
    // Two mid-size consumers share the work: cheaper, and one can fail without stopping the pipeline.
    name: 'viable: queue + two consumers',
    expect: 'pass',
    before: {
      0: [
        ...queueIn,
        { upgrade: 'mq' },
        { upgrade: 'db' },
        { build: 'consumer', at: [8, 1], as: 'c1' },
        { upgrade: 'c1' },
        { build: 'consumer', at: [8, 5], as: 'c2' },
        { upgrade: 'c2' },
        { connect: ['mq', 'c1'] },
        { connect: ['mq', 'c2'] },
        { connect: ['c1', 'db'] },
        { connect: ['c2', 'db'] },
      ],
    },
  },
  {
    // The cheapest way through: half the consumers keep draining during the restart, so little overflows.
    name: 'viable: queue (default retention) + two consumers',
    expect: 'pass',
    before: {
      0: [
        ...queueIn,
        { upgrade: 'db' },
        { build: 'consumer', at: [8, 1], as: 'c1' },
        { upgrade: 'c1' },
        { build: 'consumer', at: [8, 5], as: 'c2' },
        { upgrade: 'c2' },
        { connect: ['mq', 'c1'] },
        { connect: ['mq', 'c2'] },
        { connect: ['c1', 'db'] },
        { connect: ['c2', 'db'] },
      ],
    },
  },
];
