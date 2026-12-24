import { describe, expect, it } from 'vitest';
import { content, levels } from '../src/content';
import { Sim } from '../src/sim/sim';
import type { Scalar } from '../src/sim';

// Focused tests for the chapter 2 mechanics (workers, calls, retry, breaker, bulkhead, shed, flash).

type Setup = Array<
  | { build: string; at: [number, number]; as: string }
  | { connect: [string, string] }
  | { disconnect: [string, string] }
  | { configure: string; key: string; value: Scalar }
>;

function make(levelId: string, setup: Setup, seed = 1): { sim: Sim; id: (a: string) => string } {
  const level = levels.find((l) => l.id === levelId)!;
  const sim = new Sim(level, content, seed);
  const alias: Record<string, string> = {};
  const id = (a: string) => alias[a] ?? a;
  for (const s of setup) {
    let r;
    if ('build' in s) {
      r = sim.command({ kind: 'build', component: s.build, x: s.at[0], y: s.at[1] });
      if (r.ok && r.id) alias[s.as] = r.id;
    } else if ('connect' in s) r = sim.command({ kind: 'connect', from: id(s.connect[0]), to: id(s.connect[1]) });
    else if ('disconnect' in s) {
      const l = sim.state.links.find((x) => x.from === id(s.disconnect[0]) && x.to === id(s.disconnect[1]));
      r = sim.command({ kind: 'disconnect', link: l?.id ?? '' });
    } else r = sim.command({ kind: 'configure', node: id(s.configure), key: s.key, value: s.value });
    expect(r, JSON.stringify(s)).toMatchObject({ ok: true });
  }
  sim.command({ kind: 'start-wave' });
  return { sim, id };
}

function run(sim: Sim, seconds: number): void {
  for (let i = 0; i < seconds * 10 && sim.state.phase === 'wave'; i++) sim.step();
}

const app21 = (extra: Setup = []): Setup => [
  { build: 'svc', at: [4, 3], as: 'app' },
  { connect: ['internet', 'app'] },
  { connect: ['app', 'recs'] },
  ...extra,
];

describe('workers: Little\'s Law', () => {
  it('a slow dependency lowers the caller\'s capacity; a timeout gives most of it back', () => {
    // Wave 2 of 2-1 slows recs from 15 s: play wave 1, then 20 s of wave 2.
    const play = (extra: Setup) => {
      const { sim, id } = make('2-1', app21(extra));
      while (sim.state.phase === 'wave') sim.step();
      sim.command({ kind: 'start-wave' });
      run(sim, 20);
      return sim.capacity(sim.node(id('app'))!);
    };
    const healthy = (() => {
      const { sim, id } = make('2-1', app21());
      run(sim, 10);
      return sim.capacity(sim.node(id('app'))!);
    })();
    const noTimeout = play([]);
    const withTimeout = play([{ configure: 'app', key: 'timeoutMs', value: 150 }]);
    expect(noTimeout).toBeLessThan(healthy * 0.5);
    expect(withTimeout).toBeGreaterThan(noTimeout * 2);
  });
});

describe('calls: timeouts', () => {
  it('slow calls fail fast with deadline-exceeded and free workers', () => {
    const { sim } = make('2-1', app21([{ configure: 'app', key: 'timeoutMs', value: 150 }]));
    while (sim.state.phase === 'wave') sim.step();
    sim.command({ kind: 'start-wave' });
    run(sim, 20);
    const bad = sim.state.stats.bad;
    expect(Object.keys(bad).some((k) => k.endsWith('|deadline-exceeded'))).toBe(true);
  });

  it('an abandoned call keeps loading the dependency unless the deadline is propagated', () => {
    const loadOnRecs = (propagate: boolean) => {
      const { sim } = make('2-1', app21([{ configure: 'app', key: 'timeoutMs', value: 150 }, { configure: 'app', key: 'propagateDeadline', value: propagate }]));
      while (sim.state.phase === 'wave') sim.step();
      sim.command({ kind: 'start-wave' });
      run(sim, 20);
      return sim.node('recs')!.arrivalRate;
    };
    expect(loadOnRecs(false)).toBeGreaterThan(loadOnRecs(true));
  });
});

const retrySetup = (retries: number, budget: boolean): Setup => [
  { configure: 'app', key: 'retries', value: retries },
  { configure: 'app', key: 'retryBudget', value: budget },
];

describe('retry', () => {
  /** Peak flow on app -> inventory over the first wave (10% errors from 8 s). */
  const peakFlow = (setup: Setup) => {
    const { sim } = make('2-2', setup);
    let peak = 0;
    for (let i = 0; i < 400 && sim.state.phase === 'wave'; i++) {
      sim.step();
      peak = Math.max(peak, sim.state.links.find((l) => l.to === 'inventory')?.flow ?? 0);
    }
    return peak;
  };

  it('retries amplify the load on the dependency, a retry budget caps it', () => {
    const none = peakFlow(retrySetup(0, false));
    const unbounded = peakFlow(retrySetup(3, false));
    const budgeted = peakFlow(retrySetup(3, true));
    expect(unbounded).toBeGreaterThan(none * 1.05);
    expect(budgeted).toBeLessThan(unbounded);
  });

  it('a request that fails its last attempt is reported as retry-exhausted', () => {
    const { sim } = make('2-2', retrySetup(1, false));
    run(sim, 40);
    expect(Object.keys(sim.state.stats.bad).some((k) => k.endsWith('|retry-exhausted'))).toBe(true);
  });

  it('retries conserve requests: nothing is created or lost by the retry machinery', () => {
    const { sim } = make('2-2', retrySetup(3, true));
    while (sim.state.phase === 'wave') sim.step();
    const r = sim.state.reports[0]!;
    expect(r.good + r.bad).toBeGreaterThan(r.total * 0.98);
    expect(r.good + r.bad).toBeLessThan(r.total * 1.02);
  });
});

describe('circuit breaker', () => {
  const setup: Setup = [
    { build: 'svc-cb', at: [4, 3], as: 'app' },
    { connect: ['internet', 'app'] },
    { connect: ['app', 'recs'] },
    { configure: 'app', key: 'timeoutMs', value: 300 },
    { configure: 'app', key: 'breaker', value: true },
    { configure: 'app', key: 'fallback', value: true },
  ];
  const playToOutage = (s: Setup, seconds: number) => {
    const { sim, id } = make('2-3', s);
    while (sim.state.phase === 'wave') sim.step();
    sim.command({ kind: 'start-wave' }); // wave 2: recs hangs from 15 s
    run(sim, seconds);
    return { sim, id };
  };

  it('opens on a failing dependency, fails fast and keeps the workers free', () => {
    const { sim, id } = playToOutage(setup, 20);
    const app = sim.node(id('app'))!;
    expect((app.ext.calls as { brk: { state: string } }).brk.state).not.toBe('closed');
    // Capacity stays near the healthy value because calls are skipped.
    expect(sim.capacity(app)).toBeGreaterThan(300);
    expect(Object.keys(sim.state.stats.bad).some((k) => k.endsWith('|degraded'))).toBe(true);
  });

  it('without a breaker the timeouts alone leave the pool drained', () => {
    const { sim, id } = playToOutage(setup.map((s) => ('key' in s && s.key === 'breaker' ? { ...s, value: false } : s)), 20);
    expect(sim.capacity(sim.node(id('app'))!)).toBeLessThan(300);
  });

  it('recovers after the dependency does', () => {
    const { sim, id } = playToOutage(setup, 50);
    expect((sim.node(id('app'))!.ext.calls as { brk: { state: string } }).brk.state).toBe('closed');
  });
});

describe('bulkhead', () => {
  const base: Setup = [
    { build: 'svc-pool', at: [4, 3], as: 'app' },
    { connect: ['internet', 'app'] },
    { connect: ['app', 'orders-db'] },
    { connect: ['app', 'reports'] },
  ];
  const wave2 = (extra: Setup) => {
    const { sim, id } = make('2-4', [...base, ...extra]);
    while (sim.state.phase === 'wave') sim.step();
    sim.command({ kind: 'start-wave' });
    run(sim, 30); // reports surge from 20 s
    return { sim, id };
  };

  it('a shared pool is starved by slow reports, a bulkhead keeps the capacity for orders', () => {
    const shared = wave2([]);
    const isolated = wave2([{ configure: 'app', key: 'bulkhead', value: true }, { configure: 'app', key: 'bulkheadPct', value: 20 }]);
    const cap = (x: ReturnType<typeof wave2>) => x.sim.capacity(x.sim.node(x.id('app'))!);
    expect(cap(isolated)).toBeGreaterThan(cap(shared) * 2);
    expect(Object.keys(isolated.sim.state.stats.bad).some((k) => k.endsWith('|bulkhead-full'))).toBe(true);
  });

  it('routes each request type to the dependency of its own stage', () => {
    const { sim } = make('2-4', base);
    run(sim, 10);
    expect(sim.state.stats.bad['reports|no-route']).toBeUndefined();
    expect(sim.node('reports')!.served).toBeGreaterThan(0);
    expect(sim.node('orders-db')!.served).toBeGreaterThan(sim.node('reports')!.served);
  });
});

describe('load shedding', () => {
  const limited = (limit: number): Setup => [
    { disconnect: ['internet', 'app'] },
    { build: 'limiter', at: [2, 3], as: 'lim' },
    { connect: ['internet', 'lim'] },
    { connect: ['lim', 'app'] },
    { configure: 'lim', key: 'limitQps', value: limit },
  ];

  it('the limiter admits about its limit and rejects the rest fast', () => {
    const { sim, id } = make('2-5', limited(200));
    run(sim, 30);
    const lim = sim.node(id('lim'))!;
    const rejected = sim.state.stats.bad[`${lim.id}|rate-limited`] ?? 0;
    expect(rejected).toBeGreaterThan(0);
    // Wave 1 offers about 400 QPS: roughly half must have been admitted.
    const admitted = lim.served;
    expect(admitted / 30).toBeGreaterThan(150);
    expect(admitted / 30).toBeLessThan(260);
  });

  it('with priority, low-priority browsing is shed before orders', () => {
    // Wave 1 offers about 130 orders and 270 page views per second; the limit leaves little room.
    const ordersServed = (priority: boolean) => {
      const { sim } = make('2-5', [...limited(170), { configure: 'lim', key: 'priority', value: priority }]);
      run(sim, 30);
      return sim.node('orders-db')!.served;
    };
    expect(ordersServed(true)).toBeGreaterThan(ordersServed(false) * 1.05);
  });

  it('degrading skips the optional stage and answers with a degraded response', () => {
    const { sim } = make('2-5', [{ configure: 'app', key: 'degrade', value: true }]);
    run(sim, 10);
    expect(sim.node('recs')!.served).toBe(0);
    expect(Object.keys(sim.state.stats.bad).some((k) => k.endsWith('|degraded'))).toBe(true);
  });
});

describe('flash sale cache failure modes', () => {
  const cacheCfg = (flight: boolean, jitter: boolean, negative: boolean): Setup => [
    { configure: 'cache', key: 'singleFlight', value: flight },
    { configure: 'cache', key: 'ttlJitter', value: jitter },
    { configure: 'cache', key: 'negativeCache', value: negative },
  ];
  const dbLoad = (setup: Setup, seconds: number, wave = 0) => {
    const { sim } = make('2-6', setup);
    for (let w = 0; w < wave; w++) {
      while (sim.state.phase === 'wave') sim.step();
      sim.command({ kind: 'start-wave' });
    }
    let peak = 0;
    for (let i = 0; i < seconds * 10 && sim.state.phase === 'wave'; i++) {
      sim.step();
      peak = Math.max(peak, sim.node('db')!.arrivalRate);
    }
    return peak;
  };

  it('a hot key expiring sends everything to the database unless requests are coalesced', () => {
    expect(dbLoad([], 25)).toBeGreaterThan(dbLoad(cacheCfg(true, false, false), 25) * 3);
  });

  it('negative caching absorbs lookups for ids that do not exist', () => {
    // Wave 2: 250 QPS of probes from 14 s on.
    expect(dbLoad(cacheCfg(false, false, true), 30, 1)).toBeLessThan(dbLoad([], 30, 1) * 0.6);
  });

  it('TTL jitter softens an avalanche', () => {
    expect(dbLoad([...cacheCfg(false, true, true)], 32, 1)).toBeLessThan(dbLoad(cacheCfg(false, false, true), 32, 1));
  });
});

describe('determinism', () => {
  it('same seed and commands give the same chapter 2 result', () => {
    const go = () => {
      const { sim } = make('2-2', retrySetup(3, true), 7);
      while (sim.state.phase === 'wave') sim.step();
      return JSON.stringify([sim.state.budgetUsed, sim.state.money, sim.state.reports[0]?.good]);
    };
    expect(go()).toBe(go());
  });
});
