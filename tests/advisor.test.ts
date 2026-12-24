import { describe, expect, it } from 'vitest';
import { content, levels, references } from '../src/content';
import { advise, gapToThreeStars, Sim, type SimState } from '../src/sim';

// Read through a function: TS would otherwise keep the narrowed type across sim calls.
const phaseOf = (sim: Sim) => sim.state.phase;
const levelOf = (id: string) => levels.find((l) => l.id === id)!;

/** Set up the level, then play until it ends. Returns the state right before the last wave played. */
function lose(id: string, setup: (sim: Sim) => void): SimState {
  const sim = new Sim(levelOf(id), content, 7);
  setup(sim);
  let attempt = sim.state;
  while (phaseOf(sim) === 'prep') {
    attempt = structuredClone(sim.state);
    sim.command({ kind: 'start-wave' });
    while (phaseOf(sim) === 'wave') sim.step();
  }
  expect(sim.state.phase).toBe('lost');
  return attempt;
}
const adviceFor = (id: string, setup: (sim: Sim) => void) => advise(levelOf(id), content, references[id]!, lose(id, setup));

describe('advisor', () => {
  it('finds the best practice and it holds the wave', () => {
    const a = adviceFor('1-3', () => undefined);
    expect(a.holds).toBe(true);
    expect(a.steps).toContainEqual({ kind: 'before', component: 'cache', ref: 'db' });
    expect(a.after).toBeLessThan(a.available);
    expect(a.before).toBeGreaterThan(a.available);
  });

  it('finds switches that only help together', () => {
    const a = adviceFor('4-1', () => undefined);
    expect(a.holds).toBe(true);
    expect(a.steps.map((s) => ('key' in s ? s.key : s.kind)).sort()).toEqual(['autoRollback', 'rollout']);
  });

  it('never suggests a setting that no reference architecture uses', () => {
    // Routing everything to the surviving site would hold the wave, but only with hindsight.
    const a = adviceFor('6-X', (sim) => {
      for (const node of ['b-app1', 'b-app1', 'b-app2', 'b-app2', 'b-db']) sim.command({ kind: 'upgrade', node });
    });
    expect(a.holds).toBe(true);
    expect(JSON.stringify(a.steps)).not.toContain('dc-b-only');
  });

  it('leaves the attempt untouched, so a retry starts from the same state', () => {
    const attempt = lose('1-3', () => undefined);
    const before = JSON.stringify(attempt);
    advise(levelOf('1-3'), content, references['1-3']!, attempt);
    expect(JSON.stringify(attempt)).toBe(before);
  });
});

describe('after a win without full marks', () => {
  it('names what the 3-star architecture had before the expensive wave, even if it was only added later', () => {
    // 6-3 with the index added in wave 2: by the end both look the same, the budget went in wave 1.
    const gap = gapToThreeStars(levelOf('6-3'), content, references['6-3']!, new Sim(levelOf('6-3'), content, 1).state);
    expect(gap).toContainEqual({ kind: 'add', component: 'search-index', count: 1 });
  });

  it('names a setting the 3-star architecture leaves at its default', () => {
    // 2-2 inherits a 1000 ms timeout; the player cut it to 250 ms.
    const sim = new Sim(levelOf('2-2'), content, 1);
    for (const [key, value] of [['retries', 2], ['retryBudget', true], ['timeoutMs', 250]] as const) sim.command({ kind: 'configure', node: 'app', key, value });
    sim.state.wave = 2; // the slowdown, where giving up early hurts
    expect(gapToThreeStars(levelOf('2-2'), content, references['2-2']!, sim.state)).toEqual([{ kind: 'set', component: 'svc-retry', key: 'timeoutMs', value: 1000 }]);
  });

  it('prefers the cheaper of two equally close 3-star architectures', () => {
    // 6-1: a third replica and upgrading both replicas are each one change away; the replica costs less.
    const sim = new Sim(levelOf('6-1'), content, 1);
    const id = (r: ReturnType<Sim['command']>) => (r.ok ? (r.id ?? '') : '');
    const proxy = id(sim.command({ kind: 'build', component: 'db-proxy', x: 7, y: 3 }));
    sim.command({ kind: 'configure', node: proxy, key: 'readConsistency', value: 'read-your-writes' });
    for (const y of [1, 5]) sim.command({ kind: 'connect', from: proxy, to: id(sim.command({ kind: 'build', component: 'replica', x: 10, y })) });
    sim.state.wave = 2;
    expect(gapToThreeStars(levelOf('6-1'), content, references['6-1']!, sim.state)).toEqual([{ kind: 'add', component: 'replica', count: 1 }]);
  });

  it('never tells the player to switch off a protection just because the reference does without it', () => {
    // 2-3: one 3-star reference has no circuit breaker; 5-1: one instruments only part of the system.
    for (const [id, key] of [['2-3', 'breaker'], ['5-1', 'telemetry']] as const) {
      for (const plan of references[id]!.filter((p) => p.expect === 'pass')) {
        const sim = new Sim(levelOf(id), content, 1);
        const alias: Record<string, string> = {};
        const at = (n: string) => alias[n] ?? n;
        for (const s of plan.before[0] ?? []) {
          if ('build' in s) {
            const r = sim.command({ kind: 'build', component: s.build, x: s.at[0], y: s.at[1] });
            if (r.ok && r.id) alias[s.as] = r.id;
          } else if ('connect' in s) sim.command({ kind: 'connect', from: at(s.connect[0]), to: at(s.connect[1]) });
          else if ('configure' in s) sim.command({ kind: 'configure', node: at(s.configure), key: s.key, value: s.value });
        }
        expect(gapToThreeStars(levelOf(id), content, references[id]!, sim.state).filter((g) => g.kind === 'set' && g.key === key && g.value === false)).toEqual([]);
      }
    }
  });
});

describe('advisor fallback', () => {
  for (const level of levels) {
    it(`${level.id}: names what a passing architecture has when no small change holds`, () => {
      const attempt = lose(level.id, () => undefined);
      const a = advise(level, content, references[level.id]!, attempt, () => true); // no search
      expect(a.holds).toBe(false);
      expect(a.gap.length).toBeGreaterThan(0);
    });
  }
});

describe('batch count stays bounded', () => {
  const peak = (sim: Sim) => {
    let max = 0;
    sim.state.budget = Infinity;
    while (phaseOf(sim) === 'prep') {
      sim.command({ kind: 'start-wave' });
      while (phaseOf(sim) === 'wave') {
        sim.step();
        max = Math.max(max, sim.state.scheduled.length);
        if (max > 20_000) return max;
      }
    }
    return max;
  };

  it('poison messages with two consumers and no dead-letter queue (3-3)', () => {
    const sim = new Sim(levelOf('3-3'), content, 1);
    const c1 = sim.node('c1')!;
    const r = sim.command({ kind: 'build', component: c1.component, x: 8, y: 6 }) as { id: string };
    for (const l of [...sim.state.links]) {
      if (l.to === 'c1') sim.command({ kind: 'connect', from: l.from, to: r.id });
      if (l.from === 'c1') sim.command({ kind: 'connect', from: r.id, to: l.to });
    }
    expect(peak(sim)).toBeLessThan(2000);
  });

  it('five retries without a retry budget (2-2)', () => {
    const sim = new Sim(levelOf('2-2'), content, 1);
    sim.command({ kind: 'configure', node: 'app', key: 'retries', value: 5 });
    expect(peak(sim)).toBeLessThan(5000);
  });
});
