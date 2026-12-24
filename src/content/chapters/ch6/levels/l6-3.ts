import type { LevelDef } from '../../../../sim';

/**
 * 6-3 SCATTER-GATHER: orders are sharded by user. A new "look up an order by its number" feature
 * is keyed on something else, so every lookup is broadcast to all shards: load x N and the tail of
 * the slowest shard. Adding shards makes it worse. A search index / secondary index fed by change
 * data capture (CDC) answers lookups without touching the shards.
 */
export const level63: LevelDef = {
  id: '6-3',
  codeKey: 'level.6-3.code',
  subtitleKey: 'level.6-3.subtitle',
  briefKey: 'level.6-3.brief',
  hintKey: 'level.6-3.hint',
  grid: { w: 12, h: 7 },
  startMoney: 700,
  // Money buys the right fix with a little to spare, but not every upgrade at once.
  incomeScale: 0.7,
  slo: { target: 0.99, latencyMs: 300 },
  stars: [0.5, 0.8],
  requirements: [
    { kind: 'latency', key: 'level.6-3.req.latency' },
    { kind: 'hard', key: 'level.6-3.req.lookup' },
    { kind: 'soft', key: 'level.6-3.req.lag' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'lb', component: 'lb', x: 2, y: 3 },
    { id: 'app-a', component: 'server', x: 4, y: 1, tier: 2 },
    { id: 'app-b', component: 'server', x: 4, y: 3, tier: 2 },
    { id: 'app-c', component: 'server', x: 4, y: 5, tier: 2 },
    { id: 'router', component: 'shard-router', x: 7, y: 3, config: { shardKey: 'user-id', idScheme: 'snowflake' } },
    { id: 'shard-a', component: 'shard', x: 10, y: 1, tier: 1 },
    { id: 'shard-b', component: 'shard', x: 10, y: 3, tier: 1 },
    { id: 'shard-c', component: 'shard', x: 10, y: 5, tier: 1 },
  ],
  prelinks: [
    ['internet', 'lb'],
    ['lb', 'app-a'],
    ['lb', 'app-b'],
    ['lb', 'app-c'],
    ['app-a', 'router'],
    ['app-b', 'router'],
    ['app-c', 'router'],
    ['router', 'shard-a'],
    ['router', 'shard-b'],
    ['router', 'shard-c'],
  ],
  unlocked: ['server', 'shard', 'search-index'],
  cards: ['scatter-gather'],
  waves: [
    {
      duration: 30,
      introKey: 'level.6-3.wave1',
      noise: 0.1,
      traffic: [
        { type: 'order-submit', from: 'internet', rate: [[0, 220], [30, 240]] },
        { type: 'orders-by-user', from: 'internet', rate: [[0, 130], [30, 150]] },
        { type: 'order-lookup', from: 'internet', rate: [[0, 110], [30, 162]] },
      ],
    },
    {
      duration: 40,
      introKey: 'level.6-3.wave2',
      noise: 0.1,
      traffic: [
        { type: 'order-submit', from: 'internet', rate: [[0, 240], [40, 260]] },
        { type: 'orders-by-user', from: 'internet', rate: [[0, 150], [40, 160]] },
        { type: 'order-lookup', from: 'internet', rate: [[0, 120], [40, 170]] },
      ],
    },
    {
      duration: 40,
      boss: true,
      introKey: 'level.6-3.wave3',
      noise: 0.1,
      traffic: [
        { type: 'order-submit', from: 'internet', rate: [[0, 250], [40, 270]] },
        { type: 'orders-by-user', from: 'internet', rate: [[0, 160], [40, 170]] },
        { type: 'order-lookup', from: 'internet', rate: [[0, 170], [10, 300], [40, 300]] },
      ],
    },
  ],
};
