import type { LevelDef } from '../../../../sim';

/**
 * 8-3 NOISY NEIGHBOR: four tenants share one app and database. One of them starts a bulk import far
 * above its contract. More capacity only feeds the import, and a single total limit refuses every
 * tenant in proportion to the traffic. Quotas per tenant protect the contracts; lending idle
 * capacity (fair share) avoids refusing bursts the system could have served.
 */
export const level83: LevelDef = {
  id: '8-3',
  codeKey: 'level.8-3.code',
  subtitleKey: 'level.8-3.subtitle',
  briefKey: 'level.8-3.brief',
  hintKey: 'level.8-3.hint',
  grid: { w: 12, h: 7 },
  startMoney: 650,
  incomeScale: 0.55,
  slo: { target: 0.98, latencyMs: 300 },
  stars: [0.4, 0.7],
  requirements: [
    { kind: 'hard', key: 'level.8-3.req.contract' },
    { kind: 'latency', key: 'level.8-3.req.latency' },
    { kind: 'soft', key: 'level.8-3.req.excess' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'app', component: 'tenant-app', x: 6, y: 3 },
    { id: 'db', component: 'tenant-db', x: 9, y: 3 },
  ],
  prelinks: [
    ['internet', 'app'],
    ['app', 'db'],
  ],
  unlocked: ['quota-gate', 'tenant-router', 'tenant-app', 'tenant-db'],
  cards: ['noisy-neighbor'],
  waves: [
    {
      duration: 40,
      introKey: 'level.8-3.wave1',
      noise: 0.05,
      traffic: [
        { type: 'tenant-a', from: 'internet', rate: [[0, 80]] },
        { type: 'tenant-b', from: 'internet', rate: [[0, 80]] },
        { type: 'tenant-c', from: 'internet', rate: [[0, 80]] },
        { type: 'tenant-d', from: 'internet', rate: [[0, 200]] },
      ],
    },
    {
      duration: 50,
      introKey: 'level.8-3.wave2',
      noise: 0.05,
      traffic: [
        { type: 'tenant-a', from: 'internet', rate: [[0, 80]] },
        { type: 'tenant-b', from: 'internet', rate: [[0, 80]] },
        { type: 'tenant-c', from: 'internet', rate: [[0, 80]] },
        { type: 'tenant-d', from: 'internet', rate: [[0, 200], [10, 200], [12, 800], [42, 800], [44, 200]] },
      ],
    },
    {
      duration: 60,
      introKey: 'level.8-3.wave3',
      noise: 0.05,
      traffic: [
        { type: 'tenant-a', from: 'internet', rate: [[0, 50]] },
        { type: 'tenant-b', from: 'internet', rate: [[0, 80], [8, 80], [10, 160]] },
        { type: 'tenant-c', from: 'internet', rate: [[0, 50]] },
        { type: 'tenant-d', from: 'internet', rate: [[0, 100]] },
      ],
    },
    {
      duration: 60,
      boss: true,
      introKey: 'level.8-3.wave4',
      noise: 0.05,
      traffic: [
        { type: 'tenant-a', from: 'internet', rate: [[0, 100]] },
        { type: 'tenant-b', from: 'internet', rate: [[0, 160]] },
        { type: 'tenant-c', from: 'internet', rate: [[0, 100]] },
        { type: 'tenant-d', from: 'internet', rate: [[0, 200], [10, 200], [12, 1200], [52, 1200], [54, 200]] },
      ],
    },
  ],
};
