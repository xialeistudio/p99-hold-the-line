import type { ReferencePlan, ScriptStep } from '../../../../sim';

const sink = (checkpoint: number, mode: string): ScriptStep[] => [
  { configure: 'job', key: 'checkpointSec', value: checkpoint },
  { configure: 'job', key: 'sinkMode', value: mode },
];
const bigger: ScriptStep = { upgrade: 'job' };
/** Message deduplication in front of the job, as in 3-2. */
const dedup: ScriptStep[] = [
  { build: 'dedup', at: [5, 2], as: 'dd' },
  { disconnect: ['log', 'job'] },
  { connect: ['log', 'dd'] },
  { connect: ['dd', 'job'] },
];

export const refs73: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  { name: 'intuitive: deduplicate messages as in 3-2', expect: 'fail', before: { 0: dedup } },
  { name: 'intuitive: deduplicate, plus checkpoints', expect: 'fail', before: { 0: [...dedup, ...sink(10, 'idempotent')], 1: [bigger] } },
  { name: 'intuitive: checkpoints only', expect: 'fail', before: { 0: [...sink(10, 'append'), bigger] } },
  // Correct, but there is no spare capacity to catch up after a crash.
  { name: 'intuitive: checkpoints and idempotent writes on the small job', expect: 'fail', before: { 0: sink(10, 'idempotent') } },
  { name: 'intuitive: transactional writes with a 10 s checkpoint', expect: 'fail', before: { 0: [...sink(10, 'transactional'), bigger] } },
  // The least overhead, and half a minute of events to replay after a crash.
  { name: 'intuitive: rare checkpoints, 30 s', expect: 'fail', before: { 0: [...sink(30, 'idempotent'), bigger] } },
  { name: 'viable: 3 s checkpoint, idempotent writes', expect: 'pass', before: { 0: [...sink(3, 'idempotent'), bigger] } },
  // More to replay, made up for with computing power.
  { name: 'viable: 5 s checkpoint, idempotent writes, largest job', expect: 'pass', before: { 0: [...sink(5, 'idempotent'), bigger], 3: [bigger] } },
  { name: 'viable: 10 s checkpoint, idempotent writes', expect: 'pass', before: { 0: [...sink(10, 'idempotent'), bigger] } },
  { name: 'viable: 3 s checkpoint, transactional writes', expect: 'pass', before: { 0: [...sink(3, 'transactional'), bigger] } },
];
