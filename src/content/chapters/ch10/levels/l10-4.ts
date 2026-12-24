import type { LevelDef } from '../../../../sim';

/**
 * 10-4 MODEL ROUTING: nine questions in ten are easy, one needs real reasoning. The large model
 * alone runs out of GPUs, the small model alone answers the hard questions wrongly while every
 * dashboard stays green. A router (or a cascade) sends each question to the model it needs.
 */
export const level104: LevelDef = {
  id: '10-4',
  codeKey: 'level.10-4.code',
  subtitleKey: 'level.10-4.subtitle',
  briefKey: 'level.10-4.brief',
  hintKey: 'level.10-4.hint',
  grid: { w: 12, h: 7 },
  startMoney: 680,
  incomeScale: 0.5,
  slo: { target: 0.95, latencyMs: 4000 },
  stars: [0.6, 0.8],
  latencyLabelKey: 'signal.ttft',
  params: { tpotSloMs: 40 },
  requirements: [
    { kind: 'hard', key: 'level.10-4.req.quality' },
    { kind: 'latency', key: 'level.10-4.req.ttft' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'gateway', component: 'ai-gateway', x: 2, y: 3, tier: 1, config: { responseMode: 'stream' } },
    { id: 'router', component: 'model-router', x: 4, y: 3 },
    { id: 'gpu-a', component: 'gpu-serve', x: 9, y: 2 },
  ],
  prelinks: [
    ['internet', 'gateway'],
    ['gateway', 'router'],
    ['router', 'gpu-a'],
  ],
  unlocked: ['gpu-serve', 'gpu-small'],
  quota: { 'gpu-serve': 3, 'gpu-small': 3 },
  cards: ['model-routing'],
  waves: [
    {
      duration: 45,
      introKey: 'level.10-4.wave1',
      noise: 0.1,
      traffic: [
        { type: 'ai-easy', from: 'internet', rate: [[0, 15], [45, 25]] },
        { type: 'ai-hard', from: 'internet', rate: [[0, 2], [45, 3]] },
      ],
    },
    {
      duration: 60,
      introKey: 'level.10-4.wave2',
      noise: 0.1,
      traffic: [
        { type: 'ai-easy', from: 'internet', rate: [[0, 25], [30, 70], [60, 40]] },
        { type: 'ai-hard', from: 'internet', rate: [[0, 3], [30, 8], [60, 5]] },
      ],
    },
    {
      duration: 60,
      boss: true,
      introKey: 'level.10-4.wave3',
      noise: 0.1,
      traffic: [
        { type: 'ai-easy', from: 'internet', rate: [[0, 40], [10, 40], [15, 125], [45, 125], [50, 50], [60, 50]] },
        { type: 'ai-hard', from: 'internet', rate: [[0, 5], [10, 5], [15, 14], [45, 14], [50, 5], [60, 5]] },
      ],
    },
  ],
};
