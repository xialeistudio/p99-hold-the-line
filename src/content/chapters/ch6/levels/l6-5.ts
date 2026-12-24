import type { LevelDef } from '../../../../sim';

/**
 * 6-5 TIERING: ten years of orders sit on an expensive online database, but almost every request
 * touches recent orders. The money runs out first. Deleting old data breaks the "keep ten years"
 * requirement; moving it to a cheap, slower archive tier keeps it queryable at a fraction of the cost.
 */
export const level65: LevelDef = {
  id: '6-5',
  codeKey: 'level.6-5.code',
  subtitleKey: 'level.6-5.subtitle',
  briefKey: 'level.6-5.brief',
  hintKey: 'level.6-5.hint',
  grid: { w: 12, h: 7 },
  startMoney: 520,
  slo: { target: 0.99, latencyMs: 500 },
  // The audit fits a small archive with no headroom; full marks need it sized for the spike.
  stars: [0.4, 0.75],
  requirements: [
    { kind: 'hard', key: 'level.6-5.req.retention' },
    { kind: 'latency', key: 'level.6-5.req.latency' },
    { kind: 'soft', key: 'level.6-5.req.history' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'lb', component: 'lb', x: 2, y: 3 },
    { id: 'app-a', component: 'server', x: 5, y: 2, tier: 2 },
    { id: 'app-b', component: 'server', x: 5, y: 4, tier: 2 },
    { id: 'db', component: 'order-db', x: 9, y: 3 },
  ],
  prelinks: [
    ['internet', 'lb'],
    ['lb', 'app-a'],
    ['lb', 'app-b'],
    ['app-a', 'db'],
    ['app-b', 'db'],
  ],
  unlocked: ['server', 'object-archive'],
  cards: ['data-tiering'],
  waves: [
    {
      duration: 30,
      introKey: 'level.6-5.wave1',
      noise: 0.1,
      traffic: [
        { type: 'order-view', from: 'internet', rate: [[0, 180], [30, 190]] },
        { type: 'order-place', from: 'internet', rate: [[0, 40], [30, 45]] },
        { type: 'history-read', from: 'internet', rate: [[0, 12], [30, 14]] },
      ],
    },
    {
      duration: 40,
      introKey: 'level.6-5.wave2',
      noise: 0.1,
      traffic: [
        { type: 'order-view', from: 'internet', rate: [[0, 220], [40, 240]] },
        { type: 'order-place', from: 'internet', rate: [[0, 50], [40, 55]] },
        { type: 'history-read', from: 'internet', rate: [[0, 18], [40, 24]] },
      ],
    },
    {
      duration: 40,
      boss: true,
      introKey: 'level.6-5.wave3',
      noise: 0.1,
      traffic: [
        { type: 'order-view', from: 'internet', rate: [[0, 250], [40, 270]] },
        { type: 'order-place', from: 'internet', rate: [[0, 55], [40, 60]] },
        { type: 'history-read', from: 'internet', rate: [[0, 30], [10, 45], [40, 45]] },
      ],
    },
  ],
};
