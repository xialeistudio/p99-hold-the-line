import { describe, expect, it } from 'vitest';
import { content } from '../src/content';
import { level41 } from '../src/content/chapters/ch4/levels/l4-1';
import { level42 } from '../src/content/chapters/ch4/levels/l4-2';
import { level43 } from '../src/content/chapters/ch4/levels/l4-3';
import { level44 } from '../src/content/chapters/ch4/levels/l4-4';
import { Sim, TICK_SEC, type LevelDef, type Scalar } from '../src/sim';

/** One wave of a level with a lax SLO (so the error budget never ends the wave early), after `setup` in prep. */
function start(level: LevelDef, waveIdx: number, setup: (sim: Sim) => void): Sim {
  const sim = new Sim({ ...level, slo: { ...level.slo, target: 0.2 }, waves: [level.waves[waveIdx]!] }, content, 1);
  setup(sim);
  sim.command({ kind: 'start-wave' });
  return sim;
}
const runTo = (sim: Sim, sec: number) => {
  while (sim.state.phase === 'wave' && sim.state.waveTick * TICK_SEC < sec - 1e-9) sim.step();
};
const cfg = (sim: Sim, node: string, key: string, value: Scalar) => {
  expect(sim.command({ kind: 'configure', node, key, value })).toEqual({ ok: true });
};
const bad = (sim: Sim, node: string, cause: string) => sim.state.stats.bad[`${node}|${cause}`] ?? 0;

describe('4-1 canary: a bad release only hurts the canary share', () => {
  const faulty = 1; // wave 2 ships a defective release at 5 s
  it('exposes ~5% of the traffic compared with an all-at-once release', () => {
    const all = start(level41, faulty, () => {});
    runTo(all, 7);
    const canary = start(level41, faulty, (s) => cfg(s, 'svc', 'rollout', 'canary'));
    runTo(canary, 7);
    const ratio = bad(canary, 'svc', 'bad-release') / bad(all, 'svc', 'bad-release');
    expect(bad(all, 'svc', 'bad-release')).toBeGreaterThan(100);
    expect(ratio).toBeGreaterThan(0.03);
    expect(ratio).toBeLessThan(0.08);
  });

  it('a good release produces no bad requests and a canary ramps to 100%', () => {
    const sim = start(level41, 0, (s) => cfg(s, 'svc', 'rollout', 'canary'));
    runTo(sim, 40);
    expect(bad(sim, 'svc', 'bad-release')).toBe(0);
    expect((sim.node('svc')!.ext.release as { share: number }).share).toBe(1);
  });

  it('auto-rollback halts the canary after the defect shows up', () => {
    const sim = start(level41, faulty, (s) => {
      cfg(s, 'svc', 'rollout', 'canary');
      cfg(s, 'svc', 'autoRollback', true);
    });
    runTo(sim, 20);
    const st = sim.node('svc')!.ext.release as { share: number; done: string };
    expect(st.done).toBe('rolled-back');
    expect(st.share).toBe(0);
  });
});

describe('4-2 rollback restores service', () => {
  const buildBug = 2;
  const failuresBetween = (sim: Sim, a: number, b: number) => {
    runTo(sim, a);
    const before = bad(sim, 'svc', 'bad-release');
    runTo(sim, b);
    return bad(sim, 'svc', 'bad-release') - before;
  };

  it('a manual blue/green rollback stops the errors within a couple of seconds', () => {
    const sim = start(level42, buildBug, (s) => cfg(s, 'svc', 'rollout', 'blue-green'));
    runTo(sim, 12); // deploy at 8 s
    expect(bad(sim, 'svc', 'bad-release')).toBeGreaterThan(0);
    cfg(sim, 'svc', 'rollback', true);
    runTo(sim, 14);
    expect(failuresBetween(sim, 14, 24)).toBe(0);
  });

  it('an in-place rollback keeps failing for ~25 s; a feature flag does not help against a bad build', () => {
    const sim = start(level42, buildBug, (s) => cfg(s, 'svc', 'featureFlag', true));
    runTo(sim, 12);
    cfg(sim, 'svc', 'rollback', true);
    expect(failuresBetween(sim, 14, 24)).toBeGreaterThan(100);
  });

  it('flipping the flag off kills a feature defect almost instantly', () => {
    const sim = start(level42, 0, (s) => cfg(s, 'svc', 'featureFlag', true));
    runTo(sim, 8);
    cfg(sim, 'svc', 'featureFlag', false);
    runTo(sim, 9);
    expect(failuresBetween(sim, 9, 20)).toBe(0);
  });
});

describe('4-3 expand / contract avoids the write lock', () => {
  const migrate = (mode: string, pct: number) => (s: Sim) => {
    cfg(s, 'orders', 'migration', mode);
    cfg(s, 'orders', 'backfillPct', pct);
  };

  it('a direct ALTER blocks writes, the online methods do not (apart from the swap)', () => {
    const alter = start(level43, 1, () => {});
    runTo(alter, 35);
    expect(bad(alter, 'orders', 'schema-lock')).toBeGreaterThan(500);
    const ec = start(level43, 1, migrate('expand-contract', 20));
    runTo(ec, 35);
    expect(bad(ec, 'orders', 'schema-lock')).toBe(0);
    const shadow = start(level43, 1, migrate('shadow-table', 20));
    runTo(shadow, 49);
    const swap = bad(shadow, 'orders', 'schema-lock');
    expect(swap).toBeGreaterThan(0);
    expect(swap).toBeLessThan(150);
  });

  it('the backfill throttle trades live capacity against finishing in time', () => {
    const fast = start(level43, 1, migrate('expand-contract', 60));
    const slow = start(level43, 1, migrate('expand-contract', 10));
    runTo(fast, 45);
    runTo(slow, 45);
    const prog = (s: Sim) => (s.node('orders')!.ext.schema as { progress: number }).progress;
    expect(prog(fast)).toBe(1);
    expect(prog(slow)).toBeLessThan(1);
    expect(bad(slow, 'orders', 'schema-mismatch')).toBeGreaterThan(0);
    expect(bad(fast, 'orders', 'slow') + bad(fast, 'orders', 'timeout')).toBeGreaterThan(0);
  });
});

describe('4-4 a staged config push limits the blast radius', () => {
  const addCells = (n: number) => (s: Sim) => {
    for (let i = 0; i < n; i++) {
      const r = s.command({ kind: 'build', component: 'cell', x: 7, y: [1, 5, 0][i]! });
      if (!r.ok) throw new Error(r.error);
      s.command({ kind: 'connect', from: 'lb', to: r.id! });
    }
  };
  const badCells = (s: Sim) =>
    s.state.nodes.filter((n) => (n.ext.configpush as { bad: boolean } | undefined)?.bad === true).length;

  it('a global push reaches every cell at once, a staged push only the first', () => {
    const global = start(level44, 1, addCells(3));
    runTo(global, 11);
    expect(badCells(global)).toBe(4);
    const staged = start(level44, 1, (s) => {
      addCells(3)(s);
      cfg(s, 'cfg', 'pushPolicy', 'staged');
    });
    runTo(staged, 11);
    expect(badCells(staged)).toBe(1);
    expect(bad(staged, 'cell-a', 'bad-config')).toBeGreaterThan(0);
    runTo(staged, 19);
    expect(badCells(staged)).toBe(2);
  });

  it('staged + auto-rollback halts at the first cell and reverts it', () => {
    const sim = start(level44, 1, (s) => {
      addCells(3)(s);
      cfg(s, 'cfg', 'pushPolicy', 'staged');
      cfg(s, 'cfg', 'autoRollback', true);
    });
    runTo(sim, 30);
    expect(badCells(sim)).toBe(0);
    const lastCells = sim.state.nodes.filter((n) => n.component === 'cell' && n.ext.configpush === undefined);
    expect(lastCells.length).toBe(3);
    const total = sim.state.nodes.filter((n) => n.component === 'cell').reduce((a, n) => a + (bad(sim, n.id, 'bad-config')), 0);
    const g = start(level44, 1, (s) => {
      addCells(3)(s);
      cfg(s, 'cfg', 'autoRollback', true);
    });
    runTo(g, 30);
    const globalTotal = g.state.nodes.filter((n) => n.component === 'cell').reduce((a, n) => a + bad(g, n.id, 'bad-config'), 0);
    expect(total).toBeLessThan(globalTotal / 3);
  });
});
