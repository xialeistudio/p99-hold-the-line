import type { LevelDef } from '../../../../sim';

/**
 * 2-5 LOAD SHEDDING: a sale sends more traffic than the system can serve, and the dependencies
 * behind it cannot be scaled in time. Accepting everything makes every request slow and ends
 * with all of them timing out (goodput collapses). A rate limiter at the edge rejects the excess
 * fast; prioritising checkout over browsing and degrading optional features keep the part that
 * earns money alive.
 */
export const level25: LevelDef = {
  id: '2-5',
  codeKey: 'level.2-5.code',
  subtitleKey: 'level.2-5.subtitle',
  briefKey: 'level.2-5.brief',
  hintKey: 'level.2-5.hint',
  grid: { w: 12, h: 7 },
  startMoney: 300,
  incomeScale: 0.4,
  slo: { target: 0.92, latencyMs: 400 },
  stars: [0.3, 0.5],
  requirements: [
    { kind: 'hard', key: 'level.2-5.req.orders' },
    { kind: 'soft', key: 'level.2-5.req.browse' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'app', component: 'svc-shed', x: 5, y: 3, tier: 1 },
    { id: 'orders-db', component: 'db', x: 9, y: 1 },
    { id: 'recs', component: 'recs-cluster', x: 9, y: 5 },
  ],
  prelinks: [
    ['internet', 'app'],
    ['app', 'orders-db'],
    ['app', 'recs'],
  ],
  unlocked: ['limiter', 'svc-shed', 'lb'],
  cards: ['load-shedding'],
  waves: [
    {
      duration: 40,
      introKey: 'level.2-5.wave1',
      noise: 0.05,
      traffic: [
        { type: 'page', from: 'internet', rate: [[0, 250], [40, 300]] },
        { type: 'order-call', from: 'internet', rate: [[0, 120], [40, 140]] },
      ],
    },
    {
      duration: 50,
      introKey: 'level.2-5.wave2',
      noise: 0.05,
      traffic: [
        { type: 'page', from: 'internet', rate: [[0, 300], [20, 500], [50, 560]] },
        { type: 'order-call', from: 'internet', rate: [[0, 150], [50, 200]] },
      ],
    },
    {
      duration: 60,
      boss: true,
      introKey: 'level.2-5.wave3',
      noise: 0.05,
      traffic: [
        { type: 'page', from: 'internet', rate: [[0, 400], [10, 400], [14, 900], [50, 900], [54, 400], [60, 400]] },
        { type: 'order-call', from: 'internet', rate: [[0, 180], [10, 180], [14, 260], [50, 260], [54, 180], [60, 180]] },
      ],
    },
  ],
};
