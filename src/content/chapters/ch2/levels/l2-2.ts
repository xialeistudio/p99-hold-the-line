import type { LevelDef } from '../../../../sim';

/**
 * 2-2 RETRY STORM: the inventory service errors a few percent of calls; retries mask that. But
 * at 80% utilization a short slowdown tips it into congestion, and clients that retry 3x offer
 * it up to 4x the load: it can no longer recover even after the cause is gone. Backoff with jitter
 * is built into the client (as in mature SDKs) and only spreads the retries in time; a retry budget
 * caps how much load retries may add.
 */
export const level22: LevelDef = {
  id: '2-2',
  codeKey: 'level.2-2.code',
  subtitleKey: 'level.2-2.subtitle',
  briefKey: 'level.2-2.brief',
  hintKey: 'level.2-2.hint',
  grid: { w: 12, h: 7 },
  startMoney: 300,
  incomeScale: 0.6,
  slo: { target: 0.965, latencyMs: 300 },
  stars: [0.25, 0.34],
  requirements: [{ kind: 'latency', key: 'level.2-2.req.latency' }],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'app', component: 'svc-retry', x: 4, y: 3, tier: 2, config: { timeoutMs: 1000 } },
    { id: 'inventory', component: 'inventory-svc', x: 9, y: 3 },
  ],
  prelinks: [
    ['internet', 'app'],
    ['app', 'inventory'],
  ],
  unlocked: ['svc-retry', 'lb'],
  cards: ['retry-backoff-budget'],
  waves: [
    {
      duration: 60,
      introKey: 'level.2-2.wave1',
      noise: 0.05,
      traffic: [
        { type: 'checkout-call', from: 'internet', rate: [[0, 146], [60, 154]] },
        { type: 'api', from: 'internet', rate: [[0, 60], [60, 60]] },
      ],
      events: [{ kind: 'dependency-errors', at: 8, duration: 25, target: 'inventory', params: { pct: 12 } }],
    },
    {
      duration: 60,
      introKey: 'level.2-2.wave2',
      noise: 0.05,
      traffic: [
        { type: 'checkout-call', from: 'internet', rate: [[0, 150], [60, 154]] },
        { type: 'api', from: 'internet', rate: [[0, 60], [60, 60]] },
      ],
      events: [{ kind: 'dependency-errors', at: 6, duration: 30, target: 'inventory', params: { pct: 12 } }],
    },
    {
      duration: 60,
      boss: true,
      introKey: 'level.2-2.wave3',
      noise: 0.05,
      traffic: [
        { type: 'checkout-call', from: 'internet', rate: [[0, 150], [60, 154]] },
        { type: 'api', from: 'internet', rate: [[0, 60], [60, 60]] },
      ],
      events: [
        { kind: 'dependency-errors', at: 5, duration: 40, target: 'inventory', params: { pct: 11 } },
        { kind: 'dependency-slow', at: 15, duration: 5.2, target: 'inventory', params: { factor: 2 } },
      ],
    },
  ],
};
