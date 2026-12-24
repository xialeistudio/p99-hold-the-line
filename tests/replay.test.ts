import { describe, expect, it } from 'vitest';
import { content, levels } from '../src/content';
import { replayLog, Sim, summarize, type Command, type PlayLog, type SimState } from '../src/sim';

/** Drive a sim the way the Game controller does and record a PlayLog alongside. */
function session(levelId: string, seed: number) {
  const level = levels.find((l) => l.id === levelId)!;
  let sim = new Sim(level, content, seed);
  let checkpoint: SimState = structuredClone(sim.state);
  let attempt = checkpoint;
  const log: PlayLog = {
    version: 1, id: 't', level: levelId, seed, startedAt: '', locale: 'en', entries: [], waves: [],
    end: { phase: 'prep', wave: 0, waveTick: 0 },
  };
  const pos = () => ({ phase: sim.state.phase, wave: sim.state.wave, waveTick: sim.state.waveTick });
  const api = {
    get sim() {
      return sim;
    },
    cmd(c: Command) {
      const at = pos();
      if (c.kind === 'start-wave') attempt = structuredClone(sim.state);
      const r = sim.command(c);
      log.entries.push({ ...at, action: c, ok: r.ok, ...(r.ok ? {} : { error: r.error }) });
      return r;
    },
    steps(n: number) {
      for (let i = 0; i < n && sim.state.phase === 'wave'; i++) {
        sim.step();
        if (sim.state.phase !== 'wave') {
          const r = sim.state.reports[sim.state.reports.length - 1]!;
          log.waves.push(summarize(sim, r, log.waves.filter((w) => w.wave === r.wave).length + 1));
          if (sim.state.phase === 'prep') checkpoint = structuredClone(sim.state);
        }
      }
    },
    retryWave(keep = false) {
      log.entries.push({ ...pos(), action: { kind: 'retry-wave', keep }, ok: true });
      const next = new Sim(level, content, seed);
      next.state = structuredClone(keep ? attempt : checkpoint);
      sim = next;
    },
    finish() {
      log.end = pos();
      return log;
    },
  };
  return { level, api };
}

describe('play log replay', () => {
  it('replays prep actions, in-wave live config and a wave retry exactly', () => {
    const { level, api } = session('1-4', 9);
    // Wave 1: replace the fleet by an autoscaling group, raise its minimum mid-wave.
    for (const n of ['app-a', 'app-b', 'app-c', 'app-d']) api.cmd({ kind: 'remove', node: n });
    const asg = (api.cmd({ kind: 'build', component: 'asg', x: 6, y: 3 }) as { id: string }).id;
    api.cmd({ kind: 'connect', from: 'lb', to: asg });
    api.cmd({ kind: 'start-wave' });
    api.steps(123);
    api.cmd({ kind: 'configure', node: asg, key: 'minInstances', value: 4 });
    api.steps(10_000);
    // Wave 2 is played twice: once as is, then retried with a weighted policy.
    api.cmd({ kind: 'start-wave' });
    api.steps(10_000);
    api.retryWave();
    api.cmd({ kind: 'configure', node: 'lb', key: 'policy', value: 'weighted' });
    api.cmd({ kind: 'start-wave' });
    api.steps(250); // stop mid-wave, like a player leaving the level
    const log = structuredClone(api.finish());

    const { sim, waves } = replayLog(level, content, log);
    expect(JSON.stringify(sim.state)).toBe(JSON.stringify(api.sim.state));
    expect(waves.map((w) => [w.wave, w.attempt, w.bad])).toEqual(log.waves.map((w) => [w.wave, w.attempt, w.bad]));
    expect(log.waves.filter((w) => w.wave === 1).length).toBe(1);
  });

  it('replays a retry that keeps the architecture', () => {
    const { level, api } = session('1-3', 4);
    api.cmd({ kind: 'upgrade', node: 'app-a' });
    api.cmd({ kind: 'start-wave' });
    api.steps(10_000);
    api.cmd({ kind: 'upgrade', node: 'app-b' });
    api.cmd({ kind: 'start-wave' });
    api.steps(10_000);
    expect(api.sim.state.phase).toBe('lost');
    const money = api.sim.state.money;
    api.retryWave(true);
    expect(api.sim.node('app-b')!.tier).toBeGreaterThan(0);
    expect(api.sim.node('app-b')!.prepSpent).toBeGreaterThan(0); // still refundable
    expect(money).not.toBe(api.sim.state.money);
    api.cmd({ kind: 'start-wave' });
    api.steps(50);
    const { sim } = replayLog(level, content, structuredClone(api.finish()));
    expect(JSON.stringify(sim.state)).toBe(JSON.stringify(api.sim.state));
  });
});
