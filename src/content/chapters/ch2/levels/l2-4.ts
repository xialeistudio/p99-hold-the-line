import type { LevelDef } from '../../../../sim';

/**
 * 2-4 BULKHEAD: orders and slow analytical reports share one worker pool. When month-end
 * reporting piles up on the reporting database, reports hold workers for seconds each and the
 * pool has none left for orders. A bulkhead reserves a separate pool for the reports: they may
 * saturate their own pool and be rejected, the orders keep theirs.
 */
export const level24: LevelDef = {
  id: '2-4',
  codeKey: 'level.2-4.code',
  subtitleKey: 'level.2-4.subtitle',
  briefKey: 'level.2-4.brief',
  hintKey: 'level.2-4.hint',
  grid: { w: 12, h: 7 },
  startMoney: 450,
  incomeScale: 0.6,
  slo: { target: 0.97, latencyMs: 500 },
  stars: [0.35, 0.55],
  requirements: [
    { kind: 'hard', key: 'level.2-4.req.orders' },
    { kind: 'soft', key: 'level.2-4.req.reports' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'orders-db', component: 'db', x: 9, y: 1 },
    { id: 'reports', component: 'report-db', x: 9, y: 5 },
  ],
  unlocked: ['svc-pool', 'lb'],
  cards: ['bulkhead'],
  waves: [
    {
      duration: 40,
      introKey: 'level.2-4.wave1',
      noise: 0.05,
      traffic: [
        { type: 'order-call', from: 'internet', rate: [[0, 140], [40, 150]] },
        { type: 'report', from: 'internet', rate: [[0, 8], [40, 10]] },
      ],
    },
    {
      duration: 60,
      introKey: 'level.2-4.wave2',
      noise: 0.05,
      traffic: [
        { type: 'order-call', from: 'internet', rate: [[0, 150], [60, 160]] },
        { type: 'report', from: 'internet', rate: [[0, 10], [15, 10], [20, 50], [45, 50], [50, 10], [60, 10]] },
      ],
    },
    {
      duration: 70,
      boss: true,
      introKey: 'level.2-4.wave3',
      noise: 0.05,
      traffic: [
        { type: 'order-call', from: 'internet', rate: [[0, 160], [70, 170]] },
        { type: 'report', from: 'internet', rate: [[0, 10], [10, 10], [15, 70], [50, 70], [55, 10], [70, 10]] },
      ],
    },
  ],
};
