import type { LevelDef } from '../../../../sim';

/**
 * 6-X FAILOVER (playable preview of the multi-region chapter): two data centers behind a global
 * traffic manager; data center A dies at the peak. A small, never-used standby cannot take the
 * load; a cold standby is slow to warm up; async replication loses the last second of orders;
 * health checks need seconds to notice. Size B for the full load, replicate synchronously, and
 * consider running both sites active-active.
 */
export const levelX: LevelDef = {
  id: '6-X',
  codeKey: 'level.6-X.code',
  subtitleKey: 'level.6-X.subtitle',
  briefKey: 'level.6-X.brief',
  hintKey: 'level.6-X.hint',
  grid: { w: 12, h: 7 },
  startMoney: 1900,
  slo: { target: 0.92, latencyMs: 300 },
  stars: [0.4, 0.7],
  requirements: [
    { kind: 'hard', key: 'level.6-X.req.orders' },
    { kind: 'latency', key: 'level.6-X.req.latency' },
    { kind: 'soft', key: 'level.6-X.req.rto' },
  ],
  params: { primaryPrefix: 'a-', standbyPrefix: 'b-' },
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'gslb', component: 'gslb', x: 1, y: 3 },
    { id: 'a-lb', component: 'lb', x: 3, y: 1 },
    { id: 'a-app1', component: 'dc-app', x: 5, y: 0, tier: 2 },
    { id: 'a-app2', component: 'dc-app', x: 5, y: 2, tier: 2 },
    { id: 'a-db', component: 'dc-db', x: 8, y: 1, tier: 1 },
    { id: 'b-lb', component: 'lb', x: 3, y: 5 },
    { id: 'b-app1', component: 'dc-app', x: 5, y: 4 },
    { id: 'b-app2', component: 'dc-app', x: 5, y: 6 },
    { id: 'b-db', component: 'dc-db', x: 8, y: 5 },
  ],
  prelinks: [
    ['internet', 'gslb'],
    ['gslb', 'a-lb'],
    ['gslb', 'b-lb'],
    ['a-lb', 'a-app1'],
    ['a-lb', 'a-app2'],
    ['a-app1', 'a-db'],
    ['a-app2', 'a-db'],
    ['b-lb', 'b-app1'],
    ['b-lb', 'b-app2'],
    ['b-app1', 'b-db'],
    ['b-app2', 'b-db'],
  ],
  unlocked: [],
  cards: ['multi-dc-failover'],
  waves: [
    {
      duration: 30,
      introKey: 'level.6-X.wave1',
      noise: 0.1,
      traffic: [
        { type: 'shop-read', from: 'internet', rate: [[0, 200], [30, 220]] },
        { type: 'order-submit', from: 'internet', rate: [[0, 50], [30, 55]] },
      ],
    },
    {
      duration: 35,
      introKey: 'level.6-X.wave2',
      noise: 0.1,
      traffic: [
        { type: 'shop-read', from: 'internet', rate: [[0, 230], [35, 250]] },
        { type: 'order-submit', from: 'internet', rate: [[0, 58], [35, 62]] },
      ],
    },
    {
      duration: 50,
      boss: true,
      introKey: 'level.6-X.wave3',
      noise: 0.1,
      traffic: [
        { type: 'shop-read', from: 'internet', rate: [[0, 240], [50, 260]] },
        { type: 'order-submit', from: 'internet', rate: [[0, 60], [50, 65]] },
      ],
      events: [{ kind: 'dc-outage', at: 15, duration: 25, params: { prefix: 'a-' } }],
    },
  ],
};
