import type { LevelDef } from '../../../../sim';

/** 1-1 Launch day: capacity, utilization and queueing delay. P99 breaks before anything is dropped. */
export const level11: LevelDef = {
  id: '1-1',
  codeKey: 'level.1-1.code',
  subtitleKey: 'level.1-1.subtitle',
  briefKey: 'level.1-1.brief',
  hintKey: 'level.1-1.hint',
  grid: { w: 12, h: 7 },
  startMoney: 300,
  slo: { target: 0.99, latencyMs: 200 },
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  cards: ['queueing'],
  unlocked: ['server'],
  waves: [
    {
      duration: 40,
      introKey: 'level.1-1.wave1',
      noise: 0.1,
      traffic: [{ type: 'api', from: 'internet', rate: [[0, 30], [40, 45]] }],
    },
    {
      duration: 50,
      introKey: 'level.1-1.wave2',
      noise: 0.1,
      traffic: [{ type: 'api', from: 'internet', rate: [[0, 60], [50, 88]] }],
    },
    {
      duration: 50,
      boss: true,
      introKey: 'level.1-1.wave3',
      noise: 0.1,
      traffic: [{ type: 'api', from: 'internet', rate: [[0, 70], [20, 150], [40, 150], [50, 110]] }],
    },
  ],
};
