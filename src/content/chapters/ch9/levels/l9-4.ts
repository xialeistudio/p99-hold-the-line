import type { LevelDef, TrafficStream } from '../../../../sim';

/** Two thirds of the users are at home, one third overseas; both browse, fill carts and check out. */
const mix = (qps: number): TrafficStream[] =>
  ([['home-users', 2 / 3], ['overseas-users', 1 / 3]] as const).flatMap(([from, users]) =>
    ([['geo-browse', 0.53], ['geo-cart', 0.31], ['geo-checkout', 0.16]] as const).map(([type, share]): TrafficStream => ({ type, from, rate: [[0, qps * users * share]] })),
  );

/**
 * 9-4 PARTITION: both regions are healthy, the network between them is not. Refusing every write
 * overseas burns the budget for 43 s; accepting every write looks perfect until the network heals and
 * both sides turn out to have sold the same stock. Carts can be merged, so accept them; stock cannot,
 * so refuse checkouts or take them as "to be confirmed".
 */
export const level94: LevelDef = {
  id: '9-4',
  codeKey: 'level.9-4.code',
  subtitleKey: 'level.9-4.subtitle',
  briefKey: 'level.9-4.brief',
  hintKey: 'level.9-4.hint',
  grid: { w: 12, h: 7 },
  regions: [
    { id: 'overseas', nameKey: 'ch9.region.overseas', x: 0, y: 0, w: 12, h: 4 },
    { id: 'home', nameKey: 'ch9.region.home', x: 0, y: 4, w: 12, h: 3 },
  ],
  rtt: [['home', 'overseas', 150]],
  params: { newConnShare: 0.3, wanPrice: 0.01, conflictShare: 0.1, soldOutShare: 0.1 },
  startMoney: 60,
  incomeScale: 1.3,
  slo: { target: 0.95, latencyMs: 400 },
  requirements: [
    { kind: 'hard', key: 'level.9-4.req.stock' },
    { kind: 'soft', key: 'level.9-4.req.cart' },
    { kind: 'soft', key: 'level.9-4.req.confirm' },
  ],
  sources: [
    { id: 'overseas-users', component: 'geo-users', x: 0, y: 2 },
    { id: 'home-users', component: 'geo-users', x: 0, y: 5 },
  ],
  prebuilt: [
    // The first database is the leader.
    { id: 'leader', component: 'geo-db', x: 8, y: 5, tier: 1, fixed: true },
    { id: 'far-app', component: 'server', x: 2, y: 2, tier: 1 },
    { id: 'far-proxy', component: 'geo-proxy-cap', x: 5, y: 2 },
    { id: 'far-db', component: 'geo-db', x: 8, y: 1 },
    { id: 'home-app', component: 'server', x: 2, y: 5, tier: 2 },
    { id: 'home-proxy', component: 'geo-proxy-basic', x: 5, y: 5 },
  ],
  prelinks: [
    ['overseas-users', 'far-app'],
    ['far-app', 'far-proxy'],
    ['far-proxy', 'far-db'],
    ['far-proxy', 'leader'],
    ['home-users', 'home-app'],
    ['home-app', 'home-proxy'],
    ['home-proxy', 'leader'],
    ['leader', 'far-db'],
  ],
  unlocked: ['geo-pending'],
  cards: ['cap-partition'],
  waves: [
    { duration: 40, introKey: 'level.9-4.wave1', noise: 0.05, traffic: mix(250) },
    {
      duration: 40,
      introKey: 'level.9-4.wave2',
      noise: 0.05,
      traffic: mix(300),
      events: [{ kind: 'region-partition', at: 15, duration: 5, params: { region: 'overseas' } }],
    },
    {
      duration: 70,
      boss: true,
      introKey: 'level.9-4.wave3',
      noise: 0.05,
      traffic: mix(380),
      events: [{ kind: 'region-partition', at: 10, duration: 43, params: { region: 'overseas' } }],
    },
  ],
};
