import type { LevelDef } from '../../../../sim';

/**
 * 5-2 TAIL AT SCALE: a search service that fans every query out to 40 shards. Each shard is
 * slow only 0.3% of the time, yet a request is slow whenever ANY of the 40 is: 1-0.997^40 = 11%.
 * Utilization is low everywhere, so adding capacity does nothing. Tracing shows where the time
 * goes; hedged requests, a result cache or fewer shards cut the tail.
 * Wave 1 is short and light: the tail costs about a quarter of the budget, enough to notice it and
 * still fix it before wave 2.
 */
export const level52: LevelDef = {
  id: '5-2',
  codeKey: 'level.5-2.code',
  subtitleKey: 'level.5-2.subtitle',
  briefKey: 'level.5-2.brief',
  hintKey: 'level.5-2.hint',
  grid: { w: 12, h: 7 },
  startMoney: 700,
  slo: { target: 0.99, latencyMs: 150 },
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'lb', component: 'lb', x: 2, y: 3 },
    { id: 'app-a', component: 'server', x: 5, y: 2, tier: 1 },
    { id: 'app-b', component: 'server', x: 5, y: 4, tier: 1 },
    { id: 'pool', component: 'shard-pool', x: 10, y: 3 },
  ],
  prelinks: [
    ['internet', 'lb'],
    ['lb', 'app-a'],
    ['lb', 'app-b'],
    ['app-a', 'pool'],
    ['app-b', 'pool'],
  ],
  unlocked: ['server', 'cache', 'tracer'],
  cards: ['tail-at-scale'],
  waves: [
    {
      duration: 30,
      introKey: 'level.5-2.wave1',
      noise: 0.08,
      traffic: [{ type: 'read', from: 'internet', rate: [[0, 70], [30, 90]] }],
    },
    {
      duration: 50,
      introKey: 'level.5-2.wave2',
      noise: 0.08,
      traffic: [{ type: 'read', from: 'internet', rate: [[0, 150], [50, 190]] }],
    },
    {
      duration: 60,
      boss: true,
      introKey: 'level.5-2.wave3',
      noise: 0.08,
      traffic: [{ type: 'read', from: 'internet', rate: [[0, 180], [15, 230], [45, 230], [60, 200]] }],
    },
  ],
};
