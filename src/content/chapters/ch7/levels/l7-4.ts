import type { LevelDef, RateCurve, WaveDef } from '../../../../sim';

/** Online traffic plus one nightly batch job that starts at second 5. */
function wave(n: number, duration: number, rate: RateCurve, units: number, deadline: number): WaveDef {
  return {
    duration,
    introKey: `level.7-4.wave${n}`,
    noise: 0.1,
    traffic: [{ type: 'order-view', from: 'internet', rate }],
    events: [{ kind: 'batch-job', at: 5, params: { units, deadline } }],
  };
}

/**
 * 7-4 MIXED WORKLOAD: a nightly recalculation shares the cluster with online requests. Without
 * isolation it takes most of any cluster, however big; squeezed too hard it misses its deadline.
 * Batch work has a deadline, not a latency target, so it should give way, but not forever.
 */
export const level74: LevelDef = {
  id: '7-4',
  codeKey: 'level.7-4.code',
  subtitleKey: 'level.7-4.subtitle',
  briefKey: 'level.7-4.brief',
  hintKey: 'level.7-4.hint',
  grid: { w: 11, h: 6 },
  startMoney: 640,
  incomeScale: 0.9,
  slo: { target: 0.99, latencyMs: 300 },
  requirements: [
    { kind: 'latency', key: 'level.7-4.req.latency' },
    { kind: 'hard', key: 'level.7-4.req.deadline' },
    { kind: 'soft', key: 'level.7-4.req.early' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 2 }],
  prebuilt: [
    { id: 'lb', component: 'lb', x: 2, y: 2 },
    { id: 'pool', component: 'shared-pool', x: 4, y: 2, tier: 1 },
    { id: 'cache', component: 'cache', x: 7, y: 2 },
    { id: 'orders', component: 'primary', x: 9, y: 2 },
    { id: 'sched', component: 'batch-scheduler', x: 4, y: 4 },
  ],
  prelinks: [
    ['internet', 'lb'],
    ['lb', 'pool'],
    ['pool', 'cache'],
    ['cache', 'orders'],
  ],
  unlocked: ['shared-pool', 'batch-pool'],
  cards: ['mixed-workload'],
  waves: [
    wave(1, 40, [[0, 250], [40, 250]], 700, 30),
    wave(2, 50, [[0, 350], [50, 350]], 9000, 40),
    { ...wave(3, 70, [[0, 420], [27, 420], [29, 490], [44, 490], [46, 420], [70, 420]], 11000, 55), boss: true },
  ],
};
