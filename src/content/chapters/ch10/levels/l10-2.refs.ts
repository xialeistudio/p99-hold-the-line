import type { ReferencePlan, ScriptStep } from '../../../../sim';

const batch = (id: string, batching: string, maxBatch: number, waitMs = 0): ScriptStep[] => [
  { configure: id, key: 'batching', value: batching },
  { configure: id, key: 'maxBatch', value: maxBatch },
  ...(waitMs ? [{ configure: id, key: 'batchWaitMs', value: waitMs }] : []),
];
const both = (batching: string, maxBatch: number, waitMs = 0): ScriptStep[] => ['gpu-a', 'gpu-b'].flatMap((id) => batch(id, batching, maxBatch, waitMs));
const third = (batching?: string, maxBatch = 1, waitMs = 0): ScriptStep[] => [
  { build: 'gpu-node', at: [7, 6], as: 'gpu-c' },
  { connect: ['lb', 'gpu-c'] },
  ...(batching ? batch('gpu-c', batching, maxBatch, waitMs) : []),
];

export const refs102: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  { name: 'intuitive: a third GPU node, no batching', expect: 'fail', before: { 1: third() } },
  {
    // Biggest batches, longest window: short answers wait for the batch, then for its longest answer.
    name: 'intuitive: request-level batching with a 3 s window',
    expect: 'fail',
    before: { 0: both('request', 32, 3000) },
  },
  { name: 'intuitive: continuous batching, batch of 8, two nodes', expect: 'fail', before: { 0: both('continuous', 8) } },
  { name: 'viable: continuous batching, batch of 32', expect: 'pass', before: { 0: both('continuous', 32) } },
  {
    // Small batches write faster per token, and need the third node for the peak.
    name: 'viable: continuous batching, batch of 8, third node for the peak',
    expect: 'pass',
    before: { 0: both('continuous', 8), 2: third('continuous', 8) },
  },
  {
    // Keeps the simple scheduler and pays with a machine; short answers still wait for long ones.
    name: 'viable: request-level batching, short window, third node for the peak',
    expect: 'pass',
    before: { 0: both('request', 64, 200), 2: third('request', 64, 200) },
  },
];
