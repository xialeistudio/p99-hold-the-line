import type { LevelDef } from '../../../../sim';

/**
 * 10-5 SEMANTIC CACHE: a support assistant hears the same questions in endless wordings, plus "where
 * is my order". Matching the exact text rarely hits; matching by meaning hits often, but too loose a
 * threshold, or sharing answers to personal questions, hands out wrong answers.
 */
export const level105: LevelDef = {
  id: '10-5',
  codeKey: 'level.10-5.code',
  subtitleKey: 'level.10-5.subtitle',
  briefKey: 'level.10-5.brief',
  hintKey: 'level.10-5.hint',
  grid: { w: 12, h: 7 },
  startMoney: 1000,
  incomeScale: 0.7,
  slo: { target: 0.95, latencyMs: 2000 },
  stars: [0.5, 0.9],
  latencyLabelKey: 'signal.ttft',
  params: { tpotSloMs: 40 },
  requirements: [
    { kind: 'hard', key: 'level.10-5.req.right' },
    { kind: 'latency', key: 'level.10-5.req.ttft' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'gateway', component: 'ai-gateway', x: 2, y: 3, tier: 1, config: { responseMode: 'stream' } },
    { id: 'gpu-a', component: 'gpu-serve', x: 9, y: 2 },
    { id: 'gpu-b', component: 'gpu-serve', x: 9, y: 4 },
  ],
  prelinks: [
    ['internet', 'gateway'],
    ['gateway', 'gpu-a'],
    ['gateway', 'gpu-b'],
  ],
  unlocked: ['gpu-serve', 'exact-cache', 'sem-cache'],
  quota: { 'gpu-serve': 3 },
  cards: ['semantic-cache'],
  waves: [
    {
      duration: 45,
      introKey: 'level.10-5.wave1',
      noise: 0.1,
      traffic: [
        { type: 'ai-faq', from: 'internet', rate: [[0, 10], [45, 20]] },
        { type: 'ai-account', from: 'internet', rate: [[0, 3], [45, 5]] },
      ],
    },
    {
      duration: 60,
      introKey: 'level.10-5.wave2',
      noise: 0.1,
      traffic: [
        { type: 'ai-faq', from: 'internet', rate: [[0, 20], [30, 50], [60, 30]] },
        { type: 'ai-account', from: 'internet', rate: [[0, 4], [30, 10], [60, 6]] },
      ],
    },
    {
      duration: 60,
      boss: true,
      introKey: 'level.10-5.wave3',
      noise: 0.1,
      traffic: [
        { type: 'ai-faq', from: 'internet', rate: [[0, 30], [8, 30], [12, 140], [45, 140], [50, 30], [60, 30]] },
        { type: 'ai-account', from: 'internet', rate: [[0, 6], [8, 6], [12, 18], [45, 18], [50, 6], [60, 6]] },
      ],
    },
  ],
};
