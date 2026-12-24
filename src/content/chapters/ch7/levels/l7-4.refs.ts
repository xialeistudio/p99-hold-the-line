import type { ReferencePlan, ScriptStep } from '../../../../sim';

const policy = (value: string, pct?: number): ScriptStep[] => [
  { configure: 'pool', key: 'batchPolicy', value },
  ...(pct ? [{ configure: 'pool', key: 'batchQuotaPct', value: pct }] : []),
];

export const refs74: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  // Batch takes 80% of whatever is there: twice the machine, twice the batch.
  { name: 'intuitive: bigger cluster', expect: 'fail', before: { 1: [{ upgrade: 'pool' }] } },
  {
    name: 'intuitive: second cluster',
    expect: 'fail',
    before: { 1: [{ build: 'shared-pool', at: [5, 1], as: 'p2' }, { upgrade: 'p2' }, { connect: ['lb', 'p2'] }, { connect: ['p2', 'cache'] }] },
  },
  // Online traffic is safe and the books are never closed.
  { name: 'intuitive: squeeze batch to 10%', expect: 'fail', before: { 0: policy('quota', 10) } },
  { name: 'viable: shared cluster, online first', expect: 'pass', before: { 0: policy('priority') } },
  { name: 'viable: dedicated batch cluster', expect: 'pass', before: { 0: [{ build: 'batch-pool', at: [6, 4], as: 'batch' }] } },
  { name: 'viable: fixed 30% quota', expect: 'pass', before: { 0: policy('quota', 30) } },
];
