import type { LevelDef } from '../../../../sim';

/**
 * 6-2 SHARDING: the write rate has outgrown the largest single primary, and replicas cannot help
 * writes. Splitting the data across shards works only with a good shard key (a time range piles
 * every new order on the newest shard) and globally unique IDs (per-shard auto-increment collides).
 */
export const level62: LevelDef = {
  id: '6-2',
  codeKey: 'level.6-2.code',
  subtitleKey: 'level.6-2.subtitle',
  briefKey: 'level.6-2.brief',
  hintKey: 'level.6-2.hint',
  grid: { w: 12, h: 7 },
  startMoney: 1250,
  // Money buys the right fix with a little to spare, but not every upgrade at once.
  incomeScale: 0.65,
  slo: { target: 0.99, latencyMs: 300 },
  requirements: [
    { kind: 'hard', key: 'level.6-2.req.id' },
    { kind: 'hard', key: 'level.6-2.req.orders' },
    { kind: 'latency', key: 'level.6-2.req.latency' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'lb', component: 'lb', x: 2, y: 3 },
    { id: 'app-a', component: 'server', x: 4, y: 1, tier: 2 },
    { id: 'app-b', component: 'server', x: 4, y: 3, tier: 2 },
    { id: 'app-c', component: 'server', x: 4, y: 5, tier: 2 },
    { id: 'primary', component: 'primary', x: 11, y: 3, tier: 1 },
  ],
  prelinks: [
    ['internet', 'lb'],
    ['lb', 'app-a'],
    ['lb', 'app-b'],
    ['lb', 'app-c'],
    ['app-a', 'primary'],
    ['app-b', 'primary'],
    ['app-c', 'primary'],
  ],
  unlocked: ['server', 'db-proxy', 'replica', 'shard-router', 'shard'],
  cards: ['sharding'],
  waves: [
    {
      duration: 30,
      introKey: 'level.6-2.wave1',
      noise: 0.1,
      traffic: [
        { type: 'order-submit', from: 'internet', rate: [[0, 290], [30, 310]] },
        { type: 'orders-by-user', from: 'internet', rate: [[0, 90], [30, 100]] },
      ],
    },
    {
      duration: 40,
      introKey: 'level.6-2.wave2',
      noise: 0.1,
      traffic: [
        { type: 'order-submit', from: 'internet', rate: [[0, 360], [40, 420]] },
        { type: 'orders-by-user', from: 'internet', rate: [[0, 120], [40, 140]] },
      ],
    },
    {
      duration: 40,
      boss: true,
      introKey: 'level.6-2.wave3',
      noise: 0.1,
      traffic: [
        { type: 'order-submit', from: 'internet', rate: [[0, 400], [10, 580], [40, 580]] },
        { type: 'orders-by-user', from: 'internet', rate: [[0, 130], [10, 200], [40, 200]] },
      ],
    },
  ],
};
