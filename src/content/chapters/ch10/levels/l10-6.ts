import type { LevelDef } from '../../../../sim';

/**
 * 10-6 PEAK INFERENCE (boss): AI support on the day of the big sale, built from scratch. GPU quota
 * cannot carry the peak with one lever: repeated questions, easy questions and overload each need
 * their own (semantic cache, model routing, rate limit), plus a spare for the node that fails.
 */
export const level106: LevelDef = {
  id: '10-6',
  codeKey: 'level.10-6.code',
  subtitleKey: 'level.10-6.subtitle',
  briefKey: 'level.10-6.brief',
  hintKey: 'level.10-6.hint',
  grid: { w: 12, h: 7 },
  startMoney: 2800,
  incomeScale: 0.4,
  slo: { target: 0.93, latencyMs: 2500 },
  stars: [0.5, 0.72],
  latencyLabelKey: 'signal.ttft',
  params: { tpotSloMs: 40 },
  requirements: [
    { kind: 'hard', key: 'level.10-6.req.right' },
    { kind: 'latency', key: 'level.10-6.req.ttft' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  unlocked: ['lb', 'limiter', 'ai-gateway', 'model-router', 'sem-cache', 'gpu-serve', 'gpu-small'],
  quota: { 'gpu-serve': 3, 'gpu-small': 3 },
  cards: ['inference-capacity'],
  waves: [
    {
      duration: 45,
      introKey: 'level.10-6.wave1',
      noise: 0.1,
      traffic: [
        { type: 'ai-faq', from: 'internet', rate: [[0, 15], [45, 30]] },
        { type: 'ai-account', from: 'internet', rate: [[0, 5], [45, 8]] },
        { type: 'ai-hard', from: 'internet', rate: [[0, 2], [45, 3]] },
      ],
    },
    {
      duration: 60,
      introKey: 'level.10-6.wave2',
      noise: 0.1,
      traffic: [
        { type: 'ai-faq', from: 'internet', rate: [[0, 30], [30, 70], [60, 40]] },
        { type: 'ai-account', from: 'internet', rate: [[0, 8], [30, 20], [60, 10]] },
        { type: 'ai-hard', from: 'internet', rate: [[0, 3], [30, 9], [60, 5]] },
      ],
    },
    {
      duration: 60,
      introKey: 'level.10-6.wave3',
      noise: 0.1,
      traffic: [
        { type: 'ai-faq', from: 'internet', rate: [[0, 40], [25, 80], [60, 50]] },
        { type: 'ai-account', from: 'internet', rate: [[0, 10], [25, 25], [60, 12]] },
        { type: 'ai-hard', from: 'internet', rate: [[0, 4], [25, 10], [60, 5]] },
      ],
      events: [{ kind: 'node-down', at: 25, duration: 10 }],
    },
    {
      duration: 75,
      boss: true,
      introKey: 'level.10-6.wave4',
      noise: 0.1,
      traffic: [
        { type: 'ai-faq', from: 'internet', rate: [[0, 40], [10, 40], [15, 340], [55, 340], [60, 50], [75, 50]] },
        { type: 'ai-account', from: 'internet', rate: [[0, 10], [10, 10], [15, 45], [55, 45], [60, 12], [75, 12]] },
        { type: 'ai-hard', from: 'internet', rate: [[0, 4], [10, 4], [15, 14], [55, 14], [60, 4], [75, 4]] },
      ],
      events: [{ kind: 'node-down', at: 45, duration: 12 }],
    },
  ],
};
