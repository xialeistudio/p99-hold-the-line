import type { LevelDef, TrafficStream } from '../../../../sim';

/** The same share of users in each region; one request in four is an order. */
const mix = (qps: number): TrafficStream[] =>
  ['a', 'b', 'c'].flatMap((r) => [
    { type: 'geo-view', from: `users-${r}`, rate: [[0, qps / 4]] },
    { type: 'geo-order', from: `users-${r}`, rate: [[0, qps / 12]] },
  ]);

/**
 * 9-5 SPLIT BRAIN: a timeout cannot tell a dead leader from an isolated one. Automatic failover looks
 * perfect when the leader really crashes, then the network cuts it off alive and two leaders take
 * orders. A majority vote plus a lease makes failover safe, but it takes a third voter, and a lease
 * well above the round trip.
 */
export const level95: LevelDef = {
  id: '9-5',
  codeKey: 'level.9-5.code',
  subtitleKey: 'level.9-5.subtitle',
  briefKey: 'level.9-5.brief',
  hintKey: 'level.9-5.hint',
  grid: { w: 12, h: 8 },
  regions: [
    { id: 'zone-a', nameKey: 'ch9.region.zone-a', x: 0, y: 0, w: 12, h: 3 },
    { id: 'zone-b', nameKey: 'ch9.region.zone-b', x: 0, y: 3, w: 12, h: 3 },
    { id: 'zone-c', nameKey: 'ch9.region.zone-c', x: 0, y: 6, w: 12, h: 2 },
  ],
  rtt: [
    ['zone-a', 'zone-b', 40],
    ['zone-a', 'zone-c', 40],
    ['zone-b', 'zone-c', 40],
  ],
  params: { newConnShare: 0.3, wanPrice: 0.01, manualSec: 15 },
  startMoney: 130,
  incomeScale: 1.05,
  slo: { target: 0.95, latencyMs: 700 },
  stars: [0.38, 0.5],
  requirements: [
    { kind: 'hard', key: 'level.9-5.req.one' },
    { kind: 'latency', key: 'level.9-5.req.recover' },
  ],
  sources: [
    { id: 'users-a', component: 'geo-users', x: 0, y: 1 },
    { id: 'users-b', component: 'geo-users', x: 0, y: 4 },
    { id: 'users-c', component: 'geo-users', x: 0, y: 7 },
  ],
  prebuilt: [
    // The first database is the leader.
    { id: 'db-a', component: 'geo-db', x: 9, y: 1, tier: 1, fixed: true },
    { id: 'db-b', component: 'geo-db', x: 9, y: 4, tier: 1 },
    ...['a', 'b', 'c'].flatMap((r, i) => [
      { id: `app-${r}`, component: 'server', x: 2, y: 1 + 3 * i, tier: 1 },
      { id: `proxy-${r}`, component: 'geo-proxy-basic', x: 5, y: 1 + 3 * i },
    ]),
    { id: 'control', component: 'geo-group-ha', x: 7, y: 0, fixed: true },
  ],
  prelinks: [
    ...['a', 'b', 'c'].flatMap((r): Array<[string, string]> => [
      [`users-${r}`, `app-${r}`],
      [`app-${r}`, `proxy-${r}`],
      [`proxy-${r}`, 'db-a'],
      [`proxy-${r}`, 'db-b'],
    ]),
    ['db-a', 'db-b'],
  ],
  unlocked: ['geo-witness', 'geo-db'],
  cards: ['split-brain'],
  waves: [
    { duration: 40, introKey: 'level.9-5.wave1', noise: 0.05, traffic: mix(300) },
    {
      duration: 40,
      introKey: 'level.9-5.wave2',
      noise: 0.05,
      traffic: mix(350),
      events: [{ kind: 'wan-jitter', at: 10, duration: 20, params: { factor: 6 } }],
    },
    {
      duration: 60,
      introKey: 'level.9-5.wave3',
      noise: 0.05,
      traffic: mix(380),
      // Down for the rest of the wave: whoever cannot elect a new leader loses here.
      events: [{ kind: 'leader-crash', at: 15 }],
    },
    {
      duration: 60,
      boss: true,
      introKey: 'level.9-5.wave4',
      noise: 0.05,
      traffic: mix(450),
      events: [{ kind: 'leader-isolation', at: 15, duration: 20 }],
    },
  ],
};
