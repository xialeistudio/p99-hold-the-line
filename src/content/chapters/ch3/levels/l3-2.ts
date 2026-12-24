import type { LevelDef } from '../../../../sim';

/**
 * 3-2 IDEMPOTENCY: the inherited payment pipeline (servers → queue → consumer → ledger) is
 * at-least-once. When a consumer crashes, the messages it had processed but not acknowledged are
 * redelivered and charged again. Redundancy does not help; an idempotent consumer does.
 * Second lesson: idempotency keeps the money right, a redundant consumer keeps it on time.
 */
export const level32: LevelDef = {
  id: '3-2',
  codeKey: 'level.3-2.code',
  subtitleKey: 'level.3-2.subtitle',
  briefKey: 'level.3-2.brief',
  hintKey: 'level.3-2.hint',
  grid: { w: 12, h: 7 },
  startMoney: 700,
  incomeScale: 0.8,
  slo: { target: 0.99, latencyMs: 300 },
  // Idempotency alone keeps the money right; full marks also keep it on time (redundant consumers).
  stars: [0.5, 0.92],
  requirements: [
    { kind: 'hard', key: 'level.3-2.req.once' },
    { kind: 'hard', key: 'level.3-2.req.accepted' },
    { kind: 'latency', key: 'level.3-2.req.latency' },
    { kind: 'latency', key: 'level.3-2.req.lag' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'lb', component: 'lb', x: 2, y: 3 },
    { id: 'app-a', component: 'server', x: 4, y: 1, tier: 1 },
    { id: 'app-b', component: 'server', x: 4, y: 5, tier: 1 },
    { id: 'mq', component: 'mq', x: 6, y: 3, tier: 1 },
    { id: 'c1', component: 'consumer', x: 8, y: 3, tier: 1 },
    { id: 'db', component: 'db', x: 10, y: 3 },
  ],
  prelinks: [
    ['internet', 'lb'],
    ['lb', 'app-a'],
    ['lb', 'app-b'],
    ['app-a', 'mq'],
    ['app-b', 'mq'],
    ['mq', 'c1'],
    ['c1', 'db'],
  ],
  unlocked: ['server', 'consumer', 'dedup'],
  cards: ['idempotency'],
  params: { maxLagSec: 7, ackWindowSec: 1.5 },
  waves: [
    {
      duration: 40,
      introKey: 'level.3-2.wave1',
      noise: 0.1,
      traffic: [{ type: 'payment', from: 'internet', rate: [[0, 80], [40, 100]] }],
    },
    {
      duration: 45,
      introKey: 'level.3-2.wave2',
      noise: 0.1,
      traffic: [{ type: 'payment', from: 'internet', rate: [[0, 100], [45, 130]] }],
      events: [{ kind: 'consumer-crash', at: 20, duration: 4 }],
    },
    {
      duration: 60,
      boss: true,
      introKey: 'level.3-2.wave3',
      noise: 0.1,
      traffic: [{ type: 'payment', from: 'internet', rate: [[0, 140], [60, 150]] }],
      events: [
        { kind: 'consumer-crash', at: 15, duration: 4 },
        { kind: 'consumer-crash', at: 38, duration: 6.2 },
      ],
    },
  ],
};
