import type { LevelDef, TrafficStream } from '../../../../sim';

/** Half static files, half dynamic API calls, from both regions. */
const mix = (home: number, overseas: number, ramp = 0): TrafficStream[] =>
  [{ from: 'home-users', rate: home }, { from: 'overseas-users', rate: overseas }].flatMap(({ from, rate }) =>
    ['geo-static', 'geo-api'].map((type): TrafficStream => ({ type, from, rate: ramp ? [[0, (rate / 2) * 0.7], [ramp, rate / 2]] : [[0, rate / 2]] })),
  );

/**
 * 9-1 SPEED OF LIGHT: a growing share of the users is a 150 ms round trip away. Bigger servers do not
 * shorten it. Caching static files at the edge helps, but a dynamic request on a new connection still
 * needs three ocean crossings (TCP, TLS, request) until the edge terminates connections, or until a
 * region close to those users answers them.
 */
export const level91: LevelDef = {
  id: '9-1',
  codeKey: 'level.9-1.code',
  subtitleKey: 'level.9-1.subtitle',
  briefKey: 'level.9-1.brief',
  hintKey: 'level.9-1.hint',
  grid: { w: 12, h: 7 },
  regions: [
    { id: 'overseas', nameKey: 'ch9.region.overseas', x: 0, y: 0, w: 5, h: 7 },
    { id: 'home', nameKey: 'ch9.region.home', x: 5, y: 0, w: 7, h: 7 },
  ],
  rtt: [['home', 'overseas', 150]],
  params: { newConnShare: 0.3, wanPrice: 0.01 },
  startMoney: 450,
  incomeScale: 0.9,
  slo: { target: 0.97, latencyMs: 300 },
  requirements: [
    { kind: 'latency', key: 'level.9-1.req.latency' },
    { kind: 'soft', key: 'level.9-1.req.static' },
  ],
  sources: [
    { id: 'overseas-users', component: 'geo-users', x: 0, y: 3 },
    { id: 'home-users', component: 'geo-users', x: 6, y: 5 },
  ],
  prebuilt: [
    { id: 'home-lb', component: 'lb', x: 8, y: 3 },
    { id: 'home-app1', component: 'server', x: 10, y: 2, tier: 1 },
    { id: 'home-app2', component: 'server', x: 10, y: 4, tier: 1 },
  ],
  prelinks: [
    ['overseas-users', 'home-lb'],
    ['home-users', 'home-lb'],
    ['home-lb', 'home-app1'],
    ['home-lb', 'home-app2'],
  ],
  unlocked: ['geo-pop', 'lb', 'server'],
  cards: ['speed-of-light'],
  waves: [
    { duration: 30, introKey: 'level.9-1.wave1', noise: 0.1, traffic: mix(100, 30) },
    { duration: 40, introKey: 'level.9-1.wave2', noise: 0.1, traffic: mix(160, 100) },
    {
      duration: 45,
      boss: true,
      introKey: 'level.9-1.wave3',
      noise: 0.1,
      traffic: mix(260, 160, 10),
      events: [{ kind: 'wan-jitter', at: 20, duration: 5, params: { factor: 2 } }],
    },
  ],
};
