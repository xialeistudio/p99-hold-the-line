import type { LevelDef } from '../../../../sim';

/**
 * 7-1 WINDOWING: a live sales dashboard sums up the order table on every refresh, on the database
 * that also takes the orders. The table only grows, so every scan costs more than the last. A bigger
 * primary loses that race. A stream job adds each order to a window as it happens and the dashboard
 * reads one finished row per key.
 */
export const level71: LevelDef = {
  id: '7-1',
  codeKey: 'level.7-1.code',
  subtitleKey: 'level.7-1.subtitle',
  briefKey: 'level.7-1.brief',
  hintKey: 'level.7-1.hint',
  grid: { w: 12, h: 7 },
  startMoney: 520,
  incomeScale: 1.05,
  slo: { target: 0.99, latencyMs: 300 },
  requirements: [
    { kind: 'latency', key: 'level.7-1.req.latency' },
    { kind: 'hard', key: 'level.7-1.req.fresh' },
    { kind: 'soft', key: 'level.7-1.req.steps' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'lb', component: 'lb', x: 2, y: 3 },
    { id: 'app-a', component: 'server', x: 4, y: 2, tier: 2 },
    { id: 'app-b', component: 'server', x: 4, y: 4, tier: 2 },
    { id: 'orders', component: 'primary', x: 7, y: 3 },
    { id: 'log', component: 'event-log', x: 9, y: 3 },
  ],
  prelinks: [
    ['internet', 'lb'],
    ['lb', 'app-a'],
    ['lb', 'app-b'],
    ['app-a', 'orders'],
    ['app-b', 'orders'],
    ['orders', 'log'],
  ],
  unlocked: ['stream-window', 'result-store', 'db-proxy', 'replica'],
  cards: ['stream-windowing'],
  // Aggregating the raw rows costs one extra read per 1,000 orders; results may trail by 8 s.
  params: { scanRowCost: 0.001, scanUnitMs: 7.5, boardMaxLagSec: 8, streamKeys: 600 },
  waves: [
    {
      duration: 40,
      introKey: 'level.7-1.wave1',
      noise: 0.1,
      traffic: [
        { type: 'order-place', from: 'internet', rate: [[0, 150], [40, 150]] },
        { type: 'board-query', from: 'internet', rate: [[0, 6], [40, 6]] },
      ],
    },
    {
      duration: 45,
      introKey: 'level.7-1.wave2',
      noise: 0.1,
      traffic: [
        { type: 'order-place', from: 'internet', rate: [[0, 190], [45, 190]] },
        { type: 'board-query', from: 'internet', rate: [[0, 10], [45, 10]] },
      ],
    },
    {
      duration: 60,
      boss: true,
      introKey: 'level.7-1.wave3',
      noise: 0.1,
      traffic: [
        { type: 'order-place', from: 'internet', rate: [[0, 210], [60, 240]] },
        { type: 'board-query', from: 'internet', rate: [[0, 12], [60, 12]] },
      ],
    },
  ],
};
