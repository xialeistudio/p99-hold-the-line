import type { LevelDef, TrafficStream } from '../../../../sim';

const mix = (reads: number, writes: number): TrafficStream[] => [
  { type: 'geo-view', from: 'users', rate: [[0, reads]] },
  { type: 'geo-order', from: 'users', rate: [[0, writes]] },
];

/**
 * 9-3 QUORUM: orders must survive the loss of the leader. Asynchronous copies lose the tail,
 * semi-synchronous commit silently falls back to asynchronous when the followers are away, waiting for
 * all of them stops writes whenever one is away. A majority keeps writing with a minority down and
 * never loses a committed order; 5 copies ride out the double failure that 3 cannot.
 */
export const level93: LevelDef = {
  id: '9-3',
  codeKey: 'level.9-3.code',
  subtitleKey: 'level.9-3.subtitle',
  briefKey: 'level.9-3.brief',
  hintKey: 'level.9-3.hint',
  grid: { w: 12, h: 7 },
  regions: [
    { id: 'zone-a', nameKey: 'ch9.region.zone-a', x: 0, y: 0, w: 8, h: 7 },
    { id: 'zone-b', nameKey: 'ch9.region.zone-b', x: 8, y: 0, w: 4, h: 3 },
    { id: 'zone-c', nameKey: 'ch9.region.zone-c', x: 8, y: 3, w: 4, h: 4 },
  ],
  rtt: [
    ['zone-a', 'zone-b', 2],
    ['zone-a', 'zone-c', 40],
    ['zone-b', 'zone-c', 40],
  ],
  params: { newConnShare: 0.3, wanPrice: 0.01, promoteSec: 3 },
  startMoney: 900,
  incomeScale: 1.6,
  slo: { target: 0.95, latencyMs: 250 },
  // A leader election and the switch-over cost budget in every architecture.
  stars: [0.18, 0.42],
  requirements: [
    { kind: 'hard', key: 'level.9-3.req.rpo' },
    { kind: 'latency', key: 'level.9-3.req.latency' },
    { kind: 'soft', key: 'level.9-3.req.pause' },
  ],
  sources: [{ id: 'users', component: 'geo-users', x: 0, y: 3 }],
  prebuilt: [
    { id: 'lb', component: 'lb', x: 1, y: 3 },
    { id: 'app-a', component: 'server', x: 3, y: 2, tier: 1 },
    { id: 'app-b', component: 'server', x: 3, y: 4, tier: 1 },
    { id: 'proxy', component: 'geo-proxy-basic', x: 5, y: 3 },
    { id: 'leader', component: 'geo-db', x: 7, y: 3, tier: 1, fixed: true },
    { id: 'group', component: 'geo-group', x: 5, y: 0, fixed: true },
  ],
  prelinks: [
    ['users', 'lb'],
    ['lb', 'app-a'],
    ['lb', 'app-b'],
    ['app-a', 'proxy'],
    ['app-b', 'proxy'],
    ['proxy', 'leader'],
  ],
  unlocked: ['geo-db'],
  cards: ['quorum-commit'],
  waves: [
    { duration: 40, introKey: 'level.9-3.wave1', noise: 0.05, traffic: mix(100, 60) },
    {
      duration: 40,
      introKey: 'level.9-3.wave2',
      noise: 0.05,
      traffic: mix(120, 80),
      events: [{ kind: 'replica-outage', at: 15, duration: 10, params: { count: 1 } }],
    },
    {
      duration: 50,
      boss: true,
      introKey: 'level.9-3.wave3',
      noise: 0.05,
      traffic: mix(130, 100),
      events: [
        { kind: 'replica-outage', at: 10, duration: 5, params: { count: 2 } },
        // The followers are back but have not caught up yet.
        { kind: 'leader-crash', at: 18 },
      ],
    },
  ],
};
