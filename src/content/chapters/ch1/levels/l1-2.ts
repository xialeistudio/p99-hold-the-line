import type { LevelDef } from '../../../../sim';

/** 1-2 One is not enough: load balancing, horizontal scaling, health checks (boss: a server dies). */
export const level12: LevelDef = {
  id: '1-2',
  codeKey: 'level.1-2.code',
  subtitleKey: 'level.1-2.subtitle',
  briefKey: 'level.1-2.brief',
  hintKey: 'level.1-2.hint',
  grid: { w: 12, h: 7 },
  startMoney: 500,
  slo: { target: 0.99, latencyMs: 200 },
  // N+1 survives the failure; full marks need smaller failure domains, so one dead server takes less with it.
  stars: [0.5, 0.77],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  cards: ['load-balancing'],
  unlocked: ['server', 'lb'],
  waves: [
    {
      duration: 40,
      introKey: 'level.1-2.wave1',
      noise: 0.1,
      traffic: [{ type: 'api', from: 'internet', rate: [[0, 140], [40, 160]] }],
    },
    {
      duration: 50,
      introKey: 'level.1-2.wave2',
      noise: 0.1,
      traffic: [{ type: 'api', from: 'internet', rate: [[0, 200], [50, 300]] }],
    },
    {
      duration: 50,
      introKey: 'level.1-2.wave3',
      noise: 0.1,
      traffic: [{ type: 'api', from: 'internet', rate: [[0, 330], [50, 360]] }],
    },
    {
      duration: 60,
      boss: true,
      introKey: 'level.1-2.wave4',
      noise: 0.1,
      traffic: [{ type: 'api', from: 'internet', rate: [[0, 380], [60, 400]] }],
      events: [{ kind: 'node-down', at: 20, duration: 20, target: 'busiest' }],
    },
  ],
};
