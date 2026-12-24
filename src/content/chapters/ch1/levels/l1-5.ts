import type { LevelDef } from '../../../../sim';

/**
 * 1-5 HEADROOM (chapter boss): a launch-day flash crowd plus an instance failure at the peak.
 * Capacity planned for exactly the forecast peak fails; the plan needs headroom for both the
 * tail-latency knee and the loss of an instance (N+1), or a pre-scaled autoscaling minimum.
 */
export const level15: LevelDef = {
  id: '1-5',
  codeKey: 'level.1-5.code',
  subtitleKey: 'level.1-5.subtitle',
  briefKey: 'level.1-5.brief',
  hintKey: 'level.1-5.hint',
  grid: { w: 12, h: 7 },
  // Built from scratch (chapter boss): only the database is inherited. 1410 = the old 700 plus
  // what the previously prebuilt lb, two tier-2 servers and cache cost (150 + 2 x 220 + 120).
  startMoney: 1410,
  slo: { target: 0.99, latencyMs: 200 },
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [{ id: 'db', component: 'db', x: 10, y: 3 }],
  unlocked: ['server', 'lb', 'cache', 'asg'],
  cards: ['headroom'],
  waves: [
    {
      duration: 40,
      introKey: 'level.1-5.wave1',
      noise: 0.1,
      traffic: [{ type: 'read', from: 'internet', rate: [[0, 260], [40, 300]] }],
    },
    {
      duration: 50,
      introKey: 'level.1-5.wave2',
      noise: 0.1,
      traffic: [{ type: 'read', from: 'internet', rate: [[0, 320], [50, 420]] }],
    },
    {
      duration: 60,
      boss: true,
      introKey: 'level.1-5.wave3',
      noise: 0.1,
      traffic: [{ type: 'read', from: 'internet', rate: [[0, 320], [10, 320], [15, 800], [45, 800], [60, 400]] }],
      events: [{ kind: 'node-down', at: 25, duration: 20, target: 'busiest' }],
    },
  ],
};
