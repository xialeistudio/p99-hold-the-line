import type { ReferencePlan, ScriptStep } from '../../../../sim';

const apps = ['app-a', 'app-b', 'app-c'];

/** Replace the primary with a shard router and `ys.length` shards (the primary is retired). */
function shardOut(ys: number[], key: string, id: string, tier = 0): ScriptStep[] {
  const steps: ScriptStep[] = [
    { build: 'shard-router', at: [7, 3], as: 'router' },
    ...apps.map((a): ScriptStep => ({ disconnect: [a, 'primary'] })),
    ...apps.map((a): ScriptStep => ({ connect: [a, 'router'] })),
    { configure: 'router', key: 'shardKey', value: key },
    { configure: 'router', key: 'idScheme', value: id },
    { remove: 'primary' },
  ];
  ys.forEach((y, i) => {
    steps.push({ build: 'shard', at: [9, y], as: `s${i}` });
    for (let k = 0; k < tier; k++) steps.push({ upgrade: `s${i}` });
    steps.push({ connect: ['router', `s${i}`] });
  });
  return steps;
}

export const refs62: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // Replicas take reads, but every write still lands on the one primary.
    name: 'intuitive: add read replicas',
    expect: 'fail',
    before: {
      0: [
        { build: 'db-proxy', at: [7, 3], as: 'proxy' },
        ...apps.map((a): ScriptStep => ({ disconnect: [a, 'primary'] })),
        ...apps.map((a): ScriptStep => ({ connect: [a, 'proxy'] })),
        { connect: ['proxy', 'primary'] },
        { build: 'replica', at: [10, 1], as: 'r1' },
        { connect: ['proxy', 'r1'] },
        { build: 'replica', at: [10, 5], as: 'r2' },
        { connect: ['proxy', 'r2'] },
      ],
    },
  },
  {
    // Three shards left on their defaults: range by creation time, per-shard auto-increment.
    name: 'intuitive: three shards ranged by created-at',
    expect: 'fail',
    before: { 0: shardOut([1, 3, 5], 'created-at', 'snowflake', 0) },
  },
  {
    // A good key but the IDs still come from each shard's own auto-increment.
    name: 'intuitive: shard by user-id, auto-increment IDs',
    expect: 'fail',
    before: { 0: shardOut([1, 3, 5], 'user-id', 'auto-increment', 1) },
  },
  {
    name: 'viable: three large shards, user-id hash + snowflake IDs',
    expect: 'pass',
    before: { 0: shardOut([1, 3, 5], 'user-id', 'snowflake', 1) },
  },
  {
    // Cheaper start: small shards first, upgraded before the heavy waves.
    name: 'viable: three shards upgraded as traffic grows',
    expect: 'pass',
    before: {
      0: shardOut([1, 3, 5], 'user-id', 'snowflake', 0),
      1: [{ upgrade: 's0' }, { upgrade: 's1' }, { upgrade: 's2' }],
    },
  },
  {
    // A fourth shard before the boss: every shard gets a smaller share and keeps headroom.
    name: 'viable: four large shards before the boss',
    expect: 'pass',
    before: {
      0: shardOut([1, 3, 5], 'user-id', 'snowflake', 1),
      2: [{ build: 'shard', at: [9, 6], as: 's3' }, { upgrade: 's3' }, { connect: ['router', 's3'] }],
    },
  },
];
