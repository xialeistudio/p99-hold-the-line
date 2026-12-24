import type { LevelDef } from '../../../../sim';

/**
 * 10-1 GPU QUEUE: interactive summaries and offline jobs share a few GPUs that take one request at
 * a time. GPU supply is capped (quota) and new GPUs take 25 s to load the model, so what the peak
 * needs has to be there before it starts, and offline work must wait for idle GPUs. In arrival
 * order, a burst of offline jobs sits in front of every user.
 */
export const level101: LevelDef = {
  id: '10-1',
  codeKey: 'level.10-1.code',
  subtitleKey: 'level.10-1.subtitle',
  briefKey: 'level.10-1.brief',
  hintKey: 'level.10-1.hint',
  grid: { w: 12, h: 7 },
  startMoney: 2480,
  slo: { target: 0.9, latencyMs: 6000 },
  stars: [0.5, 0.85],
  requirements: [
    { kind: 'latency', key: 'level.10-1.req.latency' },
    { kind: 'soft', key: 'level.10-1.req.jobs' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  unlocked: ['lb', 'gpu-fixed', 'gpu-asg'],
  quota: { 'gpu-fixed': 3, 'gpu-asg': 1 },
  cards: ['gpu-queue'],
  waves: [
    {
      duration: 45,
      introKey: 'level.10-1.wave1',
      noise: 0.1,
      traffic: [
        { type: 'ai-summary', from: 'internet', rate: [[0, 3], [45, 4.5]] },
        { type: 'ai-batch-job', from: 'internet', rate: [[0, 0.5], [45, 1]] },
      ],
    },
    {
      duration: 60,
      introKey: 'level.10-1.wave2',
      noise: 0.1,
      traffic: [
        { type: 'ai-summary', from: 'internet', rate: [[0, 4], [30, 7], [60, 5]] },
        { type: 'ai-batch-job', from: 'internet', rate: [[0, 1], [20, 1], [21, 9], [35, 9], [36, 1], [60, 1]] },
      ],
    },
    {
      duration: 70,
      boss: true,
      introKey: 'level.10-1.wave3',
      noise: 0.1,
      traffic: [
        { type: 'ai-summary', from: 'internet', rate: [[0, 6], [15, 6], [20, 10.2], [50, 10.2], [55, 5], [70, 5]] },
        { type: 'ai-batch-job', from: 'internet', rate: [[0, 1], [19, 1], [20, 12], [35, 12], [36, 1], [70, 1]] },
      ],
    },
  ],
};
