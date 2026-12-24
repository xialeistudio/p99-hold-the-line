import type { LevelDef } from '../../../../sim';

/**
 * 5-1 BLIND SPOT: a system inherited with no telemetry (fog of war). Latency creeps up and the
 * app tier looks like the culprit, but the hidden bottleneck is the database. Telemetry costs
 * money, so the player must decide what to instrument, then fix what the numbers show.
 */
export const level51: LevelDef = {
  id: '5-1',
  codeKey: 'level.5-1.code',
  subtitleKey: 'level.5-1.subtitle',
  briefKey: 'level.5-1.brief',
  hintKey: 'level.5-1.hint',
  grid: { w: 12, h: 7 },
  startMoney: 500,
  slo: { target: 0.99, latencyMs: 200 },
  params: { fog: true },
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'lb', component: 'lb', x: 2, y: 3 },
    { id: 'app-a', component: 'obs-app', x: 5, y: 2, tier: 1 },
    { id: 'app-b', component: 'obs-app', x: 5, y: 4, tier: 1 },
    { id: 'db', component: 'obs-db', x: 9, y: 3 },
  ],
  prelinks: [
    ['internet', 'lb'],
    ['lb', 'app-a'],
    ['lb', 'app-b'],
    ['app-a', 'db'],
    ['app-b', 'db'],
  ],
  unlocked: ['obs-app', 'cache'],
  cards: ['golden-signals'],
  waves: [
    {
      duration: 40,
      introKey: 'level.5-1.wave1',
      noise: 0.08,
      traffic: [{ type: 'read', from: 'internet', rate: [[0, 170], [40, 200]] }],
    },
    {
      duration: 50,
      introKey: 'level.5-1.wave2',
      noise: 0.08,
      traffic: [{ type: 'read', from: 'internet', rate: [[0, 190], [50, 245]] }],
    },
    {
      duration: 50,
      introKey: 'level.5-1.wave3',
      noise: 0.08,
      traffic: [{ type: 'read', from: 'internet', rate: [[0, 250], [50, 310]] }],
    },
  ],
};
