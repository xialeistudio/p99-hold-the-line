import type { LevelDef, RateCurve, WaveEvent } from '../../../../sim';

/** Traffic that swings between 45% and 75% utilization every 6 s: healthy, but it crosses a 70% CPU line again and again. */
function swing(seconds: number): RateCurve {
  const pts: Array<[number, number]> = [];
  for (let t = 0; t <= seconds; t += 3) pts.push([t, (t / 3) % 2 === 0 ? 270 : 450]);
  return pts;
}

const blip = (at: number, target: string): WaveEvent => ({ kind: 'blip', at, duration: 2, target, params: { severity: 0.15, hidden: true } });
const badDeploy = (at: number, duration: number): WaveEvent => ({
  kind: 'bad-deploy',
  at,
  duration,
  target: 'app-b',
  params: { severity: 0.45, fixSec: 2, hidden: true },
});

/**
 * 5-3 ALERT FATIGUE: a healthy system whose traffic keeps crossing the 70% CPU line, so a
 * threshold alert pages the on-call engineer dozens of times per wave. When a bad deploy makes
 * one instance fail fast (CPU stays low!), the real page drowns in noise and the response is
 * slow or never comes. Page on symptoms (SLO burn rate), not causes.
 * Second lesson: the burn-rate threshold is a trade-off. Too high detects late; too low also pages
 * on blips that heal by themselves, and that noise slows the response to the real fault.
 */
export const level53: LevelDef = {
  id: '5-3',
  codeKey: 'level.5-3.code',
  subtitleKey: 'level.5-3.subtitle',
  briefKey: 'level.5-3.brief',
  hintKey: 'level.5-3.hint',
  grid: { w: 12, h: 7 },
  startMoney: 400,
  incomeScale: 0.6,
  slo: { target: 0.98, latencyMs: 200 },
  stars: [0.28, 0.39],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'lb', component: 'lb', x: 3, y: 3 },
    { id: 'app-a', component: 'server', x: 7, y: 1, tier: 1 },
    { id: 'app-b', component: 'server', x: 7, y: 3, tier: 1 },
    { id: 'app-c', component: 'server', x: 7, y: 5, tier: 1 },
  ],
  prelinks: [
    ['internet', 'lb'],
    ['lb', 'app-a'],
    ['lb', 'app-b'],
    ['lb', 'app-c'],
  ],
  unlocked: ['alertmgr'],
  cards: ['slo-alerting'],
  waves: [
    {
      duration: 50,
      introKey: 'level.5-3.wave1',
      noise: 0.06,
      traffic: [{ type: 'api', from: 'internet', rate: swing(50) }],
      events: [blip(20, 'app-a'), blip(36, 'app-c')],
    },
    {
      duration: 60,
      introKey: 'level.5-3.wave2',
      noise: 0.06,
      traffic: [{ type: 'api', from: 'internet', rate: swing(60) }],
      events: [blip(12, 'app-c'), blip(23, 'app-c'), blip(28, 'app-a'), blip(33, 'app-c'), badDeploy(38, 20)],
    },
    {
      duration: 70,
      boss: true,
      introKey: 'level.5-3.wave3',
      noise: 0.06,
      traffic: [{ type: 'api', from: 'internet', rate: swing(70) }],
      events: [blip(15, 'app-a'), blip(30, 'app-c'), blip(35, 'app-a'), blip(40, 'app-c'), badDeploy(45, 22), blip(64, 'app-c')],
    },
  ],
};
