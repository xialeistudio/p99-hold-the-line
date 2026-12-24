import type { LevelDef, WaveDef } from '../../../../sim';

/** Settlement events; the stream job crashes at the given seconds. */
function wave(n: number, duration: number, rate: [number, number], crashes: Array<[at: number, sec: number]> = []): WaveDef {
  return {
    duration,
    introKey: `level.7-3.wave${n}`,
    noise: 0.1,
    traffic: [{ type: 'trade-event', from: 'events', rate: [[0, rate[0]], [duration, rate[1]]] }],
    ...(crashes.length ? { events: crashes.map(([at, sec]) => ({ kind: 'job-crash', at, duration: sec })) } : {}),
  };
}

/**
 * 7-3 EXACTLY ONCE: windows are added to merchants' balances and the job crashes. Without
 * checkpoints the windows in memory are lost; with checkpoints the replay adds published windows
 * again unless the sink is idempotent or commits with the checkpoint. Deduplicating messages (the
 * answer of 3-2) saves neither.
 */
export const level73: LevelDef = {
  id: '7-3',
  codeKey: 'level.7-3.code',
  subtitleKey: 'level.7-3.subtitle',
  briefKey: 'level.7-3.brief',
  hintKey: 'level.7-3.hint',
  grid: { w: 11, h: 5 },
  startMoney: 415,
  incomeScale: 1.42,
  // A whole window is late or on time together, so the target leaves room for a few of them.
  slo: { target: 0.97, latencyMs: 12000 },
  latencyLabelKey: 'ch7.latency.freshness',
  requirements: [
    { kind: 'hard', key: 'level.7-3.req.double' },
    { kind: 'hard', key: 'level.7-3.req.lost' },
    { kind: 'latency', key: 'level.7-3.req.fresh' },
  ],
  sources: [{ id: 'events', component: 'event-source', x: 1, y: 2 }],
  prebuilt: [
    { id: 'log', component: 'event-log', x: 3, y: 2 },
    { id: 'job', component: 'stream-ckpt', x: 7, y: 2 },
    { id: 'store', component: 'result-store', x: 9, y: 2 },
  ],
  prelinks: [
    ['events', 'log'],
    ['log', 'job'],
    ['job', 'store'],
  ],
  unlocked: ['dedup'],
  cards: ['exactly-once'],
  // Everything arrives within a second: lateness is not the question here.
  params: { lateMaxSec: 1, streamKeys: 300 },
  waves: [
    wave(1, 40, [150, 150]),
    wave(2, 45, [200, 200], [[22, 3]]),
    wave(3, 50, [200, 200], [[27, 4]]),
    { ...wave(4, 70, [230, 280], [[19, 4.5], [48, 4.5]]), boss: true },
  ],
};
