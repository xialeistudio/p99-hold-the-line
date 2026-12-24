import { describe, expect, it } from 'vitest';
import { content, levels, references } from '../src/content';
import { autoscaleState, percentile, LATENCY_EDGES, rateAt, runPlan, Sim, TICK_SEC } from '../src/sim';

const level11 = levels.find((l) => l.id === '1-1')!;

describe('rateAt', () => {
  it('interpolates piecewise-linear curves and clamps the ends', () => {
    const c = [[0, 10], [10, 20], [20, 20]] as const;
    expect(rateAt(c, -1)).toBe(10);
    expect(rateAt(c, 5)).toBe(15);
    expect(rateAt(c, 15)).toBe(20);
    expect(rateAt(c, 99)).toBe(20);
  });
});

describe('determinism', () => {
  it('same seed + same plan gives an identical final state', () => {
    const plan = references['1-1']!.find((p) => p.expect === 'pass')!;
    const a = runPlan(level11, content, plan, 42).state;
    const b = runPlan(level11, content, plan, 42).state;
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('move relocates a node to an empty cell, also during a wave, without changing the result', () => {
    const run = (moveIt: boolean) => {
      const sim = new Sim(level11, content, 3);
      const id = (sim.command({ kind: 'build', component: 'server', x: 4, y: 3 }) as { id: string }).id;
      sim.command({ kind: 'connect', from: 'internet', to: id });
      expect(sim.command({ kind: 'move', node: id, x: 0, y: sim.level.sources[0]!.y }).ok).toBe(false); // occupied
      expect(sim.command({ kind: 'move', node: id, x: 99, y: 0 }).ok).toBe(false); // out of bounds
      sim.command({ kind: 'start-wave' });
      for (let i = 0; i < 50; i++) sim.step();
      if (moveIt) expect(sim.command({ kind: 'move', node: id, x: 6, y: 1 }).ok).toBe(true);
      while (sim.state.phase === 'wave') sim.step();
      return sim.state;
    };
    const moved = run(true);
    expect(moved.nodes.find((n) => n.x === 6 && n.y === 1)).toBeDefined();
    const still = run(false);
    expect(moved.budgetUsed).toBe(still.budgetUsed);
    expect(moved.money).toBe(still.money);
  });

  it('a sim restored from a prep-phase snapshot replays the next wave identically (retry wave)', () => {
    const sim = new Sim(level11, content, 5);
    const id = (sim.command({ kind: 'build', component: 'server', x: 4, y: 3 }) as { id: string }).id;
    sim.command({ kind: 'connect', from: 'internet', to: id });
    sim.command({ kind: 'start-wave' });
    while (sim.state.phase === 'wave') sim.step();
    expect(sim.state.phase).toBe('prep');
    const snapshot = structuredClone(sim.state);
    const play = (x: Sim) => {
      x.command({ kind: 'start-wave' });
      while (x.state.phase === 'wave') x.step();
      return JSON.stringify(x.state);
    };
    const restored = new Sim(level11, content, 5);
    restored.state = structuredClone(snapshot);
    expect(play(restored)).toBe(play(sim));
  });

  it('different seeds give different noise', () => {
    const plan = references['1-1']!.find((p) => p.expect === 'pass')!;
    const a = runPlan(level11, content, plan, 1).state;
    const b = runPlan(level11, content, plan, 2).state;
    expect(a.reports[0]!.total).not.toBe(b.reports[0]!.total);
  });
});

describe('commands', () => {
  const fresh = () => new Sim(level11, content, 1);

  it('builds, connects and rejects invalid actions', () => {
    const sim = fresh();
    const r = sim.command({ kind: 'build', component: 'server', x: 4, y: 3 });
    expect(r.ok).toBe(true);
    const id = (r as { id: string }).id;
    expect(sim.command({ kind: 'build', component: 'server', x: 4, y: 3 })).toEqual({ ok: false, error: 'occupied' });
    expect(sim.command({ kind: 'build', component: 'server', x: 99, y: 0 })).toEqual({ ok: false, error: 'out-of-bounds' });
    expect(sim.command({ kind: 'build', component: 'lb', x: 1, y: 1 })).toEqual({ ok: false, error: 'locked' });
    expect(sim.command({ kind: 'connect', from: 'internet', to: id }).ok).toBe(true);
    expect(sim.command({ kind: 'connect', from: 'internet', to: id })).toEqual({ ok: false, error: 'duplicate-link' });
    expect(sim.command({ kind: 'connect', from: id, to: 'internet' })).toEqual({ ok: false, error: 'max-in' });
  });

  it('rejects cycles', () => {
    const sim = new Sim({ ...level11, unlocked: ['server'], startMoney: 1000 }, content, 1);
    const a = (sim.command({ kind: 'build', component: 'server', x: 1, y: 1 }) as { id: string }).id;
    const b = (sim.command({ kind: 'build', component: 'server', x: 2, y: 1 }) as { id: string }).id;
    expect(sim.command({ kind: 'connect', from: a, to: b }).ok).toBe(true);
    expect(sim.command({ kind: 'connect', from: b, to: a })).toEqual({ ok: false, error: 'cycle' });
  });

  it('refunds only what was spent in the current prep phase', () => {
    const sim = fresh();
    const start = sim.state.money;
    const id = (sim.command({ kind: 'build', component: 'server', x: 4, y: 3 }) as { id: string }).id;
    sim.command({ kind: 'remove', node: id });
    expect(sim.state.money).toBe(start);

    const id2 = (sim.command({ kind: 'build', component: 'server', x: 4, y: 3 }) as { id: string }).id;
    sim.command({ kind: 'connect', from: 'internet', to: id2 });
    sim.command({ kind: 'start-wave' });
    while (sim.state.phase === 'wave') sim.step();
    const before = sim.state.money;
    sim.command({ kind: 'remove', node: id2 });
    expect(sim.state.money).toBe(before);
  });

  it('blocks building during a wave', () => {
    const sim = fresh();
    sim.command({ kind: 'start-wave' });
    expect(sim.command({ kind: 'build', component: 'server', x: 4, y: 3 })).toEqual({ ok: false, error: 'not-prep' });
  });
});

describe('routing policy', () => {
  const level12 = levels.find((l) => l.id === '1-2')!;
  const flowAfterWave = (policy?: 'weighted') => {
    const sim = new Sim({ ...level12, startMoney: 10000 }, content, 1);
    const build = (c: string, x: number, y: number) => (sim.command({ kind: 'build', component: c, x, y }) as { id: string }).id;
    const lb = build('lb', 3, 3);
    const big = build('server', 6, 2);
    const small = build('server', 6, 4);
    sim.command({ kind: 'upgrade', node: big });
    sim.command({ kind: 'connect', from: 'internet', to: lb });
    sim.command({ kind: 'connect', from: lb, to: big });
    sim.command({ kind: 'connect', from: lb, to: small });
    if (policy) expect(sim.command({ kind: 'configure', node: lb, key: 'policy', value: policy }).ok).toBe(true);
    sim.command({ kind: 'start-wave' });
    for (let i = 0; i < 100; i++) sim.step();
    return { big: sim.node(big)!.served, small: sim.node(small)!.served };
  };

  it('round robin splits equally regardless of size', () => {
    const r = flowAfterWave();
    expect(r.big / r.small).toBeCloseTo(1, 1);
  });

  it('weighted round robin splits by capacity', () => {
    const r = flowAfterWave('weighted');
    expect(r.big / r.small).toBeCloseTo(2, 1);
  });

  it('rejects policies the component does not offer', () => {
    const sim = new Sim(level11, content, 1);
    const id = (sim.command({ kind: 'build', component: 'server', x: 4, y: 3 }) as { id: string }).id;
    expect(sim.command({ kind: 'configure', node: id, key: 'policy', value: 'weighted' })).toEqual({ ok: false, error: 'invalid-config' });
  });
});

describe('cache and autoscaling', () => {
  const lvl = (traffic: 'read' | 'api', rate: Array<readonly [number, number]>, unlocked: string[]) => ({
    ...level11,
    startMoney: 100000,
    // no error budget pressure: these tests look at mechanics, not at winning
    slo: { target: 0, latencyMs: 200 },
    unlocked,
    waves: [{ duration: 30, traffic: [{ type: traffic, from: 'internet', rate }] }],
  });
  const build = (sim: Sim, c: string, x: number, y: number) => (sim.command({ kind: 'build', component: c, x, y }) as { id: string }).id;

  it('cache hits never reach the database', () => {
    const sim = new Sim(lvl('read', [[0, 60]], ['server', 'cache', 'db']), content, 1);
    const app = build(sim, 'server', 2, 3);
    const cache = build(sim, 'cache', 4, 3);
    const db = build(sim, 'db', 6, 3);
    sim.command({ kind: 'connect', from: 'internet', to: app });
    sim.command({ kind: 'connect', from: app, to: cache });
    sim.command({ kind: 'connect', from: cache, to: db });
    sim.command({ kind: 'start-wave' });
    while (sim.state.phase === 'wave') sim.step();
    const hit = content.components.cache!.tiers[0]!.hitRatio!;
    expect(sim.node(db)!.served / sim.node(cache)!.served).toBeCloseTo(1 - hit, 2);
    expect(sim.state.phase).toBe('won');
  });

  it('autoscaling adds instances after warm-up and scales back in', () => {
    const sim = new Sim(lvl('api', [[0, 50], [10, 50], [11, 400], [20, 400], [21, 50]], ['asg']), content, 1);
    const asg = build(sim, 'asg', 3, 3);
    sim.command({ kind: 'connect', from: 'internet', to: asg });
    sim.command({ kind: 'start-wave' });
    const as = content.components.asg!.autoscale!;
    const at = (sec: number) => {
      while (sim.state.phase === 'wave' && sim.state.waveTick < Math.round(sec / TICK_SEC)) sim.step();
      return autoscaleState(sim.node(asg)!)!;
    };
    expect(at(10).instances).toBe(as.defaultMin);
    expect(at(11.5).pending.length).toBeGreaterThan(0); // launched, still warming up
    expect(at(11.5).instances).toBe(as.defaultMin);
    expect(at(19).instances).toBeGreaterThanOrEqual(Math.ceil(400 / (as.unitCapacity * as.targetUtil)) - 1);
    // load drops back to 50 QPS at 21 s; after the scale-in delay the group shrinks to its minimum
    expect(at(29).instances).toBe(as.defaultMin);
  });

  it('raising the minimum during a wave launches instances that still warm up', () => {
    const sim = new Sim(lvl('api', [[0, 50]], ['asg']), content, 1);
    const asg = build(sim, 'asg', 3, 3);
    sim.command({ kind: 'connect', from: 'internet', to: asg });
    sim.command({ kind: 'start-wave' });
    for (let i = 0; i < 10; i++) sim.step();
    const as = content.components.asg!.autoscale!;
    expect(sim.command({ kind: 'configure', node: asg, key: 'minInstances', value: 6 }).ok).toBe(true);
    expect(autoscaleState(sim.node(asg)!)!.instances).toBe(as.defaultMin); // not instant
    sim.step();
    expect(autoscaleState(sim.node(asg)!)!.pending.length).toBe(6 - as.defaultMin);
    for (let i = 0; i < Math.round(as.warmupSec / TICK_SEC) + 1; i++) sim.step();
    expect(autoscaleState(sim.node(asg)!)!.instances).toBe(6);
  });
});

describe('latency model', () => {
  it('P99 rises with utilization before any request is dropped', () => {
    // One small server (100 QPS) at constant load: compare light vs heavy utilization.
    const p99At = (rps: number) => {
      const lvl = {
        ...level11,
        waves: [{ duration: 30, traffic: [{ type: 'api', from: 'internet', rate: [[0, rps]] as const }] }],
      };
      const sim = new Sim(lvl, content, 1);
      const id = (sim.command({ kind: 'build', component: 'server', x: 4, y: 3 }) as { id: string }).id;
      sim.command({ kind: 'connect', from: 'internet', to: id });
      sim.command({ kind: 'start-wave' });
      while (sim.state.phase === 'wave') sim.step();
      const r = sim.state.reports[0]!;
      const failed = r.badBy.filter((b) => b.cause !== 'slow').reduce((a, b) => a + b.count, 0);
      return { p99: r.p99Ms, failed };
    };
    const light = p99At(30);
    const heavy = p99At(90);
    expect(heavy.failed).toBeLessThan(1);
    expect(heavy.p99).toBeGreaterThan(light.p99 * 2);
  });

  it('percentile interpolates within buckets', () => {
    const h = LATENCY_EDGES.map(() => 0);
    h[10] = 100;
    const p = percentile(h, 0.5);
    expect(p).toBeGreaterThan(LATENCY_EDGES[9]!);
    expect(p).toBeLessThanOrEqual(LATENCY_EDGES[10]!);
  });

  it('tick constant matches 10 Hz', () => {
    expect(TICK_SEC).toBe(0.1);
  });
});
