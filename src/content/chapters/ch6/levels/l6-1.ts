import type { LevelDef } from '../../../../sim';

/**
 * 6-1 READ REPLICA: one primary database is out of capacity. Replicas take the reads, but they
 * trail the primary: the confirmation page that reads a just-submitted order from a replica can
 * miss it (stale read). Read-your-writes routing sends those reads to the primary.
 */
export const level61: LevelDef = {
  id: '6-1',
  codeKey: 'level.6-1.code',
  subtitleKey: 'level.6-1.subtitle',
  briefKey: 'level.6-1.brief',
  hintKey: 'level.6-1.hint',
  grid: { w: 12, h: 7 },
  startMoney: 1100,
  // Money buys the right fix with a little to spare, but not every upgrade at once.
  incomeScale: 0.85,
  slo: { target: 0.99, latencyMs: 300 },
  requirements: [
    { kind: 'hard', key: 'level.6-1.req.ryw' },
    { kind: 'latency', key: 'level.6-1.req.latency' },
    { kind: 'soft', key: 'level.6-1.req.catalog' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'lb', component: 'lb', x: 2, y: 3 },
    { id: 'app-a', component: 'server', x: 4, y: 1, tier: 2 },
    { id: 'app-b', component: 'server', x: 4, y: 3, tier: 2 },
    { id: 'app-c', component: 'server', x: 4, y: 5, tier: 2 },
    { id: 'primary', component: 'primary', x: 10, y: 3 },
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
  unlocked: ['server', 'db-proxy', 'replica'],
  cards: ['read-replica'],
  waves: [
    {
      duration: 30,
      introKey: 'level.6-1.wave1',
      noise: 0.1,
      traffic: [
        { type: 'shop-read', from: 'internet', rate: [[0, 170], [30, 190]] },
        { type: 'order-submit', from: 'internet', rate: [[0, 40], [30, 45]] },
        { type: 'order-confirm', from: 'internet', rate: [[0, 40], [30, 45]] },
      ],
    },
    {
      duration: 40,
      introKey: 'level.6-1.wave2',
      noise: 0.1,
      traffic: [
        { type: 'shop-read', from: 'internet', rate: [[0, 300], [40, 360]] },
        { type: 'order-submit', from: 'internet', rate: [[0, 60], [40, 70]] },
        { type: 'order-confirm', from: 'internet', rate: [[0, 60], [40, 70]] },
      ],
    },
    {
      duration: 40,
      boss: true,
      introKey: 'level.6-1.wave3',
      noise: 0.1,
      traffic: [
        { type: 'shop-read', from: 'internet', rate: [[0, 380], [10, 540], [40, 540]] },
        { type: 'order-submit', from: 'internet', rate: [[0, 70], [10, 95], [40, 95]] },
        { type: 'order-confirm', from: 'internet', rate: [[0, 70], [10, 95], [40, 95]] },
      ],
    },
  ],
};
