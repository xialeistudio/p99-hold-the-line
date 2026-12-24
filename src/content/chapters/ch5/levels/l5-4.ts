import type { LevelDef, WaveEvent } from '../../../../sim';

const badDeploy = (at: number): WaveEvent => ({
  kind: 'bad-deploy',
  at,
  duration: 25,
  target: 'app-b',
  params: { severity: 0.5, fixSec: 3, hidden: true },
});
/** The edge rejects a share of clients (expired certificate on some endpoints): requests never reach internal telemetry. */
const edgeFault = (at: number): WaveEvent => ({
  kind: 'edge-fault',
  at,
  duration: 25,
  target: 'edge',
  params: { severity: 0.2, fixSec: 3, hidden: true },
});

/**
 * 5-4 BLACK BOX (chapter boss): every internal dashboard is green, yet users cannot get in. The
 * HUD starts in the internal (white-box) view. A burn-rate alert on internal SLIs catches the bad
 * deploy but is blind to the edge failure, which never reaches the instrumented services; only an
 * external probe sees what users see. The error budget is the only instrument that tells the truth.
 */
export const level54: LevelDef = {
  id: '5-4',
  codeKey: 'level.5-4.code',
  subtitleKey: 'level.5-4.subtitle',
  briefKey: 'level.5-4.brief',
  hintKey: 'level.5-4.hint',
  grid: { w: 12, h: 7 },
  startMoney: 500,
  slo: { target: 0.92, latencyMs: 250 },
  stars: [0.25, 0.45],
  params: { blackbox: true },
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'edge', component: 'edge', x: 2, y: 3 },
    { id: 'lb', component: 'lb', x: 4, y: 3 },
    { id: 'app-a', component: 'server', x: 7, y: 2, tier: 1 },
    { id: 'app-b', component: 'server', x: 7, y: 4, tier: 1 },
    { id: 'db', component: 'db', x: 10, y: 3 },
  ],
  prelinks: [
    ['internet', 'edge'],
    ['edge', 'lb'],
    ['lb', 'app-a'],
    ['lb', 'app-b'],
    ['app-a', 'db'],
    ['app-b', 'db'],
  ],
  unlocked: ['alertmgr', 'probe'],
  cards: ['black-box-monitoring'],
  waves: [
    {
      duration: 50,
      introKey: 'level.5-4.wave1',
      noise: 0.06,
      traffic: [{ type: 'read', from: 'internet', rate: [[0, 200], [50, 220]] }],
      events: [badDeploy(20)],
    },
    {
      duration: 50,
      introKey: 'level.5-4.wave2',
      noise: 0.06,
      traffic: [{ type: 'read', from: 'internet', rate: [[0, 200], [50, 220]] }],
      events: [edgeFault(15)],
    },
    {
      duration: 70,
      boss: true,
      introKey: 'level.5-4.wave3',
      noise: 0.06,
      traffic: [{ type: 'read', from: 'internet', rate: [[0, 210], [70, 240]] }],
      events: [badDeploy(10), edgeFault(40)],
    },
  ],
};
