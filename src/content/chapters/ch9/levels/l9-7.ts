import type { LevelDef, TrafficStream } from '../../../../sim';

/** The same share of users in each region; one request in four is an order. Traffic builds up over 20 s. */
const mix = (qps: number, from = qps / 2): TrafficStream[] =>
  ['east', 'west', 'south'].flatMap((r) => [
    { type: 'geo-browse', from: `users-${r}`, rate: [[0, from / 4], [20, qps / 4]] },
    { type: 'geo-order', from: `users-${r}`, rate: [[0, from / 12], [20, qps / 12]] },
  ]);

/**
 * 9-7 STATIC STABILITY: the busiest region dies at the peak, and with it the control plane that starts new
 * instances. A fleet that counts on scaling out at that moment melts; one that already runs enough
 * spare capacity does not notice. Three regions need 50% spare, two need 100%, and orders must be
 * committed outside the region that is about to disappear.
 */
export const level97: LevelDef = {
  id: '9-7',
  codeKey: 'level.9-7.code',
  subtitleKey: 'level.9-7.subtitle',
  briefKey: 'level.9-7.brief',
  hintKey: 'level.9-7.hint',
  grid: { w: 14, h: 9 },
  regions: [
    { id: 'east', nameKey: 'ch9.region.east', x: 0, y: 0, w: 14, h: 3 },
    { id: 'west', nameKey: 'ch9.region.west', x: 0, y: 3, w: 14, h: 3 },
    { id: 'south', nameKey: 'ch9.region.south', x: 0, y: 6, w: 14, h: 3 },
  ],
  rtt: [
    ['east', 'west', 40],
    ['east', 'south', 40],
    ['west', 'south', 40],
  ],
  params: { newConnShare: 0.3, wanPrice: 0.01, promoteSec: 3 },
  startMoney: 1800,
  slo: { target: 0.96, latencyMs: 400 },
  stars: [0.4, 0.58],
  requirements: [
    { kind: 'hard', key: 'level.9-7.req.rpo' },
    { kind: 'latency', key: 'level.9-7.req.rto' },
    { kind: 'soft', key: 'level.9-7.req.browse' },
  ],
  sources: ['east', 'west', 'south'].map((r, i) => ({ id: `users-${r}`, component: 'geo-users', x: 1, y: 1 + 3 * i })),
  prebuilt: [
    { id: 'dns', component: 'geo-dns', x: 3, y: 4 },
    // The first database is the leader.
    { id: 'db-east', component: 'geo-db-l', x: 11, y: 1, tier: 1 },
    { id: 'app-east', component: 'geo-asg', x: 7, y: 1, config: { minInstances: 4 } },
    { id: 'proxy-east', component: 'geo-proxy-basic', x: 9, y: 1 },
    { id: 'db-west', component: 'geo-db-l', x: 11, y: 4 },
    { id: 'app-west', component: 'geo-asg', x: 7, y: 4 },
    { id: 'proxy-west', component: 'geo-proxy-basic', x: 9, y: 4 },
    { id: 'group', component: 'geo-group', x: 9, y: 0, fixed: true },
  ],
  prelinks: [
    ...['east', 'west', 'south'].map((r): [string, string] => [`users-${r}`, 'dns']),
    ...['east', 'west'].flatMap((r): Array<[string, string]> => [
      ['dns', `app-${r}`],
      [`app-${r}`, `proxy-${r}`],
      [`proxy-${r}`, 'db-east'],
      [`proxy-${r}`, 'db-west'],
    ]),
    ['db-east', 'db-west'],
  ],
  unlocked: ['geo-asg', 'geo-proxy-basic', 'geo-db-l', 'geo-witness', 'limiter'],
  cards: ['static-stability'],
  waves: [
    { duration: 40, introKey: 'level.9-7.wave1', noise: 0.05, traffic: mix(560) },
    {
      duration: 40,
      introKey: 'level.9-7.wave2',
      noise: 0.05,
      traffic: mix(700),
      events: [{ kind: 'replica-outage', at: 15, duration: 8, params: { count: 1 } }],
    },
    {
      duration: 40,
      introKey: 'level.9-7.wave3',
      noise: 0.05,
      traffic: mix(840),
      events: [{ kind: 'wan-jitter', at: 28, duration: 6, params: { factor: 2 } }],
    },
    {
      duration: 70,
      boss: true,
      introKey: 'level.9-7.wave4',
      noise: 0.05,
      traffic: mix(840),
      // No region: it hits the busiest one, so moving everything out of a named region is no way around it.
      events: [{ kind: 'region-outage', at: 25, duration: 30, params: { controlPlaneSec: 45 } }],
    },
  ],
};
