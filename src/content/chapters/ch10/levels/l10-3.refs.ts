import type { ReferencePlan, ScriptStep } from '../../../../sim';

const stream: ScriptStep = { configure: 'gateway', key: 'responseMode', value: 'stream' };
const bigGateway: ScriptStep = { upgrade: 'gateway' };
const gpu = (as: string, y: number, maxBatch?: number): ScriptStep[] => [
  { build: 'gpu-serve', at: [7, y], as },
  { connect: ['gateway', as] },
  ...(maxBatch ? [{ configure: as, key: 'maxBatch', value: maxBatch }] : []),
];

export const refs103: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  { name: 'intuitive: more GPUs, buffered responses', expect: 'fail', before: { 0: gpu('gpu-c', 6) } },
  {
    // The first token is fast now, but the batches fill up and the text crawls.
    name: 'intuitive: streaming on two GPU nodes',
    expect: 'fail',
    before: { 0: [stream], 2: [bigGateway] },
  },
  {
    // Every GPU the quota allows, but a stream holds its connection for seconds.
    name: 'intuitive: streaming and all GPUs, small gateway',
    expect: 'fail',
    before: { 0: [stream], 1: gpu('gpu-c', 6), 2: gpu('gpu-d', 0) },
  },
  {
    name: 'viable: streaming, larger gateway, four GPU nodes',
    expect: 'pass',
    before: { 0: [stream], 1: gpu('gpu-c', 6), 2: [...gpu('gpu-d', 0), bigGateway] },
  },
  {
    // One node less: batches run fuller and the peak writes a little too slowly.
    name: 'viable: streaming, larger gateway, three GPU nodes',
    expect: 'pass',
    before: { 0: [stream], 1: gpu('gpu-c', 6), 2: [bigGateway] },
  },
  {
    // A cap on the batch protects the time per token; the queue then shows up in the first token.
    name: 'viable: streaming, larger gateway, four GPU nodes, batch of 20',
    expect: 'pass',
    before: {
      0: [stream, { configure: 'gpu-a', key: 'maxBatch', value: 20 }, { configure: 'gpu-b', key: 'maxBatch', value: 20 }],
      1: gpu('gpu-c', 6, 20),
      2: [...gpu('gpu-d', 0, 20), bigGateway],
    },
  },
];
