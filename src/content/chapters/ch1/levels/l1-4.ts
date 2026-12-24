import type { LevelDef } from '../../../../sim';

/**
 * 1-4 AUTOSCALING: the inherited fleet is sized for peak and burns money all day.
 * Autoscaling follows demand but lags behind fast ramps; reserved baseline + autoscaled burst
 * (or a raised minimum before a known peak) is the real practice.
 */
export const level14: LevelDef = {
  id: '1-4',
  codeKey: 'level.1-4.code',
  subtitleKey: 'level.1-4.subtitle',
  briefKey: 'level.1-4.brief',
  hintKey: 'level.1-4.hint',
  grid: { w: 12, h: 7 },
  startMoney: 500,
  incomeScale: 0.8,
  slo: { target: 0.99, latencyMs: 200 },
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'lb', component: 'lb', x: 2, y: 3 },
    { id: 'app-a', component: 'server', x: 6, y: 0, tier: 2 },
    { id: 'app-b', component: 'server', x: 6, y: 2, tier: 2 },
    { id: 'app-c', component: 'server', x: 6, y: 4, tier: 2 },
    { id: 'app-d', component: 'server', x: 6, y: 6, tier: 2 },
  ],
  prelinks: [
    ['internet', 'lb'],
    ['lb', 'app-a'],
    ['lb', 'app-b'],
    ['lb', 'app-c'],
    ['lb', 'app-d'],
  ],
  unlocked: ['server', 'asg'],
  cards: ['autoscaling'],
  waves: [
    {
      // A compressed day: quiet night, daytime peak, quiet evening.
      duration: 60,
      introKey: 'level.1-4.wave1',
      noise: 0.1,
      traffic: [{ type: 'browse', from: 'internet', rate: [[0, 80], [30, 360], [40, 360], [60, 80]] }],
    },
    {
      duration: 60,
      introKey: 'level.1-4.wave2',
      noise: 0.1,
      traffic: [{ type: 'browse', from: 'internet', rate: [[0, 100], [30, 440], [40, 440], [60, 100]] }],
    },
    {
      duration: 60,
      boss: true,
      introKey: 'level.1-4.wave3',
      noise: 0.1,
      // A marketing push: traffic jumps faster than new instances can warm up.
      traffic: [{ type: 'browse', from: 'internet', rate: [[0, 120], [10, 120], [16, 560], [40, 560], [60, 150]] }],
    },
  ],
};
