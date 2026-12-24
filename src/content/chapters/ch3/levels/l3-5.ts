import type { LevelDef } from '../../../../sim';

/**
 * 3-5 SAGA (chapter boss): checkout = reserve stock, create the order, charge a third-party gateway.
 * No distributed transaction spans the gateway, so every failure path needs its own answer:
 * compensating transactions for declined payments (saga), idempotent handling of duplicate webhooks,
 * and a reconciliation job for callbacks that never arrive.
 */
export const level35: LevelDef = {
  id: '3-5',
  codeKey: 'level.3-5.code',
  subtitleKey: 'level.3-5.subtitle',
  briefKey: 'level.3-5.brief',
  hintKey: 'level.3-5.hint',
  grid: { w: 12, h: 7 },
  startMoney: 1000,
  slo: { target: 0.99, latencyMs: 500 },
  requirements: [
    { kind: 'hard', key: 'level.3-5.req.consistent' },
    { kind: 'hard', key: 'level.3-5.req.once' },
    { kind: 'hard', key: 'level.3-5.req.release' },
    { kind: 'latency', key: 'level.3-5.req.latency' },
    { kind: 'soft', key: 'level.3-5.req.window' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'lb', component: 'lb', x: 2, y: 3 },
    { id: 'app-a', component: 'server', x: 4, y: 1, tier: 1 },
    { id: 'app-b', component: 'server', x: 4, y: 5, tier: 1 },
    { id: 'odb', component: 'odb', x: 7, y: 3 },
    { id: 'gw', component: 'pay-gw', x: 10, y: 3 },
  ],
  prelinks: [
    ['internet', 'lb'],
    ['lb', 'app-a'],
    ['lb', 'app-b'],
    ['app-a', 'odb'],
    ['app-b', 'odb'],
    ['odb', 'gw'],
  ],
  unlocked: ['server', 'saga', 'dedup', 'recon'],
  cards: ['saga'],
  params: { declineRate: 0.04, slackSec: 12 },
  waves: [
    {
      duration: 40,
      introKey: 'level.3-5.wave1',
      noise: 0.1,
      traffic: [{ type: 'pay-order', from: 'internet', rate: [[0, 50], [40, 70]] }],
    },
    {
      duration: 45,
      introKey: 'level.3-5.wave2',
      noise: 0.1,
      traffic: [{ type: 'pay-order', from: 'internet', rate: [[0, 70], [45, 90]] }],
      events: [{ kind: 'gateway-degraded', at: 15, duration: 15, params: { declineRate: 0.1, lostRate: 0.1, dupRate: 0.08, decline: 10, lost: 10, dup: 8 } }],
    },
    {
      duration: 60,
      boss: true,
      introKey: 'level.3-5.wave3',
      noise: 0.1,
      traffic: [{ type: 'pay-order', from: 'internet', rate: [[0, 90], [60, 110]] }],
      events: [
        { kind: 'gateway-degraded', at: 12, duration: 12, params: { declineRate: 0.15, lostRate: 0.12, dupRate: 0.08, decline: 15, lost: 12, dup: 8 } },
        { kind: 'gateway-degraded', at: 38, duration: 12, params: { declineRate: 0.3, lostRate: 0.15, dupRate: 0.1, decline: 30, lost: 15, dup: 10 } },
      ],
    },
  ],
};
