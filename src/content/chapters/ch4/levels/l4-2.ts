import type { LevelDef } from '../../../../sim';

/**
 * 4-2 ROLLBACK: the release is bad and everyone knows it within seconds, but the pipeline can
 * only roll back by redeploying the previous build. Blue/green makes rollback a router flip;
 * a feature flag makes it a config flip, but only for defects that live behind the flag.
 */
export const level42: LevelDef = {
  id: '4-2',
  codeKey: 'level.4-2.code',
  subtitleKey: 'level.4-2.subtitle',
  briefKey: 'level.4-2.brief',
  hintKey: 'level.4-2.hint',
  grid: { w: 12, h: 7 },
  startMoney: 300,
  incomeScale: 0.7,
  slo: { target: 0.97, latencyMs: 200 },
  stars: [0.3, 0.55],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [{ id: 'svc', component: 'app-bg', x: 5, y: 3, tier: 1 }],
  prelinks: [['internet', 'svc']],
  unlocked: ['app-bg'],
  cards: ['rollback-blue-green'],
  waves: [
    {
      duration: 50,
      introKey: 'level.4-2.wave1',
      noise: 0.05,
      traffic: [{ type: 'api', from: 'internet', rate: [[0, 240], [50, 260]] }],
      // A defect inside the new feature only.
      events: [{ kind: 'deploy', at: 5, params: { bug: 1, err: 0.3, scope: 'feature' } }],
    },
    {
      duration: 50,
      introKey: 'level.4-2.wave2',
      noise: 0.05,
      traffic: [{ type: 'api', from: 'internet', rate: [[0, 250], [50, 270]] }],
      events: [{ kind: 'deploy', at: 5, params: { bug: 0 } }],
    },
    {
      duration: 50,
      boss: true,
      introKey: 'level.4-2.wave3',
      noise: 0.05,
      traffic: [{ type: 'api', from: 'internet', rate: [[0, 260], [50, 300]] }],
      // The new build itself is broken: a feature flag cannot switch that off.
      events: [{ kind: 'deploy', at: 8, params: { bug: 1, err: 0.3, scope: 'build' } }],
    },
  ],
};
