import type { LevelDef } from '../../../../sim';

/**
 * 10-2 BATCHING: the GPUs of 10-1 cannot carry a multiple of the traffic one request at a time.
 * Batching trades a little time per token for several times the throughput. How the batch is formed
 * matters: request-level batching makes short answers wait for the batch to fill and then for its
 * longest answer; continuous batching reschedules after every token, so finished requests leave and
 * new ones take their slot.
 */
export const level102: LevelDef = {
  id: '10-2',
  codeKey: 'level.10-2.code',
  subtitleKey: 'level.10-2.subtitle',
  briefKey: 'level.10-2.brief',
  hintKey: 'level.10-2.hint',
  grid: { w: 12, h: 7 },
  startMoney: 990,
  incomeScale: 0.56,
  slo: { target: 0.95, latencyMs: 10500 },
  stars: [0.4, 0.9],
  requirements: [
    { kind: 'latency', key: 'level.10-2.req.latency' },
    { kind: 'soft', key: 'level.10-2.req.tokens' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'lb', component: 'lb', x: 3, y: 3 },
    { id: 'gpu-a', component: 'gpu-node', x: 7, y: 2 },
    { id: 'gpu-b', component: 'gpu-node', x: 7, y: 4 },
  ],
  prelinks: [
    ['internet', 'lb'],
    ['lb', 'gpu-a'],
    ['lb', 'gpu-b'],
  ],
  unlocked: ['lb', 'gpu-node'],
  quota: { 'gpu-node': 3 },
  cards: ['continuous-batching'],
  waves: [
    {
      duration: 35,
      introKey: 'level.10-2.wave1',
      noise: 0.1,
      traffic: [
        { type: 'ai-short', from: 'internet', rate: [[0, 4], [35, 7]] },
        { type: 'ai-long', from: 'internet', rate: [[0, 0.5], [35, 1]] },
      ],
    },
    {
      duration: 60,
      introKey: 'level.10-2.wave2',
      noise: 0.1,
      traffic: [
        { type: 'ai-short', from: 'internet', rate: [[0, 8], [10, 22], [40, 22], [60, 12]] },
        { type: 'ai-long', from: 'internet', rate: [[0, 2], [10, 6], [40, 6], [60, 3]] },
      ],
    },
    {
      duration: 60,
      boss: true,
      introKey: 'level.10-2.wave3',
      noise: 0.1,
      traffic: [
        { type: 'ai-short', from: 'internet', rate: [[0, 15], [10, 15], [15, 38], [45, 38], [50, 15], [60, 15]] },
        { type: 'ai-long', from: 'internet', rate: [[0, 4], [10, 4], [15, 10], [45, 10], [50, 4], [60, 4]] },
      ],
    },
  ],
};
