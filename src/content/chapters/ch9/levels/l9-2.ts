import type { LevelDef, TrafficStream } from '../../../../sim';

/** Everything comes from overseas: 70% browsing, 13% orders, 10% confirmation pages, 7% "my orders". */
const mix = (from: number, to: number, ramp: number): TrafficStream[] =>
  ([['geo-browse', 0.7], ['geo-order', 0.13], ['geo-confirm', 0.1], ['geo-my-orders', 0.07]] as const).map(([type, share]) => ({
    type,
    from: 'users',
    rate: [[0, from * share], [ramp, to * share]],
  }));

/**
 * 9-2 REPLICATION LAG: the app servers moved next to the overseas users, the database did not, so
 * every serial query crosses the ocean. A local replica fixes the latency but trails the leader:
 * users miss what they just wrote. A fixed "read the leader for 1 s" window holds until a bulk update
 * makes the replica lag 3 s; a session token asks the replica whether it has caught up.
 */
export const level92: LevelDef = {
  id: '9-2',
  codeKey: 'level.9-2.code',
  subtitleKey: 'level.9-2.subtitle',
  briefKey: 'level.9-2.brief',
  hintKey: 'level.9-2.hint',
  grid: { w: 12, h: 7 },
  regions: [
    { id: 'overseas', nameKey: 'ch9.region.overseas', x: 0, y: 0, w: 8, h: 7 },
    { id: 'home', nameKey: 'ch9.region.home', x: 8, y: 0, w: 4, h: 7 },
  ],
  rtt: [['home', 'overseas', 150]],
  params: { newConnShare: 0.3, wanPrice: 0.01 },
  startMoney: 500,
  incomeScale: 1.2,
  slo: { target: 0.98, latencyMs: 400 },
  // Some reads have to cross during the bulk update, whatever is built.
  stars: [0.5, 0.68],
  requirements: [
    { kind: 'hard', key: 'level.9-2.req.own' },
    { kind: 'latency', key: 'level.9-2.req.latency' },
    { kind: 'soft', key: 'level.9-2.req.browse' },
  ],
  sources: [{ id: 'users', component: 'geo-users', x: 0, y: 3 }],
  prebuilt: [
    { id: 'lb', component: 'lb', x: 1, y: 3 },
    { id: 'app-a', component: 'server', x: 3, y: 2, tier: 1 },
    { id: 'app-b', component: 'server', x: 3, y: 4, tier: 1 },
    { id: 'proxy', component: 'geo-proxy', x: 5, y: 3 },
    // Holds the only copy of the data at the start.
    { id: 'leader', component: 'geo-db', x: 10, y: 3, tier: 1, fixed: true },
  ],
  prelinks: [
    ['users', 'lb'],
    ['lb', 'app-a'],
    ['lb', 'app-b'],
    ['app-a', 'proxy'],
    ['app-b', 'proxy'],
    ['proxy', 'leader'],
  ],
  // No app servers: next to the leader they would answer everything in one round trip and skip the lesson.
  unlocked: ['geo-db'],
  cards: ['cross-region-replication'],
  waves: [
    { duration: 40, introKey: 'level.9-2.wave1', noise: 0.1, traffic: mix(180, 220, 40) },
    { duration: 40, introKey: 'level.9-2.wave2', noise: 0.1, traffic: mix(230, 270, 40) },
    {
      duration: 45,
      boss: true,
      introKey: 'level.9-2.wave3',
      noise: 0.1,
      traffic: mix(270, 300, 10),
      events: [{ kind: 'lag-spike', at: 15, duration: 15, params: { sec: 3 } }],
    },
  ],
};
