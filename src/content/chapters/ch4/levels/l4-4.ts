import type { LevelDef } from '../../../../sim';

/**
 * 4-4 BLAST RADIUS (boss): one bad configuration pushed to every cell at once takes everything
 * down, however fast the rollback. Cells plus a staged push (one cell first, bake, analyse)
 * limit the blast radius to a fraction of the traffic.
 */
export const level44: LevelDef = {
  id: '4-4',
  codeKey: 'level.4-4.code',
  subtitleKey: 'level.4-4.subtitle',
  briefKey: 'level.4-4.brief',
  hintKey: 'level.4-4.hint',
  grid: { w: 12, h: 7 },
  startMoney: 500,
  incomeScale: 0.7,
  slo: { target: 0.97, latencyMs: 200 },
  stars: [0.3, 0.6],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'lb', component: 'lb', x: 3, y: 3 },
    { id: 'cell-a', component: 'cell', x: 7, y: 3 },
    { id: 'cfg', component: 'cfgsvc', x: 5, y: 0 },
  ],
  prelinks: [
    ['internet', 'lb'],
    ['lb', 'cell-a'],
  ],
  unlocked: ['cell'],
  cards: ['blast-radius'],
  waves: [
    {
      duration: 50,
      introKey: 'level.4-4.wave1',
      noise: 0.05,
      traffic: [{ type: 'api', from: 'internet', rate: [[0, 380], [50, 420]] }],
      events: [{ kind: 'config-push', at: 10, params: { bad: 0 } }],
    },
    {
      duration: 50,
      introKey: 'level.4-4.wave2',
      noise: 0.05,
      traffic: [{ type: 'api', from: 'internet', rate: [[0, 450], [50, 500]] }],
      events: [{ kind: 'config-push', at: 10, params: { bad: 1, err: 0.9 } }],
    },
    {
      duration: 50,
      boss: true,
      introKey: 'level.4-4.wave3',
      noise: 0.05,
      traffic: [{ type: 'api', from: 'internet', rate: [[0, 500], [50, 600]] }],
      events: [{ kind: 'config-push', at: 12, params: { bad: 1, err: 0.9 } }],
    },
  ],
};
