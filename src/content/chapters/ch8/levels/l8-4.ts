import type { LevelDef } from '../../../../sim';

/**
 * 8-4 SHUFFLE SHARDING: 28 equally large customers share 8 workers, and one customer's requests
 * crash whichever worker processes them. It is within its quota, so limits do not help. Without
 * isolation it takes down every worker. Fixed shards lose a whole group of customers. Shuffle
 * sharding gives each customer its own combination of workers, which only pays off when requests
 * can fail over inside the combination, and that needs spare capacity.
 */
export const level84: LevelDef = {
  id: '8-4',
  codeKey: 'level.8-4.code',
  subtitleKey: 'level.8-4.subtitle',
  briefKey: 'level.8-4.brief',
  hintKey: 'level.8-4.hint',
  grid: { w: 12, h: 7 },
  startMoney: 300,
  incomeScale: 0.7,
  slo: { target: 0.98, latencyMs: 300 },
  stars: [0.5, 0.8],
  requirements: [
    { kind: 'hard', key: 'level.8-4.req.blast' },
    { kind: 'latency', key: 'level.8-4.req.latency' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'assigner', component: 'shard-assigner', x: 3, y: 3 },
    ...Array.from({ length: 8 }, (_, i) => ({ id: `worker-${i + 1}`, component: 'tenant-worker', x: i < 4 ? 7 : 9, y: (i % 4) * 2 })),
  ],
  prelinks: [
    ['internet', 'assigner'],
    ...Array.from({ length: 8 }, (_, i): [string, string] => ['assigner', `worker-${i + 1}`]),
  ],
  unlocked: ['tenant-worker'],
  cards: ['shuffle-sharding'],
  waves: [
    {
      duration: 40,
      introKey: 'level.8-4.wave1',
      noise: 0.05,
      traffic: [{ type: 'client-call', from: 'internet', rate: [[0, 400]] }],
      events: [{ kind: 'poison-tenant', at: 15, duration: 5, params: { client: 5 } }],
    },
    {
      duration: 50,
      introKey: 'level.8-4.wave2',
      noise: 0.05,
      traffic: [{ type: 'client-call', from: 'internet', rate: [[0, 400], [10, 500]] }],
      events: [{ kind: 'poison-tenant', at: 15, duration: 10, params: { client: 5 } }],
    },
    {
      duration: 60,
      introKey: 'level.8-4.wave3',
      noise: 0.05,
      traffic: [{ type: 'client-call', from: 'internet', rate: [[0, 500], [10, 600]] }],
      events: [{ kind: 'poison-tenant', at: 12, duration: 40, params: { client: 5 } }],
    },
    {
      duration: 60,
      boss: true,
      introKey: 'level.8-4.wave4',
      noise: 0.05,
      traffic: [{ type: 'client-call', from: 'internet', rate: [[0, 600], [10, 770]] }],
      events: [{ kind: 'poison-tenant', at: 10, duration: 45, params: { client: 18 } }],
    },
  ],
};
