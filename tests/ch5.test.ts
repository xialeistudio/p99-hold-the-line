import { describe, expect, it } from 'vitest';
import { content, levels } from '../src/content';
import { Sim } from '../src/sim';
import { alertingOf } from '../src/sim/mechanics/alerting';
import { faultsOf } from '../src/sim/mechanics/faults';
import { anySlow, shardCount } from '../src/sim/mechanics/fanout';

const level = (id: string) => levels.find((l) => l.id === id)!;

function runWave(sim: Sim, ticks = 100000): void {
  sim.command({ kind: 'start-wave' });
  for (let i = 0; i < ticks && sim.state.phase === 'wave'; i++) sim.step();
}

describe('telemetry (fog of war)', () => {
  it('hides instrumentable nodes until telemetry is on, and charges for it', () => {
    const sim = new Sim(level('5-1'), content, 1);
    const db = sim.node('db')!;
    expect(sim.observed(db)).toBe(false);
    expect(sim.observed(sim.node('lb')!)).toBe(true);
    expect(sim.observed(sim.node('internet')!)).toBe(true);
    const before = sim.upkeepPerSec();
    expect(sim.command({ kind: 'configure', node: 'db', key: 'telemetry', value: true }).ok).toBe(true);
    expect(sim.observed(db)).toBe(true);
    expect(sim.upkeepPerSec()).toBeGreaterThan(before);
  });

  it('does not change the simulation: same seed gives the same outcome with and without telemetry', () => {
    const a = new Sim(level('5-1'), content, 7);
    const b = new Sim(level('5-1'), content, 7);
    b.command({ kind: 'configure', node: 'db', key: 'telemetry', value: true });
    runWave(a);
    runWave(b);
    expect(b.state.stats.good).toBeCloseTo(a.state.stats.good, 6);
    expect(a.state.reports[0]!.bad).toBeCloseTo(b.state.reports[0]!.bad, 6);
  });

  it('blames the slow shard, not queueing, for the tail', () => {
    const sim = new Sim(level('5-2'), content, 1);
    sim.command({ kind: 'start-wave' });
    while (sim.state.phase === 'wave') sim.step();
    const report = sim.state.reports[0]!;
    expect(report.outcome).toBe('cleared');
    expect(report.badBy[0]).toMatchObject({ node: 'pool', cause: 'slow-shard' });
    expect(sim.slowCauses.has('slow-shard')).toBe(true);
  });

  it('is off in levels without the fog param', () => {
    const sim = new Sim(level('5-2'), content, 1);
    expect(sim.observed(sim.node('pool')!)).toBe(true);
  });
});

describe('fan-out', () => {
  it('amplifies a rare slow shard: 1-(1-p)^N', () => {
    expect(anySlow(1, 0.01)).toBeCloseTo(0.01, 9);
    expect(anySlow(100, 0.01)).toBeCloseTo(0.634, 3);
    expect(anySlow(40, 0.003)).toBeGreaterThan(0.1);
  });

  it('shard count config changes fan-out, capacity and per-shard service time', () => {
    const sim = new Sim(level('5-2'), content, 1);
    const pool = sim.node('pool')!;
    expect(shardCount(sim, pool)).toBe(40);
    const cap40 = sim.capacity(pool);
    const svc40 = sim.serviceMs(pool);
    sim.command({ kind: 'configure', node: 'pool', key: 'shardCount', value: '10' });
    expect(shardCount(sim, pool)).toBe(10);
    expect(sim.capacity(pool)).toBeCloseTo(cap40 / 4);
    expect(sim.serviceMs(pool)).toBeCloseTo(svc40 * 4);
  });

  it('hedging cuts bad requests and costs ~5% shard capacity; tail is not fixed by capacity', () => {
    const plain = new Sim(level('5-2'), content, 3);
    const hedged = new Sim(level('5-2'), content, 3);
    const capBefore = hedged.capacity(hedged.node('pool')!);
    hedged.command({ kind: 'configure', node: 'pool', key: 'hedgedRequests', value: true });
    expect(hedged.capacity(hedged.node('pool')!)).toBeCloseTo(capBefore / 1.05);
    // Plenty of money: a bigger pool alone must not rescue the plain run.
    plain.command({ kind: 'upgrade', node: 'pool' });
    runWave(plain);
    runWave(hedged);
    expect(hedged.state.reports[0]!.bad).toBeLessThan(plain.state.reports[0]!.bad / 5);
  });
});

describe('faults and alerting', () => {
  function playWave2(rule: string | null, extra: (sim: Sim, am: string) => void = () => {}): Sim {
    const sim = new Sim(level('5-3'), content, 1);
    if (rule) {
      const am = (sim.command({ kind: 'build', component: 'alertmgr', x: 5, y: 6 }) as { id: string }).id;
      sim.command({ kind: 'configure', node: am, key: 'alertRule', value: rule });
      extra(sim, am);
    }
    runWave(sim); // wave 1: blips only
    runWave(sim); // wave 2: a bad deploy
    return sim;
  }

  it('an unnoticed bad deploy runs its full course; a burn-rate page mitigates it', () => {
    const none = playWave2(null);
    const burn = playWave2('burn');
    expect(none.state.reports[1]!.bad).toBeGreaterThan(burn.state.reports[1]!.bad * 3);
    const mitigated = burn.state.reports[1]!.timeline.some((e) => e.kind === 'fault-mitigated');
    expect(mitigated).toBe(true);
  });

  it('CPU threshold alerts page repeatedly on a healthy system and never catch the bad deploy', () => {
    const sim = new Sim(level('5-3'), content, 1);
    const am = (sim.command({ kind: 'build', component: 'alertmgr', x: 5, y: 6 }) as { id: string }).id;
    sim.command({ kind: 'configure', node: am, key: 'alertRule', value: 'cpu' });
    runWave(sim);
    const st = alertingOf(sim);
    expect(st.noise).toBeGreaterThan(10);
    expect(st.fatigue).toBeGreaterThan(0.3);
    expect(sim.state.reports[0]!.timeline.some((e) => e.kind === 'alert-storm')).toBe(true);
  });

  it('on-call fatigue slows the response to a real page', () => {
    const times: Record<string, number> = {};
    for (const rule of ['burn', 'both']) {
      const sim = new Sim(level('5-3'), content, 1);
      const am = (sim.command({ kind: 'build', component: 'alertmgr', x: 5, y: 6 }) as { id: string }).id;
      sim.command({ kind: 'configure', node: am, key: 'alertRule', value: rule });
      sim.command({ kind: 'configure', node: am, key: 'alertCpuPercent', value: 60 });
      runWave(sim);
      runWave(sim);
      const e = sim.state.reports[1]!.timeline.find((t) => t.kind === 'fault-mitigated');
      times[rule] = e?.value ?? 999;
    }
    expect(times.both).toBeGreaterThan(times.burn! * 2);
  });

  it('an edge fault is blind to internal signals until a probe is deployed', () => {
    const lvl = level('5-4');
    const edgeOnly = { ...lvl, waves: [lvl.waves[1]!] };
    const view = (withProbe: boolean) => {
      const sim = new Sim(edgeOnly, content, 1);
      if (withProbe) sim.command({ kind: 'build', component: 'probe', x: 8, y: 6 });
      sim.command({ kind: 'start-wave' });
      for (let i = 0; i < 250; i++) sim.step(); // 25 s: edge fault active since 15 s
      return { sim, errors: sim.liveErrorRate(), view: sim.signalView() };
    };
    const blind = view(false);
    expect(blind.view).toBe('internal');
    expect(blind.errors).toBeLessThan(0.01);
    expect(blind.sim.budgetLeft()).toBeLessThan(1); // the budget still burns
    const seen = view(true);
    expect(seen.view).toBe('user');
    // The same failures are visible in the user view.
    expect(seen.errors).toBeGreaterThan(0.1);
  });

  it('is deterministic', () => {
    const a = playWave2('both');
    const b = playWave2('both');
    expect(a.state.reports.map((r) => r.bad)).toEqual(b.state.reports.map((r) => r.bad));
    expect(faultsOf(a).length).toBe(faultsOf(b).length);
  });
});
