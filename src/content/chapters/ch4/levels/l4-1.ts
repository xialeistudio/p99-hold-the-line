import type { LevelDef } from '../../../../sim';

/**
 * 4-1 CANARY: every wave the dev team ships a release; some are defective. Shipping to 100% at
 * once exposes everyone, a canary exposes a few percent, and canary analysis (auto-rollback)
 * is what makes the small exposure useful.
 */
export const level41: LevelDef = {
  id: '4-1',
  codeKey: 'level.4-1.code',
  subtitleKey: 'level.4-1.subtitle',
  briefKey: 'level.4-1.brief',
  hintKey: 'level.4-1.hint',
  grid: { w: 12, h: 7 },
  startMoney: 300,
  incomeScale: 0.55,
  slo: { target: 0.99, latencyMs: 200 },
  stars: [0.4, 0.7],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [{ id: 'svc', component: 'app', x: 5, y: 3, tier: 1 }],
  prelinks: [['internet', 'svc']],
  unlocked: ['app'],
  cards: ['canary-release'],
  waves: [
    {
      duration: 45,
      introKey: 'level.4-1.wave1',
      noise: 0.05,
      traffic: [{ type: 'api', from: 'internet', rate: [[0, 200], [45, 220]] }],
      events: [{ kind: 'deploy', at: 5, params: { bug: 0 } }],
    },
    {
      duration: 45,
      introKey: 'level.4-1.wave2',
      noise: 0.05,
      traffic: [{ type: 'api', from: 'internet', rate: [[0, 220], [45, 240]] }],
      events: [{ kind: 'deploy', at: 5, params: { bug: 1, err: 0.5 } }],
    },
    {
      duration: 45,
      boss: true,
      introKey: 'level.4-1.wave3',
      noise: 0.05,
      traffic: [{ type: 'api', from: 'internet', rate: [[0, 240], [45, 280]] }],
      events: [{ kind: 'deploy', at: 8, params: { bug: 1, err: 0.5 } }],
    },
  ],
};
