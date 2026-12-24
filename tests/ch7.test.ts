import { describe, expect, it } from 'vitest';
import { content, levels, references } from '../src/content';
import { advise, Sim, type LevelDef, type ReferencePlan, type SimState } from '../src/sim';
import { lateness } from '../src/sim/mechanics/stream';
import { scanFactor, scanRows } from '../src/sim/mechanics/scancost';

/** Bad requests of the current (or last) wave by cause. */
function badBy(sim: Sim, wave = sim.state.reports.length - 1): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of sim.state.reports[wave]?.badBy ?? []) out[r.cause] = (out[r.cause] ?? 0) + r.count;
  return out;
}
function runWave(sim: Sim, each?: (sim: Sim) => void): Sim {
  expect(sim.command({ kind: 'start-wave' }).ok).toBe(true);
  while (sim.state.phase === 'wave') {
    sim.step();
    each?.(sim);
  }
  return sim;
}
const base = { codeKey: '', subtitleKey: '', briefKey: '', grid: { w: 12, h: 6 }, startMoney: 1e6, unlocked: [] };

// ---------------------------------------------------------------- 7-1 windows over CDC, scan cost

function boardLevel(windowSec: string, extra: Partial<LevelDef> = {}, rate = 100): LevelDef {
  return {
    ...base,
    id: 't7-1',
    slo: { target: 0.5, latencyMs: 300 },
    sources: [{ id: 'internet', component: 'internet', x: 0, y: 0 }],
    prebuilt: [
      { id: 'app', component: 'server', x: 1, y: 0, tier: 2 },
      { id: 'db', component: 'primary', x: 2, y: 0, tier: 1 },
      { id: 'log', component: 'event-log', x: 3, y: 0 },
      { id: 'job', component: 'stream-window', x: 4, y: 0, config: { windowSec } },
      { id: 'store', component: 'result-store', x: 5, y: 0, tier: 1 },
    ],
    prelinks: [['internet', 'app'], ['app', 'db'], ['db', 'log'], ['log', 'job'], ['job', 'store'], ['app', 'store']],
    params: { scanRowCost: 0.001, scanUnitMs: 7.4, boardMaxLagSec: 8, streamKeys: 600 },
    waves: [
      {
        duration: 30,
        traffic: [
          { type: 'order-place', from: 'internet', rate: [[0, rate]] },
          { type: 'board-query', from: 'internet', rate: [[0, 10]] },
        ],
      },
    ],
    ...extra,
  };
}

describe('windowed results (7-1)', () => {
  it('the dashboard reads the store and stays fresh with a 5 s window, but not with 10 s', () => {
    const ok = runWave(new Sim(boardLevel('5'), content, 1));
    expect(ok.state.reports[0]!.bad).toBeLessThan(1);
    const old = runWave(new Sim(boardLevel('10'), content, 1));
    expect(badBy(old)['stale-board']).toBeGreaterThan(20);
  });

  it('writes one row per key and window: shorter windows write more', () => {
    const served = (w: string) => runWave(new Sim(boardLevel(w), content, 1)).node('store')!.served;
    // Idempotent writes cost 1.5x; 30 s hold 15 windows of 2 s, plus 300 dashboard reads.
    expect(served('2')).toBeGreaterThan(14 * 900);
    expect(served('2')).toBeLessThan(16 * 900 + 310);
    expect(served('1') / served('5')).toBeGreaterThan(3.5);
  });

  it('CDC events are background work: requests are counted once', () => {
    const r = runWave(new Sim(boardLevel('5'), content, 1)).state.reports[0]!;
    expect(r.good + r.bad).toBeCloseTo(r.total, 3);
  });

  it('a dashboard with no results behind it is stale, never silently right', () => {
    const l = boardLevel('5');
    const cut = { ...l, prelinks: l.prelinks!.filter(([a]) => a !== 'log') };
    expect(badBy(runWave(new Sim(cut, content, 1)))['stale-board']).toBeGreaterThan(150);
  });
});

describe('scan cost (7-1)', () => {
  const direct = (tier = 1) => {
    const l = boardLevel('5');
    return { ...l, prebuilt: l.prebuilt!.filter((p) => !['log', 'job', 'store'].includes(p.id)).map((p) => (p.id === 'db' ? { ...p, tier } : p)), prelinks: [['internet', 'app'], ['app', 'db']] as Array<[string, string]> };
  };

  it('one query costs more as rows accumulate, and counts as one request', () => {
    const sim = runWave(new Sim(direct(), content, 1));
    expect(scanRows(sim)).toBeGreaterThan(2900);
    expect(scanFactor(sim)).toBeCloseTo(1 + scanRows(sim) * 0.001, 6);
    const r = sim.state.reports[0]!;
    expect(r.good + r.bad).toBeCloseTo(r.total, 3);
    // The database served orders plus every scan unit.
    expect(sim.node('db')!.served).toBeGreaterThan(r.total * 1.1);
  });

  it('orders next to heavy scans are blamed on the scans', () => {
    const l = { ...direct(0), params: { scanRowCost: 0.02, scanUnitMs: 1 } };
    const bad = badBy(runWave(new Sim(l, content, 1)));
    expect((bad['board-scan'] ?? 0) + (bad['board-scan-slow'] ?? 0)).toBeGreaterThan(100);
    expect(bad['queue-full'] ?? 0).toBe(0);
    expect(bad.slow ?? 0).toBeLessThan(5);
  });
});

// ---------------------------------------------------------------- 7-2 / 7-3 event time, crashes

type Cfg = Record<string, string | number>;
function eventLevel(component: string, config: Cfg, opts: { tier?: number; params?: LevelDef['params']; events?: LevelDef['waves'][number]['events']; dedup?: boolean; rate?: number } = {}): LevelDef {
  return {
    ...base,
    id: 't7-2',
    slo: { target: 0.01, latencyMs: 13000 },
    sources: [{ id: 'events', component: 'event-source', x: 0, y: 0 }],
    prebuilt: [
      { id: 'log', component: 'event-log', x: 1, y: 0 },
      ...(opts.dedup ? [{ id: 'dd', component: 'dedup', x: 2, y: 0 }] : []),
      { id: 'job', component, x: 3, y: 0, tier: opts.tier ?? 1, config },
      { id: 'store', component: 'result-store', x: 4, y: 0, tier: 1 },
    ],
    prelinks: [['events', 'log'], ...(opts.dedup ? ([['log', 'dd'], ['dd', 'job']] as Array<[string, string]>) : ([['log', 'job']] as Array<[string, string]>)), ['job', 'store']],
    params: { streamKeys: 300, ...(opts.params ?? { lateMaxSec: 1 }) },
    waves: [{ duration: 40, traffic: [{ type: 'trade-event', from: 'events', rate: [[0, opts.rate ?? 200]] }], ...(opts.events ? { events: opts.events } : {}) }],
  };
}
const late = { lateMeanSec: 1, lateTail: 0.008, lateTailSec: 15 };
const play = (l: LevelDef) => {
  const sim = runWave(new Sim(l, content, 3));
  const r = sim.state.reports[0]!;
  return { sim, r, bad: badBy(sim) };
};

describe('event time and watermarks (7-2)', () => {
  it('the lateness distribution is complete', () => {
    for (const p of [late, { lateMaxSec: 1 }, {}] as Array<Record<string, number>>) expect(lateness(p).reduce((a, [, x]) => a + x, 0)).toBeCloseTo(1, 9);
  });

  it('settles every event exactly once, whatever the settings', () => {
    const configs: Cfg[] = [
      { timeSemantics: 'processing' },
      { timeSemantics: 'event' },
      { timeSemantics: 'event', watermarkDelaySec: 5 },
      { timeSemantics: 'event', watermarkDelaySec: 5, allowedLatenessSec: 20 },
      { timeSemantics: 'event', watermarkDelaySec: 9 },
    ];
    for (const c of configs) {
      const { r } = play(eventLevel('stream-event', c, { params: late, events: [{ kind: 'offline-burst', at: 10, duration: 6, params: { pct: 10 } }] }));
      expect(r.good + r.bad, JSON.stringify(c)).toBeCloseTo(r.total, 3);
    }
  });

  it('processing time is fast and wrong; waiting makes it right and slower', () => {
    const wrong = play(eventLevel('stream-event', { timeSemantics: 'processing' }, { params: late }));
    expect(wrong.r.p99Ms).toBeLessThan(4000);
    expect(wrong.bad['wrong-window']! / wrong.r.total).toBeGreaterThan(0.3);
    const lost = (wait: number, allowed = 0) => play(eventLevel('stream-event', { timeSemantics: 'event', watermarkDelaySec: wait, allowedLatenessSec: allowed }, { params: late }));
    const [d0, d5, d8] = [lost(0), lost(5), lost(8)];
    expect(d0.bad['late-dropped']!).toBeGreaterThan(10 * d5.bad['late-dropped']!);
    expect(d5.bad['late-dropped']!).toBeGreaterThan(d8.bad['late-dropped']!);
    expect(d8.r.p99Ms).toBeGreaterThan(d5.r.p99Ms);
    const all = lost(15);
    expect(all.bad['watermark-wait']! / all.r.total).toBeGreaterThan(0.95);
  });

  it('allowed lateness turns drops into cheaper corrections and costs upkeep', () => {
    const drop = play(eventLevel('stream-event', { timeSemantics: 'event', watermarkDelaySec: 5 }, { params: late }));
    const fix = play(eventLevel('stream-event', { timeSemantics: 'event', watermarkDelaySec: 5, allowedLatenessSec: 20 }, { params: late }));
    expect(fix.bad['late-dropped'] ?? 0).toBe(0);
    expect(fix.bad['late-update']).toBeCloseTo(drop.bad['late-dropped']!, 0);
    expect(fix.r.budgetUsed).toBeCloseTo(fix.bad['late-update']! * 0.2, 3);
    expect(fix.sim.nodeUpkeep(fix.sim.node('job')!)).toBeCloseTo(5 * 1.4, 6);
  });
});

describe('crashes and exactly-once (7-3)', () => {
  const crash = [{ kind: 'job-crash', at: 22, duration: 3 }];
  const ckpt = (checkpointSec: number, sinkMode: string, more: Parameters<typeof eventLevel>[2] = {}) => play(eventLevel('stream-ckpt', { checkpointSec, sinkMode }, { events: crash, ...more }));

  it('without a checkpoint the windows in memory are lost, and nothing else', () => {
    const { r, bad } = ckpt(0, 'idempotent');
    expect(bad['state-lost']).toBeGreaterThan(400);
    expect(bad['state-lost']).toBeLessThan(1400);
    expect(r.good + r.bad).toBeCloseTo(r.total, 3);
  });

  it('checkpoint + idempotent or transactional sink: every event counts exactly once', () => {
    for (const mode of ['idempotent', 'transactional']) {
      for (const every of [3, 5, 10]) {
        const { r, bad } = ckpt(every, mode);
        expect(bad['state-lost'] ?? 0, mode).toBe(0);
        expect(bad['double-count'] ?? 0, mode).toBe(0);
        expect(r.good + r.bad, `${mode} ${every}`).toBeCloseTo(r.total, 3);
      }
    }
  });

  it('checkpoint + append adds windows published since the checkpoint twice', () => {
    // Four windows were written completely since second 20 and one partly.
    const { r, bad } = ckpt(10, 'append', { events: [{ kind: 'job-crash', at: 29, duration: 3 }] });
    expect(bad['double-count']).toBeGreaterThan(1600);
    expect(bad['double-count']).toBeLessThan(2000);
    expect(bad['state-lost'] ?? 0).toBe(0);
    // Every event was counted once; the complete repeats come on top.
    expect(r.good + r.bad).toBeGreaterThan(r.total + 1500);
  });

  it('a deduplicator in front of the job drops the replay', () => {
    const { bad } = ckpt(10, 'idempotent', { dedup: true });
    expect(bad['state-lost']).toBeGreaterThan(300);
  });

  it('transactional results wait for the checkpoint', () => {
    const p50 = (mode: string) => play(eventLevel('stream-ckpt', { checkpointSec: 10, sinkMode: mode })).r.p50Ms;
    expect(p50('transactional')).toBeGreaterThan(p50('idempotent') + 2000);
  });

  it('checkpoints use computing power', () => {
    const sim = new Sim(eventLevel('stream-ckpt', { checkpointSec: 5, sinkMode: 'idempotent' }), content, 1);
    expect(sim.capacity(sim.node('job')!)).toBeCloseTo(800 * 0.8, 6);
    // The shortest interval is never the bargain: every step down costs more.
    const cap = (checkpointSec: number) => {
      const s = new Sim(eventLevel('stream-ckpt', { checkpointSec, sinkMode: 'idempotent' }), content, 1);
      return s.capacity(s.node('job')!);
    };
    for (let k = 1; k < 30; k++) expect(cap(k)).toBeLessThan(cap(k + 1));
  });

  it('transactional writes without a checkpoint never commit, and the postmortem names the reason', () => {
    const { r, bad } = play(eventLevel('stream-ckpt', { checkpointSec: 0, sinkMode: 'transactional' }));
    expect(bad['checkpoint-wait']).toBeCloseTo(r.total, 0);
    expect(bad.timeout ?? 0).toBe(0);
  });

  it('is deterministic', () => {
    const l = eventLevel('stream-ckpt', { checkpointSec: 5, sinkMode: 'idempotent' }, { events: crash });
    expect(JSON.stringify(play(l).r)).toBe(JSON.stringify(play(l).r));
  });
});

// ---------------------------------------------------------------- 7-4 batch next to online requests

function mixedLevel(policy: Cfg, opts: { dedicated?: boolean; units?: number; deadline?: number; rate?: Array<[number, number]> } = {}): LevelDef {
  return {
    ...base,
    id: 't7-4',
    slo: { target: 0.01, latencyMs: 300 },
    sources: [{ id: 'internet', component: 'internet', x: 0, y: 0 }],
    prebuilt: [
      { id: 'pool', component: 'shared-pool', x: 1, y: 0, tier: 1, config: policy },
      { id: 'db', component: 'primary', x: 2, y: 0, tier: 1 },
      { id: 'sched', component: 'batch-scheduler', x: 1, y: 2 },
      ...(opts.dedicated ? [{ id: 'batch', component: 'batch-pool', x: 2, y: 2 }] : []),
    ],
    prelinks: [['internet', 'pool'], ['pool', 'db']],
    waves: [
      {
        duration: 30,
        traffic: [{ type: 'order-view', from: 'internet', rate: opts.rate ?? [[0, 300]] }],
        events: [{ kind: 'batch-job', at: 5, params: { units: opts.units ?? 5000, deadline: opts.deadline ?? 20 } }],
      },
    ],
  };
}

describe('mixed workloads (7-4)', () => {
  it('without isolation batch crowds out online requests, and the postmortem says so', () => {
    const { bad } = play(mixedLevel({}));
    expect((bad['batch-interference'] ?? 0) + (bad['batch-interference-slow'] ?? 0)).toBeGreaterThan(300);
    expect(bad['queue-full'] ?? 0).toBe(0);
  });

  it('priority gives way to an online spike and takes the capacity back afterwards', () => {
    const share: Record<number, number> = {};
    const sim = runWave(new Sim(mixedLevel({ batchPolicy: 'priority' }, { units: 9000, deadline: 24, rate: [[0, 200], [12, 200], [13, 420], [18, 420], [19, 200], [30, 200]] }), content, 1), (s) => {
      if (s.state.phase === 'wave') share[s.state.waveTick] = s.capacity(s.node('pool')!);
    });
    expect(share[100]).toBeLessThan(400); // most of the cluster works on batch
    expect(share[170]!).toBeGreaterThan(500); // online spike: batch steps back
    expect(share[230]!).toBeLessThan(500);
    expect(badBy(sim)['batch-interference'] ?? 0).toBeLessThan(0.01);
  });

  it('a small quota protects latency but misses the deadline', () => {
    const { bad } = play(mixedLevel({ batchPolicy: 'quota', batchQuotaPct: 10 }));
    // 80 units/s for 20 s leaves 3,400 units: one failure per 4 units.
    expect(bad['batch-overdue']).toBeCloseTo(850, -1);
    expect(bad['batch-interference'] ?? 0).toBe(0);
  });

  it('a dedicated cluster leaves the shared one alone', () => {
    const { sim, r } = play(mixedLevel({}, { dedicated: true }));
    expect(r.bad).toBeLessThan(1);
    expect(sim.state.reports[0]!.timeline.some((e) => e.kind === 'batch-done')).toBe(true);
  });
});

// ---------------------------------------------------------------- 7-5 risk engine

function riskLevel(opts: { features?: Cfg; policy?: string; crash?: [number, number]; stolen?: number } = {}): LevelDef {
  const rate: Array<[number, number]> = [[10, 0], [10, opts.stolen ?? 10], [30, opts.stolen ?? 10], [30, 0]];
  return {
    ...base,
    id: 't7-5',
    slo: { target: 0.01, latencyMs: 300 },
    sources: [{ id: 'internet', component: 'internet', x: 0, y: 0 }],
    prebuilt: [
      { id: 'app', component: 'server', x: 1, y: 0, tier: 2 },
      { id: 'risk', component: 'risk-engine', x: 2, y: 0, config: { staleFeaturePolicy: opts.policy ?? 'allow' } },
      { id: 'pay', component: 'primary', x: 3, y: 0, tier: 1 },
      { id: 'log', component: 'event-log', x: 4, y: 0 },
      ...(opts.features
        ? [
            { id: 'job', component: 'stream-risk', x: 5, y: 0, tier: 1, config: opts.features },
            { id: 'store', component: 'result-store', x: 3, y: 2, tier: 1 },
          ]
        : []),
    ],
    prelinks: [
      ['internet', 'app'], ['app', 'risk'], ['risk', 'pay'], ['pay', 'log'],
      ...(opts.features ? ([['log', 'job'], ['job', 'store'], ['risk', 'store']] as Array<[string, string]>) : []),
    ],
    params: { streamKeys: 500, featureScans: 10, detectAfterSec: 1, featureMaxLagSec: 7 },
    waves: [
      {
        duration: 40,
        traffic: [
          { type: 'risk-pay', from: 'internet', rate: [[0, 200]] },
          { type: 'stolen-pay', from: 'internet', rate },
        ],
        events: [{ kind: 'fraud-campaign', at: 10, duration: 20 }, ...(opts.crash ? [{ kind: 'job-crash', at: opts.crash[0], duration: opts.crash[1] }] : [])],
      },
    ],
  };
}
const quick: Cfg = { windowSec: '1', checkpointSec: 5, sinkMode: 'idempotent' };
const exact: Cfg = { windowSec: '10', watermarkDelaySec: 10, checkpointSec: 10, sinkMode: 'transactional' };

describe('risk engine (7-5)', () => {
  it('computing features per payment drowns the database', () => {
    const { bad } = play(riskLevel());
    expect(bad['feature-scan-overload']).toBeGreaterThan(3000);
    expect(bad['queue-full'] ?? 0).toBe(0);
  });

  it('fresh features catch an attack within seconds, exact ones much later', () => {
    const a = play(riskLevel({ features: quick }));
    const b = play(riskLevel({ features: exact }));
    expect(a.bad['fraud-loss']).toBeGreaterThan(10); // nobody can know in the first second
    expect(a.bad['fraud-loss']).toBeLessThan(60);
    expect(b.bad['fraud-loss']).toBeGreaterThan(3 * a.bad['fraud-loss']!);
    // Every payment, honest or stolen, is counted once.
    for (const x of [a, b]) expect(x.r.good + x.r.bad).toBeCloseTo(x.r.total, 3);
  });

  it('while features are stale, a second check trades fraud for annoyed customers', () => {
    const allow = play(riskLevel({ features: quick, crash: [11, 9] }));
    const ask = play(riskLevel({ features: quick, crash: [11, 9], policy: 'challenge' }));
    expect(ask.bad['fraud-loss']).toBeLessThan(allow.bad['fraud-loss']! * 0.8);
    expect(ask.bad.challenged).toBeGreaterThan(200);
    expect(allow.bad.challenged ?? 0).toBe(0);
    expect(ask.r.good + ask.r.bad).toBeCloseTo(ask.r.total, 3);
    // Challenged payments still feed the features, so the engine recovers by itself.
    expect(ask.bad.challenged).toBeLessThan(200 * 15);
  });

  it('features computed on the way to the database cost the same behind any detour', () => {
    // A balancer between the engine and the database must not hide the feature queries.
    const l = riskLevel();
    const detour: LevelDef = {
      ...l,
      prebuilt: [...l.prebuilt!, { id: 'mid', component: 'lb', x: 2, y: 2 }],
      prelinks: [...l.prelinks!.filter(([a]) => a !== 'risk'), ['risk', 'mid'], ['mid', 'pay']],
    };
    expect(play(detour).bad['feature-scan-overload']).toBeGreaterThan(3000);
  });

  it('a spare job that reads nothing does not draw the crash away from the real one', () => {
    const l = riskLevel({ features: quick, crash: [11, 9] });
    const spare: LevelDef = { ...l, prebuilt: [{ id: 'spare', component: 'stream-risk', x: 9, y: 4 }, ...l.prebuilt!] };
    expect(play(spare).bad['fraud-loss']).toBeCloseTo(play(l).bad['fraud-loss']!, 6);
  });

  it('change events wait in the log instead of timing out, and the wave still ends', () => {
    // 100 events/s of capacity below the traffic: the backlog is far older than the event timeout.
    const l = riskLevel({ features: { windowSec: '1', checkpointSec: 1, sinkMode: 'idempotent' }, stolen: 0 });
    const { sim, r } = play(l);
    expect(r.good + r.bad).toBeCloseTo(r.total, 3);
    // 800 x 1/5 = 160 events/s for the whole wave and the 30 s the core keeps draining.
    expect(sim.node('job')!.served).toBeGreaterThan(160 * 45);
    expect(sim.state.phase).toBe('won');
  });

  it('closing a wave with results still in flight never charges them to users', () => {
    // Far more writes than the store takes: refused and dropped writes are retried until the wave is closed.
    const l = riskLevel({ features: quick });
    const { sim, r } = play({ ...l, params: { ...l.params, streamKeys: 4000 } });
    expect(sim.state.tick).toBeLessThanOrEqual(701);
    expect(r.good + r.bad).toBeCloseTo(r.total, 3);
    expect(sim.state.scheduled.length + sim.state.transit.length).toBe(0);
  });
});

// ---------------------------------------------------------------- whole levels

describe('chapter 7 levels', () => {
  const levelOf = (id: string) => levels.find((l) => l.id === id)!;
  const planOf = (id: string, name: string) => references[id]!.find((p) => p.name === name)!;

  /** Play a failing reference; returns the state before the lost wave and the state after it. */
  function lose(id: string, plan: ReferencePlan): { attempt: SimState; end: SimState } {
    const sim = new Sim(levelOf(id), content, 7);
    const alias: Record<string, string> = {};
    const at = (x: string) => alias[x] ?? x;
    let attempt = sim.state;
    const phase = () => sim.state.phase;
    while (phase() === 'prep') {
      for (const s of plan.before[sim.state.wave] ?? []) {
        if ('build' in s) {
          const r = sim.command({ kind: 'build', component: s.build, x: s.at[0], y: s.at[1] });
          if (r.ok && r.id) alias[s.as] = r.id;
        } else if ('connect' in s) sim.command({ kind: 'connect', from: at(s.connect[0]), to: at(s.connect[1]) });
        else if ('disconnect' in s) sim.command({ kind: 'disconnect', link: sim.state.links.find((l) => l.from === at(s.disconnect[0]) && l.to === at(s.disconnect[1]))!.id });
        else if ('upgrade' in s) sim.command({ kind: 'upgrade', node: at(s.upgrade) });
        else if ('configure' in s) sim.command({ kind: 'configure', node: at(s.configure), key: s.key, value: s.value });
      }
      attempt = JSON.parse(JSON.stringify(sim.state)) as SimState;
      sim.command({ kind: 'start-wave' });
      while (phase() === 'wave') sim.step();
    }
    expect(phase()).toBe('lost');
    return { attempt, end: sim.state };
  }

  it('a retry from the saved prep state plays the same wave again', () => {
    for (const id of ['7-1', '7-2', '7-3', '7-4', '7-5']) {
      const plan = references[id]!.filter((p) => p.expect === 'fail').at(-1)!;
      const { attempt, end } = lose(id, plan);
      const again = new Sim(levelOf(id), content, 7);
      again.state = JSON.parse(JSON.stringify(attempt)) as SimState;
      again.command({ kind: 'start-wave' });
      while (again.state.phase === 'wave') again.step();
      expect(JSON.stringify(again.state), id).toBe(JSON.stringify(end));
    }
  });

  it('labels only read the state', () => {
    const sim = new Sim(levelOf('7-2'), content, 1);
    sim.command({ kind: 'start-wave' });
    const before = JSON.stringify(sim.state);
    for (const n of sim.state.nodes) sim.nodeInfo(n), sim.inspect(n);
    expect(JSON.stringify(sim.state)).toBe(before);
  });

  const advice = (id: string, name: string) => advise(levelOf(id), content, references[id]!, lose(id, planOf(id, name)).attempt);

  it('advice after 7-1 and 7-5 is the stream pipeline, not a bigger database or half a pipeline', () => {
    for (const [id, plan, job] of [['7-1', 'do-nothing', 'stream-window'], ['7-1', 'intuitive: bigger primary', 'stream-window'], ['7-5', 'do-nothing', 'stream-risk']] as const) {
      const a = advice(id, plan);
      expect(a.holds, plan).toBe(true);
      expect(a.steps.flatMap((s) => (s.kind === 'insert' ? [s.component] : [])).sort()).toEqual(['result-store', job]);
      expect(a.steps.some((s) => s.kind === 'upgrade' && s.node === 'orders')).toBe(false);
    }
  });

  it('advice for a deduplicator that drops the replay is to take it out', () => {
    const a = advice('7-3', 'intuitive: deduplicate, plus checkpoints');
    expect(a.holds).toBe(true);
    expect(a.steps.map((s) => s.kind)).toEqual(['bypass']);
  });
});
