import type { LevelDef, RateCurve, WaveDef, WaveEvent } from '../../../../sim';

const CAMPAIGN_SEC = 20;

/** Payments, plus attacks with stolen cards: [second, attempts per second]. */
function wave(n: number, duration: number, pay: RateCurve, attacks: Array<[at: number, qps: number]>, crash?: [at: number, sec: number]): WaveDef {
  const stolen: Array<[number, number]> = [];
  for (const [at, qps] of attacks) stolen.push([at, 0], [at, qps], [at + CAMPAIGN_SEC, qps], [at + CAMPAIGN_SEC, 0]);
  const events: WaveEvent[] = attacks.map(([at]) => ({ kind: 'fraud-campaign', at, duration: CAMPAIGN_SEC }));
  if (crash) events.push({ kind: 'job-crash', at: crash[0], duration: crash[1] });
  return {
    duration,
    introKey: `level.7-5.wave${n}`,
    noise: 0.1,
    traffic: [
      { type: 'risk-pay', from: 'internet', rate: pay },
      { type: 'stolen-pay', from: 'internet', rate: stolen },
    ],
    events,
  };
}

/**
 * 7-5 RISK ENGINE (Boss): every payment is scored before it is accepted. Computing the features
 * per payment drowns the payment database. Precomputing them the way 7-2 and 7-3 taught (wait for
 * everybody, commit transactions) makes them exact and too old. Here fresh beats exact.
 */
export const level75: LevelDef = {
  id: '7-5',
  codeKey: 'level.7-5.code',
  subtitleKey: 'level.7-5.subtitle',
  briefKey: 'level.7-5.brief',
  hintKey: 'level.7-5.hint',
  grid: { w: 13, h: 7 },
  startMoney: 780,
  incomeScale: 1.4,
  slo: { target: 0.96, latencyMs: 300 },
  // Thieves always get a few seconds before anybody can know about them.
  stars: [0.36, 0.45],
  requirements: [
    { kind: 'latency', key: 'level.7-5.req.latency' },
    { kind: 'hard', key: 'level.7-5.req.fraud' },
    { kind: 'soft', key: 'level.7-5.req.features' },
    { kind: 'soft', key: 'level.7-5.req.challenge' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'lb', component: 'lb', x: 2, y: 3 },
    { id: 'app-a', component: 'server', x: 4, y: 2, tier: 2 },
    { id: 'app-b', component: 'server', x: 4, y: 4, tier: 2 },
    { id: 'risk', component: 'risk-engine', x: 6, y: 3 },
    { id: 'pay', component: 'primary', x: 9, y: 3, tier: 1 },
    { id: 'log', component: 'event-log', x: 11, y: 3 },
  ],
  prelinks: [
    ['internet', 'lb'],
    ['lb', 'app-a'],
    ['lb', 'app-b'],
    ['app-a', 'risk'],
    ['app-b', 'risk'],
    ['risk', 'pay'],
    ['pay', 'log'],
  ],
  unlocked: ['stream-risk', 'result-store', 'db-proxy', 'replica'],
  cards: ['feature-freshness'],
  params: { streamKeys: 500, featureScans: 10, detectAfterSec: 1, featureMaxLagSec: 7 },
  waves: [
    wave(1, 40, [[0, 150], [40, 150]], [[15, 6]]),
    wave(2, 45, [[0, 220], [45, 220]], [[15, 10]]),
    { ...wave(3, 70, [[0, 260], [70, 320]], [[4, 10], [26, 16], [48, 10]], [27, 8]), boss: true },
  ],
};
