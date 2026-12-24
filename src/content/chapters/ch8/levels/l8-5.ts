import type { LevelDef } from '../../../../sim';

/**
 * 8-5 DEFENSE IN DEPTH (boss): a network-layer flood that fills whatever faces the Internet, and an
 * application-layer flood of expensive searches that looks like normal requests. Each layer stops
 * what it is good at, the cheapest filter outermost: edge scrubbing, risk gate, rate limit.
 */
export const level85: LevelDef = {
  id: '8-5',
  codeKey: 'level.8-5.code',
  subtitleKey: 'level.8-5.subtitle',
  briefKey: 'level.8-5.brief',
  hintKey: 'level.8-5.hint',
  grid: { w: 12, h: 7 },
  startMoney: 1000,
  incomeScale: 1.25,
  slo: { target: 0.97, latencyMs: 400 },
  stars: [0.25, 0.48],
  requirements: [
    { kind: 'hard', key: 'level.8-5.req.orders' },
    { kind: 'latency', key: 'level.8-5.req.latency' },
    { kind: 'soft', key: 'level.8-5.req.search' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'db', component: 'db', x: 11, y: 1 },
    { id: 'search', component: 'search-svc', x: 11, y: 5 },
  ],
  unlocked: ['server', 'lb', 'limiter', 'edge-shield', 'risk-gate'],
  params: { fairAdmit: true },
  cards: ['defense-in-depth'],
  waves: [
    {
      duration: 40,
      introKey: 'level.8-5.wave1',
      noise: 0.05,
      traffic: [
        { type: 'shop-order', from: 'internet', rate: [[0, 100]] },
        { type: 'shop-page', from: 'internet', rate: [[0, 300]] },
        { type: 'shop-search', from: 'internet', rate: [[0, 60]] },
        { type: 'search-flood', from: 'internet', rate: [[0, 30]] },
      ],
    },
    {
      duration: 50,
      introKey: 'level.8-5.wave2',
      noise: 0.05,
      traffic: [
        { type: 'shop-order', from: 'internet', rate: [[0, 100]] },
        { type: 'shop-page', from: 'internet', rate: [[0, 300]] },
        { type: 'shop-search', from: 'internet', rate: [[0, 60]] },
        { type: 'l4-flood', from: 'internet', rate: [[0, 0], [8, 0], [10, 3000], [42, 3000], [44, 0]] },
      ],
    },
    {
      duration: 60,
      introKey: 'level.8-5.wave3',
      noise: 0.05,
      traffic: [
        { type: 'shop-order', from: 'internet', rate: [[0, 100]] },
        { type: 'shop-page', from: 'internet', rate: [[0, 300]] },
        { type: 'shop-search', from: 'internet', rate: [[0, 60]] },
        { type: 'search-flood', from: 'internet', rate: [[0, 30], [8, 30], [12, 400], [52, 400], [54, 30]] },
      ],
    },
    {
      duration: 70,
      boss: true,
      introKey: 'level.8-5.wave4',
      noise: 0.05,
      traffic: [
        { type: 'shop-order', from: 'internet', rate: [[0, 100], [10, 150]] },
        { type: 'shop-page', from: 'internet', rate: [[0, 300], [10, 450]] },
        { type: 'shop-search', from: 'internet', rate: [[0, 60], [10, 90]] },
        { type: 'l4-flood', from: 'internet', rate: [[0, 0], [8, 0], [12, 20000], [60, 20000], [62, 0]] },
        { type: 'search-flood', from: 'internet', rate: [[0, 30], [10, 30], [14, 800], [50, 800], [50, 0]] },
        { type: 'search-flood-mimic', from: 'internet', rate: [[0, 0], [50, 0], [50, 600]] },
      ],
    },
  ],
};
