import type { LevelDef } from '../../../../sim';

/**
 * 2-3 CIRCUIT BREAKER: the recommendation service hangs for tens of seconds and most pages
 * depend on it. A timeout alone still makes every call hold a worker for the full timeout, so
 * the pool drains anyway, and failing the page is not acceptable for a non-critical widget.
 * A circuit breaker stops calling a dependency that is clearly failing (fail fast, no worker
 * held) and a fallback answers with a degraded page instead of an error.
 */
export const level23: LevelDef = {
  id: '2-3',
  codeKey: 'level.2-3.code',
  subtitleKey: 'level.2-3.subtitle',
  briefKey: 'level.2-3.brief',
  hintKey: 'level.2-3.hint',
  grid: { w: 12, h: 7 },
  startMoney: 500,
  incomeScale: 0.4,
  slo: { target: 0.96, latencyMs: 300 },
  stars: [0.35, 0.6],
  requirements: [
    { kind: 'hard', key: 'level.2-3.req.pages' },
    { kind: 'soft', key: 'level.2-3.req.recs' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [{ id: 'recs', component: 'recs-svc', x: 9, y: 3 }],
  unlocked: ['svc-cb', 'lb'],
  cards: ['circuit-breaker'],
  waves: [
    {
      duration: 40,
      introKey: 'level.2-3.wave1',
      noise: 0.05,
      traffic: [
        { type: 'api', from: 'internet', rate: [[0, 80], [40, 90]] },
        { type: 'page', from: 'internet', rate: [[0, 170], [40, 180]] },
      ],
    },
    {
      duration: 60,
      introKey: 'level.2-3.wave2',
      noise: 0.05,
      traffic: [
        { type: 'api', from: 'internet', rate: [[0, 90], [60, 100]] },
        { type: 'page', from: 'internet', rate: [[0, 180], [60, 190]] },
      ],
      events: [{ kind: 'dependency-slow', at: 15, duration: 25, target: 'recs', params: { factor: 40 } }],
    },
    {
      duration: 70,
      boss: true,
      introKey: 'level.2-3.wave3',
      noise: 0.05,
      traffic: [
        { type: 'api', from: 'internet', rate: [[0, 100], [70, 110]] },
        { type: 'page', from: 'internet', rate: [[0, 190], [70, 200]] },
      ],
      events: [
        { kind: 'dependency-slow', at: 10, duration: 20, target: 'recs', params: { factor: 40 } },
        { kind: 'dependency-slow', at: 42, duration: 15, target: 'recs', params: { factor: 40 } },
      ],
    },
  ],
};
