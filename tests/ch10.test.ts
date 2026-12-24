import { describe, expect, it } from 'vitest';
import { content, levels, references } from '../src/content';
import { runPlan, Sim, type LevelDef, type NodeState, type PrebuiltNode, type ReferencePlan, type ScriptStep, type SimState, type TrafficStream } from '../src/sim';
import { connections } from '../src/sim/mechanics/aigateway';
import { batchPlan } from '../src/sim/mechanics/inference';

// Unit tests for the chapter 10 mechanics (src/sim/mechanics: inference, aigateway, modelroute, semcache).

const level = (id: string) => levels.find((l) => l.id === id)!;
const tr = (type: string, rate: number): TrafficStream => ({ type, from: 'internet', rate: [[0, rate]] });

/** A one-wave copy of a level: own traffic, no noise, a loose SLO target so only causes matter. */
function oneWave(id: string, traffic: TrafficStream[], over: Partial<LevelDef> = {}, duration = 20): LevelDef {
  const l = level(id);
  return { ...l, startMoney: 1e6, slo: { ...l.slo, target: 0.01 }, waves: [{ duration, traffic }], ...over };
}
function play(l: LevelDef, steps: ScriptStep[] = []): SimState {
  const plan: ReferencePlan = { name: 'test', expect: 'pass', before: { 0: steps } };
  const r = runPlan(l, content, plan, 1);
  expect(r.errors).toEqual([]);
  return r.state;
}
/** Run a level `sec` seconds into its first wave and return the live sim. */
function live(l: LevelDef, sec: number): Sim {
  const sim = new Sim(l, content, 1);
  sim.command({ kind: 'start-wave' });
  for (let i = 0; i < sec * 10; i++) sim.step();
  return sim;
}
const bad = (s: SimState, cause: string) => s.reports.flatMap((r) => r.badBy).filter((b) => b.cause === cause).reduce((a, b) => a + b.count, 0);
/** Requests served by a node, by id or (for nodes built in the test) by component. */
const served = (s: SimState, id: string) => s.nodes.find((n) => n.id === id || n.component === id)!.served;

/** internet -> one GPU node, straight. */
function single(component: string, config: Record<string, string | number>, traffic: TrafficStream[], over: Partial<LevelDef> = {}, duration = 20): LevelDef {
  const gpu: PrebuiltNode = { id: 'gpu', component, x: 5, y: 3, config };
  return oneWave('10-2', traffic, { prebuilt: [gpu], prelinks: [['internet', 'gpu']], params: {}, ...over }, duration);
}
const planOf = (l: LevelDef) => {
  const sim = new Sim(l, content, 1);
  return batchPlan(sim, sim.node('gpu') as NodeState);
};

describe('batch model', () => {
  it('serves one request per GPU when batching is off: 8 GPUs / time per request', () => {
    const p = planOf(single('gpu-node', {}, [tr('ai-chat', 1)]));
    // 400 x 0.2 ms prefill + 200 tokens x 20 ms = 4.08 s
    expect(p.holdMs).toBeCloseTo(4080, 5);
    expect(p.capacity).toBeCloseTo(8 / 4.08, 5);
    expect(p.slots).toBe(1);
  });

  it('gains throughput with the batch size, at the price of slower tokens', () => {
    const at = (maxBatch: number) => planOf(single('gpu-node', { batching: 'continuous', maxBatch }, [tr('ai-chat', 1)]));
    expect(at(8).capacity).toBeGreaterThan(12);
    expect(at(32).capacity).toBeGreaterThan(at(8).capacity * 2);
    expect(at(32).capacity).toBeLessThan(at(8).capacity * 4); // less than linear
    const busy = live(single('gpu-node', { batching: 'continuous', maxBatch: 32 }, [tr('ai-chat', 40)]), 15);
    const quiet = live(single('gpu-node', { batching: 'continuous', maxBatch: 32 }, [tr('ai-chat', 2)]), 15);
    const step = (sim: Sim) => batchPlan(sim, sim.node('gpu')!).stepMs;
    expect(step(quiet)).toBeCloseTo(20, 0);
    expect(step(busy)).toBeCloseTo(20 * (1 + 0.03 * 31), 1);
  });

  it('KV cache memory caps the batch below maxBatch, more so for long requests', () => {
    const slots = (type: string) => planOf(single('gpu-node', { batching: 'continuous', maxBatch: 64 }, [tr(type, 1)])).slots;
    expect(slots('ai-chat')).toBe(33); // 20000 / 600
    expect(slots('ai-long')).toBe(22); // 20000 / 900
  });

  it('request-level batches last as long as their longest answer, so mixed traffic costs capacity', () => {
    const mixed = [tr('ai-short', 4), tr('ai-long', 1)];
    const cap = (batching: string, traffic: TrafficStream[]) => planOf(single('gpu-node', { batching, maxBatch: 16 }, traffic)).capacity;
    expect(cap('request', mixed)).toBeLessThan(cap('continuous', mixed) * 0.6);
    // Nothing to wait for when every answer has the same length.
    expect(cap('request', [tr('ai-short', 5)])).toBeCloseTo(cap('continuous', [tr('ai-short', 5)]), 6);
  });

  it('batching carries traffic that one request at a time cannot', () => {
    const t = [tr('ai-chat', 10)];
    const off = play(single('gpu-node', {}, t));
    const on = play(single('gpu-node', { batching: 'continuous', maxBatch: 32 }, t));
    // Named after the real problem: a plain timeout would advise more nodes.
    expect(bad(off, 'unbatched') + bad(off, 'unbatched-slow')).toBeGreaterThan(100);
    expect(bad(off, 'timeout') + bad(off, 'slow')).toBeLessThan(5);
    expect(on.reports[0]!.bad).toBeLessThan(1);
  });

  it('blames the batch when short answers wait for it to fill and for its longest member', () => {
    const slo = { slo: { target: 0.01, latencyMs: 6000 } };
    const t = [tr('ai-short', 8), tr('ai-long', 1)];
    const request = play(single('gpu-node', { batching: 'request', maxBatch: 32, batchWaitMs: 3000 }, t, slo));
    expect(bad(request, 'batch-straggler')).toBeGreaterThan(50);
    const continuous = play(single('gpu-node', { batching: 'continuous', maxBatch: 32 }, t, slo));
    expect(bad(continuous, 'batch-straggler')).toBe(0);
    expect(continuous.reports[0]!.p50Ms).toBeLessThan(request.reports[0]!.p50Ms / 2);
  });
});

describe('GPU queue: interactive requests and offline jobs', () => {
  const slo = { slo: { target: 0.01, latencyMs: 6000 } };
  const mix = [tr('ai-summary', 2), { type: 'ai-batch-job', from: 'internet', rate: [[0, 8], [10, 8], [10.1, 0], [40, 0]] } as TrafficStream];
  const run = (queuePolicy: string) => play(single('gpu-fixed', { queuePolicy }, mix, slo, 40));

  it('in arrival order users wait behind the jobs, and the postmortem says so', () => {
    const s = run('fifo');
    expect(bad(s, 'queue-behind-jobs') + bad(s, 'job-starved')).toBeGreaterThan(30);
    expect(bad(s, 'slow') + bad(s, 'timeout')).toBeLessThan(3);
  });
  it('with priority users do not notice the jobs, which still finish in time', () => {
    const s = run('priority');
    expect(s.reports[0]!.bad).toBeLessThan(1);
    expect(s.reports[0]!.p99Ms).toBeLessThan(6000);
    expect(s.reports[0]!.good).toBeGreaterThan(155); // 80 interactive + ~80 jobs
  });
  it('jobs are not user requests in the latency histogram, but late ones burn budget', () => {
    const jobs = play(single('gpu-fixed', {}, [tr('ai-batch-job', 2)], slo));
    expect(jobs.reports[0]!.latencyHist.reduce((a, b) => a + b, 0)).toBe(0);
    expect(jobs.reports[0]!.good).toBeCloseTo(40, 0);
    expect(jobs.reports[0]!.income).toBeCloseTo(40 * 0.56, 0);
    const flood = play(single('gpu-fixed', {}, [tr('ai-batch-job', 12)], slo));
    expect(bad(flood, 'job-late')).toBeGreaterThan(20);
    expect(bad(flood, 'timeout')).toBe(0);
  });
  it('accounts for every request exactly once', () => {
    for (const policy of ['fifo', 'priority']) {
      const r = run(policy).reports[0]!;
      expect(r.good + r.bad).toBeCloseTo(r.total, 3);
    }
  });
  it('an on-demand node has to load the model before it serves', () => {
    const l = single('gpu-asg', {}, [tr('ai-summary', 5)], {}, 60);
    const cap = (sec: number) => live(l, sec).capacity(live(l, sec).node('gpu')!);
    expect(cap(20)).toBeCloseTo(3.8, 5);
    expect(cap(30)).toBeCloseTo(7.6, 5);
  });
});

describe('inference gateway', () => {
  const stream: ScriptStep = { configure: 'gateway', key: 'responseMode', value: 'stream' };

  it('buffered responses take the whole generation time, blamed on the gateway; streaming only the first token', () => {
    const l = oneWave('10-3', [tr('ai-chat', 10)]);
    const buffered = play(l);
    expect(buffered.reports[0]!.p50Ms).toBeGreaterThan(4000);
    expect(buffered.reports[0]!.badBy[0]).toMatchObject({ cause: 'buffered-response', node: 'gateway' });
    const s = play(l, [stream]);
    expect(s.reports[0]!.p99Ms).toBeLessThan(400);
    expect(s.reports[0]!.bad).toBeLessThan(1);
  });

  it('holds a connection for the whole generation (QPS x seconds), streamed or not', () => {
    for (const responseMode of ['buffered', 'stream']) {
      const l = oneWave('10-3', [tr('ai-chat', 20)]);
      const sim = live({ ...l, prebuilt: l.prebuilt!.map((p) => (p.id === 'gateway' ? { ...p, config: { responseMode } } : p)) }, 15);
      const n = connections(sim, 'gateway');
      const p = batchPlan(sim, sim.node('gpu-a')!);
      expect(n).toBeGreaterThan(20 * (p.holdMs / 1000) * 0.9);
      expect(n).toBeLessThan(20 * (p.holdMs / 1000) * 1.1);
    }
  });

  it('refuses requests over the connection limit; the larger size has room', () => {
    const l = oneWave('10-3', [tr('ai-chat', 75)]);
    const gpus: ScriptStep[] = [6, 0].flatMap((y, i): ScriptStep[] => [{ build: 'gpu-serve', at: [7, y], as: `g${i}` }, { connect: ['gateway', `g${i}`] }]);
    expect(bad(play(l, [stream, ...gpus]), 'conn-exhausted')).toBeGreaterThan(50);
    expect(bad(play(l, [stream, ...gpus, { upgrade: 'gateway' }]), 'conn-exhausted')).toBe(0);
  });

  it('full batches break the time-per-token target, a batch cap protects it', () => {
    const l = oneWave('10-3', [tr('ai-chat', 60)]);
    const full = play(l, [stream, { upgrade: 'gateway' }]);
    expect(bad(full, 'slow-tokens')).toBeGreaterThan(100);
    const capped = play(l, [stream, { upgrade: 'gateway' }, ...['gpu-a', 'gpu-b'].map((id): ScriptStep => ({ configure: id, key: 'maxBatch', value: 16 }))]);
    expect(bad(capped, 'slow-tokens')).toBe(0);
  });

  it('a node failure cuts off the answers it was streaming', () => {
    const l = oneWave('10-3', [tr('ai-chat', 20)]);
    const s = play({ ...l, waves: [{ ...l.waves[0]!, events: [{ kind: 'node-down', at: 10, duration: 5 }] }] }, [stream]);
    // Half of 20 QPS x ~4.5 s were in progress on the failed node.
    expect(bad(s, 'stream-broken')).toBeGreaterThan(30);
    expect(bad(s, 'stream-broken')).toBeLessThan(60);
  });
});

describe('model routing', () => {
  const l = oneWave('10-4', [tr('ai-easy', 20), tr('ai-hard', 5)]);
  const small: ScriptStep[] = [{ build: 'gpu-small', at: [6, 5], as: 's' }, { connect: ['router', 's'] }];
  const run = (mode: string, extra: ScriptStep[] = []) => play(l, [...small, { configure: 'router', key: 'routeMode', value: mode }, ...extra]);
  const hard = 100; // 5 QPS x 20 s

  it('sends each share of easy and hard questions to the model the policy says', () => {
    for (const [mode, wrong, large] of [['all-large', 0, 500], ['all-small', 1, 0], ['conservative', 0.01, 259], ['balanced', 0.05, 143], ['aggressive', 0.2, 88]] as const) {
      const s = run(mode);
      expect(bad(s, 'low-quality'), mode).toBeCloseTo(hard * wrong, 0);
      expect(served(s, 'gpu-a'), mode).toBeCloseTo(large, -1);
    }
  });
  it('wrong answers are fast and invisible to the error rate', () => {
    const sim = live({ ...l, prebuilt: [...l.prebuilt!.filter((p) => p.id !== 'gpu-a').map((p) => (p.id === 'router' ? { ...p, config: { routeMode: 'all-small' } } : p)), { id: 's', component: 'gpu-small', x: 9, y: 3 }], prelinks: [['internet', 'gateway'], ['gateway', 'router'], ['router', 's']] }, 15);
    expect(sim.liveErrorRate()).toBeLessThan(1e-6);
    expect(sim.liveSli()).toBeLessThan(0.85);
  });
  it('a cascade redoes most of the small model\'s wrong answers on the large one, and answers later', () => {
    const s = run('cascade', [{ connect: ['s', 'gpu-a'] }]);
    expect(served(s, 'gpu-small')).toBeCloseTo(500, -1);
    expect(served(s, 'gpu-a')).toBeCloseTo(hard * 0.95, -1);
    expect(bad(s, 'low-quality')).toBeCloseTo(hard * 0.05, 0);
    expect(s.reports[0]!.p50Ms).toBeGreaterThan(1000); // the check needs the small model's whole answer
    expect(run('balanced').reports[0]!.p50Ms).toBeLessThan(200);
  });
  it('without a link to the large model a cascade cannot repair anything', () => {
    expect(bad(run('cascade'), 'low-quality')).toBeCloseTo(hard, 0);
  });
  it('routes through a load balancer that leads to the right tier, and fails without one', () => {
    const viaLb = play({ ...l, unlocked: [...l.unlocked, 'lb'] }, [
      { build: 'lb', at: [6, 1], as: 'lb' },
      { build: 'gpu-small', at: [8, 5], as: 's' },
      { connect: ['router', 'lb'] },
      { connect: ['lb', 's'] },
      { configure: 'router', key: 'routeMode', value: 'balanced' },
    ]);
    expect(served(viaLb, 'gpu-small')).toBeGreaterThan(300);
    expect(bad(viaLb, 'no-route')).toBe(0);
    const none = play(l, [{ configure: 'router', key: 'routeMode', value: 'balanced' }]);
    expect(bad(none, 'no-route')).toBeGreaterThan(300);
  });
});

describe('answer caches', () => {
  const l = oneWave('10-5', [tr('ai-faq', 40), tr('ai-account', 10)], {}, 40);
  const put = (component: string, cfg: Record<string, number | string> = {}): ScriptStep[] => [
    { build: component, at: [5, 3], as: 'cache' },
    { disconnect: ['gateway', 'gpu-a'] },
    { disconnect: ['gateway', 'gpu-b'] },
    { connect: ['gateway', 'cache'] },
    { connect: ['cache', 'gpu-a'] },
    { connect: ['cache', 'gpu-b'] },
    ...Object.entries(cfg).map(([key, value]): ScriptStep => ({ configure: 'cache', key, value })),
  ];
  const toGpu = (s: SimState) => served(s, 'gpu-a') + served(s, 'gpu-b');
  const total = 2000;

  it('exact matching rarely hits when everyone words the question differently', () => {
    const s = play(l, put('exact-cache'));
    expect(toGpu(s) / total).toBeGreaterThan(0.92);
    expect(bad(s, 'wrong-answer')).toBe(0);
  });
  it('warns when links around the cache are left in place', () => {
    const lines = (steps: ScriptStep[]) => {
      const sim = new Sim(l, content, 1);
      sim.state = play(l, steps);
      return sim.inspect(sim.state.nodes.find((n) => n.component === 'exact-cache')!).map((x) => x.key);
    };
    expect(lines(put('exact-cache'))).not.toContain('inspect.cache-bypass');
    expect(lines(put('exact-cache').filter((s) => !('disconnect' in s)))).toContain('inspect.cache-bypass');
  });
  it('a stricter threshold hits less and is wrong less', () => {
    const run = (simThreshold: number) => play(l, put('sem-cache', { simThreshold, cacheScope: 'public' }));
    const [loose, mid, strict] = [run(0.85), run(0.9), run(0.95)] as const;
    expect(toGpu(loose)).toBeLessThan(toGpu(mid));
    expect(toGpu(mid)).toBeLessThan(toGpu(strict));
    expect(bad(loose, 'wrong-answer')).toBeGreaterThan(bad(mid, 'wrong-answer') * 2);
    expect(bad(mid, 'wrong-answer')).toBeGreaterThan(bad(strict, 'wrong-answer') * 4);
    expect(bad(strict, 'wrong-answer')).toBeGreaterThan(0);
  });
  it('sharing personal answers is wrong far more often; the public scope keeps them out', () => {
    const all = play(l, put('sem-cache', { simThreshold: 0.85, cacheScope: 'all' }));
    const pub = play(l, put('sem-cache', { simThreshold: 0.85, cacheScope: 'public' }));
    expect(bad(all, 'wrong-answer')).toBeGreaterThan(bad(pub, 'wrong-answer') * 4);
  });
  it('a wrong answer costs five failed requests and does not show in the error rate', () => {
    const s = play(l, put('sem-cache'));
    const row = s.reports[0]!.badBy.find((b) => b.cause === 'wrong-answer')!;
    expect(row.cost).toBeCloseTo(row.count * 5, 6);
  });
  it('warms up with the prompts it has seen and stays warm in the next wave', () => {
    const two: LevelDef = { ...l, waves: [l.waves[0]!, l.waves[0]!] };
    const s = play(two, put('sem-cache', { simThreshold: 0.9, cacheScope: 'public' }));
    // `served` is reset per wave: compare the first wave (cold start) with the second.
    const first = play(l, put('sem-cache', { simThreshold: 0.9, cacheScope: 'public' }));
    expect(toGpu(s)).toBeLessThan(toGpu(first) - 50);
  });
});

describe('review regressions', () => {
  const stream: ScriptStep = { configure: 'gateway', key: 'responseMode', value: 'stream' };
  /** The gateway of 10-3 followed by a second one (upgraded, streaming) that owns the GPU links. */
  const second: ScriptStep[] = [
    { build: 'ai-gateway', at: [5, 3], as: 'g2' },
    { upgrade: 'g2' },
    { configure: 'g2', key: 'responseMode', value: 'stream' },
    ...['gpu-a', 'gpu-b'].flatMap((g): ScriptStep[] => [{ disconnect: ['gateway', g] }, { connect: ['g2', g] }]),
    { connect: ['gateway', 'g2'] },
  ];

  it('a buffering gateway still buffers with a streaming one behind it', () => {
    const r = play(oneWave('10-3', [tr('ai-chat', 10)]), second).reports[0]!;
    expect(r.p50Ms).toBeGreaterThan(4000);
    expect(r.badBy[0]).toMatchObject({ cause: 'buffered-response', node: 'gateway' });
  });
  it('a small gateway still runs out of connections with a large one behind it', () => {
    expect(bad(play(oneWave('10-3', [tr('ai-chat', 80)]), [stream, ...second]), 'conn-exhausted')).toBeGreaterThan(50);
  });

  it('a second cache with the same threshold adds no hits', () => {
    const l = oneWave('10-5', [tr('ai-faq', 40)], {}, 40);
    const chain = (n: number): ScriptStep[] => {
      const out: ScriptStep[] = ['gpu-a', 'gpu-b'].map((g) => ({ disconnect: ['gateway', g] }));
      let prev = 'gateway';
      for (let i = 0; i < n; i++) {
        out.push({ build: 'sem-cache', at: [3 + i, 0], as: `c${i}` }, { connect: [prev, `c${i}`] }, { configure: `c${i}`, key: 'simThreshold', value: 0.95 });
        prev = `c${i}`;
      }
      return [...out, ...['gpu-a', 'gpu-b'].map((g): ScriptStep => ({ connect: [prev, g] }))];
    };
    const gpu = (n: number) => {
      const s = play(l, chain(n));
      return served(s, 'gpu-a') + served(s, 'gpu-b');
    };
    expect(gpu(3)).toBeGreaterThan(gpu(1) * 0.98);
  });

  it('answers lost in a crash are bad once, not good and bad, streamed or not', () => {
    const l = oneWave('10-3', [tr('ai-chat', 20)], { slo: { target: 0.01, latencyMs: 10000 } });
    const crash = { ...l, waves: [{ ...l.waves[0]!, events: [{ kind: 'node-down', at: 10, duration: 5 }] }] };
    for (const [steps, cause] of [[[stream], 'stream-broken'], [[], 'node-down']] as Array<[ScriptStep[], string]>) {
      const s = play(crash, steps);
      expect(bad(s, cause), cause).toBeGreaterThan(30);
      const r = s.reports[0]!;
      expect(r.good + r.bad, cause).toBeCloseTo(r.total, 3);
    }
  });

  it('every reference plan accounts for each request exactly once', () => {
    for (const l of levels.filter((x) => x.id.startsWith('10-'))) {
      for (const plan of references[l.id]!) {
        for (const r of runPlan(l, content, plan, 1).state.reports) {
          if (r.outcome === 'cleared') expect(r.good + r.bad, `${l.id} ${plan.name} wave ${r.wave + 1}`).toBeCloseTo(r.total, 3);
        }
      }
    }
  }, 60_000);

  it('a wave replayed from the saved prep state ends the same; the state survives JSON', () => {
    const l = level('10-5');
    const sim = new Sim(l, content, 7);
    expect(sim.command({ kind: 'build', component: 'sem-cache', x: 5, y: 3 }).ok).toBe(true);
    const c = sim.state.nodes.at(-1)!.id;
    sim.state.links = sim.state.links.filter((x) => x.from !== 'gateway');
    for (const [from, to] of [['gateway', c], [c, 'gpu-a'], [c, 'gpu-b']] as const) expect(sim.command({ kind: 'connect', from, to }).ok).toBe(true);
    sim.command({ kind: 'configure', node: c, key: 'cacheScope', value: 'public' });
    const wave = (x: Sim) => {
      x.command({ kind: 'start-wave' });
      while (x.state.phase === 'wave') x.step();
    };
    wave(sim);
    expect(sim.state.phase).toBe('prep');
    const saved = JSON.stringify(sim.state);
    // Only the warm cache carries over; batches in progress and connections do not.
    for (const n of sim.state.nodes) expect(n.ext.inference).toBeUndefined();
    const again = new Sim(l, content, 7);
    again.state = JSON.parse(saved);
    wave(sim);
    wave(again);
    expect(again.state).toEqual(sim.state);
  });

  it('10-6 cannot be won by sending everything to small models behind a cache', () => {
    const small = (i: number): ScriptStep[] => [{ build: 'gpu-small', at: [9, i], as: `s${i}` }, { connect: ['c', `s${i}`] }];
    const plan: ReferencePlan = {
      name: 'small only',
      expect: 'fail',
      before: {
        0: [
          { build: 'ai-gateway', at: [3, 3], as: 'g' }, { connect: ['internet', 'g'] }, { upgrade: 'g' }, { configure: 'g', key: 'responseMode', value: 'stream' },
          { build: 'sem-cache', at: [5, 3], as: 'c' }, { connect: ['g', 'c'] }, { configure: 'c', key: 'simThreshold', value: 0.95 }, { configure: 'c', key: 'cacheScope', value: 'public' },
          ...small(0), ...small(1),
        ],
        2: small(2),
      },
    };
    for (const seed of [1, 2, 3]) {
      const { state, errors } = runPlan(level('10-6'), content, plan, seed);
      expect(errors).toEqual([]);
      expect(state.phase).toBe('lost');
      expect(state.reports.at(-1)!.badBy.some((b) => b.cause === 'low-quality')).toBe(true);
    }
  });
});

describe('GPU quota', () => {
  it('counts prebuilt nodes and refuses to build past it, whatever the money', () => {
    const l = level('10-2');
    const sim = new Sim({ ...l, startMoney: 1e6 }, content, 1);
    expect(sim.command({ kind: 'build', component: 'gpu-node', x: 9, y: 1 }).ok).toBe(true);
    expect(sim.command({ kind: 'build', component: 'gpu-node', x: 9, y: 2 })).toEqual({ ok: false, error: 'quota' });
  });
});
