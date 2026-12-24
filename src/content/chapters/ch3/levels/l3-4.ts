import type { LevelDef } from '../../../../sim';

/**
 * 3-4 DELAY QUEUE: every order reserves stock for 20 seconds; unpaid reservations must be released
 * on time. The intuitive job (scan the whole table every few seconds) loads the database in
 * proportion to the number of pending reservations and still releases late; a delay queue fires
 * each reservation exactly at its deadline.
 */
export const level34: LevelDef = {
  id: '3-4',
  codeKey: 'level.3-4.code',
  subtitleKey: 'level.3-4.subtitle',
  briefKey: 'level.3-4.brief',
  hintKey: 'level.3-4.hint',
  grid: { w: 12, h: 7 },
  startMoney: 800,
  slo: { target: 0.99, latencyMs: 300 },
  stars: [0.5, 0.85],
  requirements: [
    { kind: 'hard', key: 'level.3-4.req.release' },
    { kind: 'latency', key: 'level.3-4.req.latency' },
    { kind: 'soft', key: 'level.3-4.req.slack' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'lb', component: 'lb', x: 2, y: 3 },
    { id: 'app-a', component: 'server', x: 4, y: 1, tier: 1 },
    { id: 'app-b', component: 'server', x: 4, y: 5, tier: 1 },
    { id: 'db', component: 'db', x: 9, y: 3 },
  ],
  prelinks: [
    ['internet', 'lb'],
    ['lb', 'app-a'],
    ['lb', 'app-b'],
    ['app-a', 'db'],
    ['app-b', 'db'],
  ],
  unlocked: ['server', 'dq', 'cron'],
  cards: ['delay-queue'],
  params: { slackSec: 6 },
  waves: [
    {
      duration: 50,
      introKey: 'level.3-4.wave1',
      noise: 0.1,
      traffic: [{ type: 'reserve', from: 'internet', rate: [[0, 50], [50, 70]] }],
    },
    {
      duration: 50,
      introKey: 'level.3-4.wave2',
      noise: 0.1,
      traffic: [{ type: 'reserve', from: 'internet', rate: [[0, 70], [50, 100]] }],
    },
    {
      duration: 60,
      boss: true,
      introKey: 'level.3-4.wave3',
      noise: 0.1,
      traffic: [{ type: 'reserve', from: 'internet', rate: [[0, 100], [20, 100], [25, 140], [60, 140]] }],
    },
  ],
};
