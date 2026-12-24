import type { LevelDef } from '../../../../sim';

/**
 * 2-6 FLASH SALE (boss): one product, a huge crowd, one database row.
 * Wave 1: the hot key expires and every request misses at once (cache breakdown).
 * Wave 2: many keys expire together (cache avalanche) while a scraper asks for ids that do not
 * exist (cache penetration). Wave 3: the sale opens; far more purchases arrive than the single
 * stock row can take, and everything above must be turned away before it reaches the row
 * (funnel), while the three cache failure modes strike again.
 */
export const level26: LevelDef = {
  id: '2-6',
  codeKey: 'level.2-6.code',
  subtitleKey: 'level.2-6.subtitle',
  briefKey: 'level.2-6.brief',
  hintKey: 'level.2-6.hint',
  grid: { w: 12, h: 7 },
  startMoney: 300,
  incomeScale: 0.5,
  slo: { target: 0.95, latencyMs: 400 },
  stars: [0.45, 0.7],
  requirements: [
    { kind: 'hard', key: 'level.2-6.req.stock' },
    { kind: 'latency', key: 'level.2-6.req.latency' },
    { kind: 'soft', key: 'level.2-6.req.browse' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'app', component: 'svc-shed', x: 3, y: 3, tier: 2 },
    { id: 'cache', component: 'kv-cache', x: 6, y: 1 },
    { id: 'db', component: 'db', x: 9, y: 1 },
    { id: 'stock', component: 'stock-svc', x: 9, y: 5 },
  ],
  prelinks: [
    ['internet', 'app'],
    ['app', 'cache'],
    ['cache', 'db'],
    ['app', 'stock'],
  ],
  unlocked: ['funnel'],
  cards: ['flash-sale'],
  waves: [
    {
      duration: 45,
      introKey: 'level.2-6.wave1',
      noise: 0.05,
      traffic: [
        { type: 'view', from: 'internet', rate: [[0, 340], [45, 360]] },
        { type: 'probe', from: 'internet', rate: [[0, 30], [45, 30]] },
        { type: 'buy', from: 'internet', rate: [[0, 20], [45, 30]] },
      ],
      events: [{ kind: 'cache-expire-hot', at: 15, duration: 6 }],
    },
    {
      duration: 50,
      introKey: 'level.2-6.wave2',
      noise: 0.05,
      traffic: [
        { type: 'view', from: 'internet', rate: [[0, 440], [50, 460]] },
        { type: 'probe', from: 'internet', rate: [[0, 30], [10, 30], [14, 250], [40, 250], [44, 30], [50, 30]] },
        { type: 'buy', from: 'internet', rate: [[0, 30], [50, 40]] },
      ],
      events: [{ kind: 'cache-expire-all', at: 22, duration: 10 }],
    },
    {
      duration: 60,
      boss: true,
      introKey: 'level.2-6.wave3',
      noise: 0.05,
      traffic: [
        { type: 'view', from: 'internet', rate: [[0, 470], [60, 500]] },
        { type: 'probe', from: 'internet', rate: [[0, 30], [10, 30], [14, 200], [45, 200], [49, 30], [60, 30]] },
        { type: 'buy', from: 'internet', rate: [[0, 30], [14, 30], [18, 600], [42, 600], [46, 30], [60, 30]] },
      ],
      events: [
        { kind: 'cache-expire-all', at: 12, duration: 10 },
        { kind: 'cache-expire-hot', at: 28, duration: 6 },
      ],
    },
  ],
};
