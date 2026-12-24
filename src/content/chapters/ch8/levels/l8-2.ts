import type { LevelDef } from '../../../../sim';

/**
 * 8-2 BOT DEFENSE: a limited product goes on sale and scalper bots buy it. Capacity is fine. They
 * come from many addresses, each slow, so per-IP limits either miss them or hit people who share an
 * address. Blocking everything suspicious turns customers away. Scoring, a challenge instead of a
 * block, and a purchase limit each catch part of it.
 */
export const level82: LevelDef = {
  id: '8-2',
  codeKey: 'level.8-2.code',
  subtitleKey: 'level.8-2.subtitle',
  briefKey: 'level.8-2.brief',
  hintKey: 'level.8-2.hint',
  grid: { w: 12, h: 7 },
  startMoney: 450,
  incomeScale: 0.35,
  slo: { target: 0.97, latencyMs: 500 },
  stars: [0.17, 0.46],
  requirements: [
    { kind: 'hard', key: 'level.8-2.req.people' },
    { kind: 'latency', key: 'level.8-2.req.latency' },
    { kind: 'soft', key: 'level.8-2.req.challenge' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'app', component: 'drop-app', x: 6, y: 3 },
    { id: 'stock', component: 'drop-stock', x: 10, y: 3 },
  ],
  prelinks: [
    ['internet', 'app'],
    ['app', 'stock'],
  ],
  unlocked: ['ip-limiter', 'risk-gate'],
  cards: ['bot-defense'],
  waves: [
    {
      duration: 40,
      introKey: 'level.8-2.wave1',
      noise: 0.05,
      traffic: [
        { type: 'shopper', from: 'internet', rate: [[0, 200]] },
        { type: 'scalper', from: 'internet', rate: [[0, 40]] },
      ],
    },
    {
      duration: 50,
      introKey: 'level.8-2.wave2',
      noise: 0.05,
      traffic: [
        { type: 'shopper', from: 'internet', rate: [[0, 250]] },
        { type: 'scalper', from: 'internet', rate: [[0, 40], [5, 150]] },
      ],
    },
    {
      duration: 60,
      introKey: 'level.8-2.wave3',
      noise: 0.05,
      traffic: [
        { type: 'shopper', from: 'internet', rate: [[0, 270]] },
        { type: 'shopper-nat', from: 'internet', rate: [[0, 30]] },
        { type: 'scalper', from: 'internet', rate: [[0, 200]] },
      ],
    },
    {
      duration: 60,
      boss: true,
      introKey: 'level.8-2.wave4',
      noise: 0.05,
      traffic: [
        { type: 'shopper', from: 'internet', rate: [[0, 360]] },
        { type: 'shopper-nat', from: 'internet', rate: [[0, 40]] },
        { type: 'scalper-mimic', from: 'internet', rate: [[0, 200], [5, 500]] },
      ],
    },
  ],
};
