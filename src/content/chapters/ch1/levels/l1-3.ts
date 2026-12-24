import type { LevelDef } from '../../../../sim';

/**
 * 1-3 HIT RATIO: the database becomes the bottleneck. Adding app servers does nothing for it;
 * a cache in front of the database takes most reads off it, and the hit ratio sets the tail.
 */
export const level13: LevelDef = {
  id: '1-3',
  codeKey: 'level.1-3.code',
  subtitleKey: 'level.1-3.subtitle',
  briefKey: 'level.1-3.brief',
  hintKey: 'level.1-3.hint',
  grid: { w: 12, h: 7 },
  startMoney: 400,
  slo: { target: 0.99, latencyMs: 200 },
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'lb', component: 'lb', x: 2, y: 3 },
    { id: 'app-a', component: 'server', x: 5, y: 2, tier: 1 },
    { id: 'app-b', component: 'server', x: 5, y: 4, tier: 1 },
    { id: 'db', component: 'db', x: 10, y: 3 },
  ],
  prelinks: [
    ['internet', 'lb'],
    ['lb', 'app-a'],
    ['lb', 'app-b'],
    ['app-a', 'db'],
    ['app-b', 'db'],
  ],
  unlocked: ['server', 'cache'],
  cards: ['cache-aside'],
  waves: [
    {
      duration: 40,
      introKey: 'level.1-3.wave1',
      noise: 0.1,
      traffic: [{ type: 'read', from: 'internet', rate: [[0, 200], [40, 230]] }],
    },
    {
      duration: 50,
      introKey: 'level.1-3.wave2',
      noise: 0.1,
      traffic: [{ type: 'read', from: 'internet', rate: [[0, 250], [50, 310]] }],
    },
    {
      duration: 50,
      boss: true,
      introKey: 'level.1-3.wave3',
      noise: 0.1,
      traffic: [{ type: 'read', from: 'internet', rate: [[0, 300], [15, 460], [50, 460]] }],
    },
  ],
};
