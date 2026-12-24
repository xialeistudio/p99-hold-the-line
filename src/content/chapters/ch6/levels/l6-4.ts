import type { LevelDef } from '../../../../sim';

/**
 * 6-4 HOT SHARD: sharding by seller hashes the data evenly, but traffic is not even: one giant
 * seller sends half of all requests to a single shard. More or bigger shards do not fix skew.
 * Cache the hot reads, pin the giant tenant to a dedicated shard (directory-based sharding), or
 * salt its keys across shards (and pay for scatter reads).
 */
export const level64: LevelDef = {
  id: '6-4',
  codeKey: 'level.6-4.code',
  subtitleKey: 'level.6-4.subtitle',
  briefKey: 'level.6-4.brief',
  hintKey: 'level.6-4.hint',
  grid: { w: 12, h: 7 },
  startMoney: 750,
  // Money buys the right fix with a little to spare, but not every upgrade at once.
  incomeScale: 0.8,
  slo: { target: 0.99, latencyMs: 300 },
  // The cache or a dedicated shard alone leaves half of the skew in place: full marks take both.
  stars: [0.5, 0.9],
  requirements: [
    { kind: 'latency', key: 'level.6-4.req.latency' },
    { kind: 'hard', key: 'level.6-4.req.orders' },
    { kind: 'soft', key: 'level.6-4.req.cache' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'lb', component: 'lb', x: 2, y: 3 },
    { id: 'app-a', component: 'server', x: 4, y: 1, tier: 2 },
    { id: 'app-b', component: 'server', x: 4, y: 3, tier: 2 },
    { id: 'app-c', component: 'server', x: 4, y: 5, tier: 2 },
    { id: 'router', component: 'directory-router', x: 8, y: 3 },
    { id: 'shard-a', component: 'shard', x: 10, y: 0, tier: 1 },
    { id: 'shard-b', component: 'shard', x: 10, y: 2, tier: 1 },
    { id: 'shard-c', component: 'shard', x: 10, y: 4, tier: 1 },
    { id: 'shard-d', component: 'shard', x: 10, y: 6, tier: 1 },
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
    ['router', 'shard-d'],
  ],
  unlocked: ['server', 'shard', 'read-cache'],
  cards: ['hot-shard'],
  waves: [
    {
      duration: 30,
      introKey: 'level.6-4.wave1',
      noise: 0.1,
      traffic: [
        { type: 'seller-read', from: 'internet', rate: [[0, 280], [30, 300]] },
        { type: 'seller-write', from: 'internet', rate: [[0, 110], [30, 120]] },
      ],
    },
    {
      duration: 40,
      introKey: 'level.6-4.wave2',
      noise: 0.1,
      traffic: [
        { type: 'seller-read', from: 'internet', rate: [[0, 380], [40, 430]] },
        { type: 'seller-write', from: 'internet', rate: [[0, 150], [40, 170]] },
      ],
    },
    {
      duration: 40,
      boss: true,
      introKey: 'level.6-4.wave3',
      noise: 0.1,
      traffic: [
        { type: 'seller-read', from: 'internet', rate: [[0, 400], [10, 480], [40, 480]] },
        { type: 'seller-write', from: 'internet', rate: [[0, 160], [10, 310], [40, 310]] },
      ],
    },
  ],
};
