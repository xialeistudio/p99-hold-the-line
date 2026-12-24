import type { LevelDef, TrafficStream } from '../../../../sim';

/** The same share of users on each continent. */
const mix = (from: number, to: number): TrafficStream[] => ['us', 'eu', 'asia'].map((r) => ({ type: 'geo-cell-order', from: `users-${r}`, rate: [[0, from / 3], [15, to / 3]] }));

/**
 * 9-6 CELL: every order goes to one site in the US. Cells (complete copies that own their users' data)
 * bring orders next to the user, as long as requests are routed by where the user's data lives and not
 * by where the user is today. Smaller cells also mean that a dead one takes fewer users with it.
 */
export const level96: LevelDef = {
  id: '9-6',
  codeKey: 'level.9-6.code',
  subtitleKey: 'level.9-6.subtitle',
  briefKey: 'level.9-6.brief',
  hintKey: 'level.9-6.hint',
  grid: { w: 12, h: 9 },
  regions: [
    { id: 'us', nameKey: 'ch9.region.us', x: 0, y: 0, w: 12, h: 3 },
    { id: 'eu', nameKey: 'ch9.region.eu', x: 0, y: 3, w: 12, h: 3 },
    { id: 'asia', nameKey: 'ch9.region.asia', x: 0, y: 6, w: 12, h: 3 },
  ],
  // Measured medians between Azure regions, rounded, see docs/chapters/ch9.md.
  rtt: [
    ['us', 'eu', 85],
    ['us', 'asia', 160],
    ['eu', 'asia', 230],
  ],
  params: { newConnShare: 0.3, wanPrice: 0.01, awayShare: 0.02 },
  startMoney: 600,
  incomeScale: 0.82,
  slo: { target: 0.92, latencyMs: 150 },
  stars: [0.45, 0.62],
  requirements: [
    { kind: 'latency', key: 'level.9-6.req.latency' },
    { kind: 'hard', key: 'level.9-6.req.owner' },
  ],
  sources: ['us', 'eu', 'asia'].map((r, i) => ({ id: `users-${r}`, component: 'geo-users', x: 0, y: 1 + 3 * i })),
  prebuilt: [...['us', 'eu', 'asia'].map((r, i) => ({ id: `router-${r}`, component: 'geo-cell-router', x: 3, y: 1 + 3 * i })), { id: 'monolith', component: 'geo-monolith', x: 8, y: 1 }],
  prelinks: ['us', 'eu', 'asia'].flatMap((r): Array<[string, string]> => [
    [`users-${r}`, `router-${r}`],
    [`router-${r}`, 'monolith'],
  ]),
  unlocked: ['geo-cell'],
  cards: ['cell-architecture'],
  waves: [
    { duration: 40, introKey: 'level.9-6.wave1', noise: 0.05, traffic: mix(300, 300) },
    { duration: 40, introKey: 'level.9-6.wave2', noise: 0.05, traffic: mix(350, 450) },
    {
      duration: 60,
      boss: true,
      introKey: 'level.9-6.wave3',
      noise: 0.05,
      traffic: mix(500, 600),
      events: [{ kind: 'node-down', at: 20, duration: 8 }],
    },
  ],
};
