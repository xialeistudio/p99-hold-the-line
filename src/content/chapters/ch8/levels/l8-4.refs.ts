import type { ReferencePlan, ScriptStep } from '../../../../sim';

const isolate = (mode: string, failover: boolean, size = 2): ScriptStep[] => [
  { configure: 'assigner', key: 'isolation', value: mode },
  { configure: 'assigner', key: 'shardFailover', value: failover },
  ...(size === 2 ? [] : [{ configure: 'assigner', key: 'shardSize', value: size }]),
];
const more = (n: number, from = 0): ScriptStep[] =>
  Array.from({ length: n }, (_, k) => k + from).flatMap((i): ScriptStep[] => [
    { build: 'tenant-worker', at: [11, i * 2], as: `extra${i}` },
    { connect: ['assigner', `extra${i}`] },
  ]);
const upgrade = (...ids: number[]): ScriptStep[] => ids.map((i) => ({ upgrade: `worker-${i}` }));

export const refs84: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  { name: 'intuitive: more workers, no isolation', expect: 'fail', before: { 0: more(1) } },
  // Everyone in the same group goes down together.
  { name: 'intuitive: fixed shards', expect: 'fail', before: { 0: isolate('fixed', true) } },
  // Twice as many customers lose half of their requests: the same total.
  { name: 'intuitive: shuffle sharding without failover', expect: 'fail', before: { 0: isolate('shuffle', false) } },
  // One bad customer now reaches three workers, and the other five cannot carry everyone.
  { name: 'intuitive: three workers per customer, no spare capacity', expect: 'fail', before: { 0: isolate('shuffle', true, 3) } },
  { name: 'viable: shuffle sharding + failover, no spare capacity', expect: 'pass', before: { 0: isolate('shuffle', true) } },
  { name: 'viable: shuffle sharding + failover, 2 more workers', expect: 'pass', before: { 0: [...isolate('shuffle', true), ...more(1)], 2: more(1, 1) } },
  { name: 'viable: shuffle sharding + failover, all workers upgraded', expect: 'pass', before: { 0: isolate('shuffle', true), 3: upgrade(1, 2, 3, 4, 5, 6, 7, 8) } },
];
