import type { LevelDef, WaveDef, WaveEvent } from '../../../../sim';

/** Trade events reported by phones, and how many of them lose their connection. */
function wave(n: number, duration: number, rate: number, offline?: { at: number; duration: number; pct: number }): WaveDef {
  const events: WaveEvent[] = offline ? [{ kind: 'offline-burst', at: offline.at, duration: offline.duration, params: { pct: offline.pct } }] : [];
  return {
    duration,
    introKey: `level.7-2.wave${n}`,
    noise: 0.1,
    traffic: [{ type: 'trade-event', from: 'events', rate: [[0, rate], [duration, rate]] }],
    ...(events.length ? { events } : {}),
  };
}

/**
 * 7-2 WATERMARK: events now come from phones and some arrive late. Windows by arrival time are
 * fast and wrong; windows by event time that wait for everybody are right and too late. The
 * watermark covers most events, allowed lateness corrects the rare rest.
 */
export const level72: LevelDef = {
  id: '7-2',
  codeKey: 'level.7-2.code',
  subtitleKey: 'level.7-2.subtitle',
  briefKey: 'level.7-2.brief',
  hintKey: 'level.7-2.hint',
  grid: { w: 11, h: 5 },
  startMoney: 240,
  incomeScale: 2.1,
  // Freshness: from the end of the window to the moment its result can be read.
  slo: { target: 0.98, latencyMs: 13000 },
  latencyLabelKey: 'ch7.latency.freshness',
  stars: [0.45, 0.75],
  requirements: [
    { kind: 'hard', key: 'level.7-2.req.period' },
    { kind: 'latency', key: 'level.7-2.req.fresh' },
    { kind: 'soft', key: 'level.7-2.req.correct' },
  ],
  sources: [{ id: 'events', component: 'event-source', x: 1, y: 2 }],
  prebuilt: [
    { id: 'log', component: 'event-log', x: 3, y: 2 },
    { id: 'job', component: 'stream-event', x: 6, y: 2, tier: 1 },
    { id: 'store', component: 'result-store', x: 9, y: 2 },
  ],
  prelinks: [
    ['events', 'log'],
    ['log', 'job'],
    ['job', 'store'],
  ],
  unlocked: [],
  cards: ['watermark'],
  // Most events are about a second late; 0.8% belong to devices that report 15 s later.
  params: { lateMeanSec: 1, lateTail: 0.008, lateTailSec: 15, streamKeys: 600 },
  waves: [
    wave(1, 40, 150),
    wave(2, 45, 200),
    wave(3, 50, 250, { at: 20, duration: 6, pct: 5 }),
    { ...wave(4, 70, 300, { at: 25, duration: 12, pct: 10 }), boss: true },
  ],
};
