import type { LevelDef } from '../../../../sim';

/**
 * 3-1 BACKPRESSURE: flash-sale bursts exceed what the order database can write.
 * The intuitive fix (a bigger database) runs out of headroom; a message queue absorbs the burst,
 * consumers drain it at a rate the database can sustain, and a full queue pushes back on producers.
 */
export const level31: LevelDef = {
  id: '3-1',
  codeKey: 'level.3-1.code',
  subtitleKey: 'level.3-1.subtitle',
  briefKey: 'level.3-1.brief',
  hintKey: 'level.3-1.hint',
  grid: { w: 12, h: 7 },
  // Chapter opener, built from scratch: only the order database is inherited. 2710 = the old 1600
  // plus what the previously prebuilt lb and two tier-3 servers cost (150 + 2 x 480).
  startMoney: 2710,
  incomeScale: 0.85,
  slo: { target: 0.99, latencyMs: 300 },
  requirements: [
    { kind: 'hard', key: 'level.3-1.req.accepted' },
    { kind: 'latency', key: 'level.3-1.req.latency' },
    { kind: 'latency', key: 'level.3-1.req.lag' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [{ id: 'db', component: 'db', x: 10, y: 3 }],
  unlocked: ['server', 'lb', 'mq', 'consumer'],
  cards: ['message-queue'],
  // The busiest consumer restarts at the peak. Order writes are keyed by order ID, so redelivery is
  // harmless here (duplicates are the subject of 3-2).
  params: { maxLagSec: 20, maxRedeliver: 3, ackWindowSec: 0 },
  waves: [
    {
      duration: 40,
      introKey: 'level.3-1.wave1',
      noise: 0.1,
      traffic: [{ type: 'order', from: 'internet', rate: [[0, 120], [40, 200]] }],
    },
    {
      duration: 45,
      introKey: 'level.3-1.wave2',
      noise: 0.1,
      traffic: [{ type: 'order', from: 'internet', rate: [[0, 150], [12, 150], [16, 480], [30, 480], [34, 150], [45, 150]] }],
    },
    {
      duration: 60,
      boss: true,
      introKey: 'level.3-1.wave3',
      noise: 0.1,
      traffic: [{ type: 'order', from: 'internet', rate: [[0, 150], [12, 150], [17, 560], [37, 560], [42, 150], [60, 150]] }],
      events: [{ kind: 'consumer-crash', at: 26, duration: 2.5 }],
    },
  ],
};
