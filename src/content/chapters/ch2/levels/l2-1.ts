import type { LevelDef } from '../../../../sim';

/**
 * 2-1 DEADLINE: the recommendation service gets slow. Every product page waits for it while
 * holding a worker (Little's Law: concurrency = rate x time held), the worker pool drains and
 * even requests that never touch recommendations time out. A call timeout frees workers;
 * deadline propagation also cancels work whose answer nobody is waiting for, which matters
 * most when the dependency stalls again and again and must recover quickly in between.
 */
export const level21: LevelDef = {
  id: '2-1',
  codeKey: 'level.2-1.code',
  subtitleKey: 'level.2-1.subtitle',
  briefKey: 'level.2-1.brief',
  hintKey: 'level.2-1.hint',
  grid: { w: 12, h: 7 },
  startMoney: 420,
  incomeScale: 0.6,
  slo: { target: 0.92, latencyMs: 300 },
  stars: [0.2, 0.54],
  requirements: [
    { kind: 'latency', key: 'level.2-1.req.latency' },
    { kind: 'soft', key: 'level.2-1.req.recs' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [{ id: 'recs', component: 'recs-svc', x: 9, y: 3 }],
  unlocked: ['svc', 'lb'],
  cards: ['timeouts-deadlines'],
  waves: [
    {
      duration: 40,
      introKey: 'level.2-1.wave1',
      noise: 0.05,
      traffic: [
        { type: 'api', from: 'internet', rate: [[0, 130], [40, 150]] },
        { type: 'page', from: 'internet', rate: [[0, 40], [40, 45]] },
      ],
    },
    {
      duration: 50,
      introKey: 'level.2-1.wave2',
      noise: 0.05,
      traffic: [
        { type: 'api', from: 'internet', rate: [[0, 170], [50, 190]] },
        { type: 'page', from: 'internet', rate: [[0, 50], [50, 55]] },
      ],
      events: [{ kind: 'dependency-slow', at: 15, duration: 10, target: 'recs', params: { factor: 12 } }],
    },
    {
      duration: 60,
      boss: true,
      introKey: 'level.2-1.wave3',
      noise: 0.05,
      traffic: [
        { type: 'api', from: 'internet', rate: [[0, 200], [60, 230]] },
        { type: 'page', from: 'internet', rate: [[0, 55], [60, 60]] },
      ],
      events: [8, 17, 26, 35, 44].map((at) => ({ kind: 'dependency-slow', at, duration: 2, target: 'recs', params: { factor: 12 } })),
    },
  ],
};
