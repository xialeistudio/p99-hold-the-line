import type { LevelDef } from '../../../../sim';

/**
 * 3-3 OUTBOX: the order service commits to its database and then publishes an "order placed"
 * event (dual write). When the broker is unreachable the order exists but the event is lost; the
 * transactional outbox keeps it until it can be published. Then a malformed event shows up that can
 * never be processed: without a dead-letter queue (or with too many receives) it starves
 * the good messages, while the consumer is still catching up after the outage.
 */
export const level33: LevelDef = {
  id: '3-3',
  codeKey: 'level.3-3.code',
  subtitleKey: 'level.3-3.subtitle',
  briefKey: 'level.3-3.brief',
  hintKey: 'level.3-3.hint',
  grid: { w: 12, h: 7 },
  startMoney: 700,
  incomeScale: 0.85,
  slo: { target: 0.99, latencyMs: 300 },
  requirements: [
    { kind: 'hard', key: 'level.3-3.req.event' },
    { kind: 'hard', key: 'level.3-3.req.order' },
    { kind: 'latency', key: 'level.3-3.req.latency' },
    { kind: 'latency', key: 'level.3-3.req.lag' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'lb', component: 'lb', x: 2, y: 3 },
    { id: 'app-a', component: 'server', x: 4, y: 1, tier: 1 },
    { id: 'app-b', component: 'server', x: 4, y: 5, tier: 1 },
    { id: 'odb', component: 'odb', x: 6, y: 3 },
    { id: 'mq', component: 'mq', x: 8, y: 3 },
    { id: 'c1', component: 'consumer', x: 10, y: 3, tier: 1 },
  ],
  prelinks: [
    ['internet', 'lb'],
    ['lb', 'app-a'],
    ['lb', 'app-b'],
    ['app-a', 'odb'],
    ['app-b', 'odb'],
    ['odb', 'mq'],
    ['mq', 'c1'],
  ],
  unlocked: ['consumer', 'relay', 'dlq'],
  cards: ['outbox', 'dead-letter-queue'],
  params: { maxLagSec: 10 },
  waves: [
    {
      duration: 40,
      introKey: 'level.3-3.wave1',
      noise: 0.1,
      traffic: [{ type: 'checkout', from: 'internet', rate: [[0, 80], [40, 100]] }],
    },
    {
      duration: 45,
      introKey: 'level.3-3.wave2',
      noise: 0.1,
      traffic: [{ type: 'checkout', from: 'internet', rate: [[0, 100], [45, 120]] }],
      events: [{ kind: 'broker-outage', at: 15, duration: 8 }],
    },
    {
      duration: 60,
      boss: true,
      introKey: 'level.3-3.wave3',
      noise: 0.1,
      traffic: [{ type: 'checkout', from: 'internet', rate: [[0, 110], [60, 120]] }],
      events: [
        { kind: 'broker-outage', at: 10, duration: 8 },
        { kind: 'malformed-messages', at: 18, duration: 40, params: { ratio: 0.3, pct: 30 } },
      ],
    },
  ],
};
