import { Sim, TICK_SEC } from './sim';
import type { CommandResult, ContentDB, LevelDef, Scalar, SimState } from './types';

/** One scripted player action. Nodes are referred to by alias (`as`) or by level source id. */
export type ScriptStep =
  | { build: string; at: [number, number]; as: string }
  | { connect: [string, string] }
  | { disconnect: [string, string] }
  | { upgrade: string }
  | { configure: string; key: string; value: Scalar }
  | { remove: string };

/** A reference architecture for balance checks: steps to apply before each wave (by wave index). */
export interface ReferencePlan {
  name: string;
  expect: 'pass' | 'fail';
  /** Steps keyed by the wave index they are applied before. */
  before: Record<number, ScriptStep[]>;
  /**
   * Optional in-wave actions keyed by wave index: each runs once when the wave clock reaches
   * `at` seconds (only `configure` steps on `live` fields are allowed by the sim during a wave).
   */
  during?: Record<number, Array<{ at: number; steps: ScriptStep[] }>>;
}

export interface ScriptResult {
  state: SimState;
  errors: string[];
}

/** Play a level headlessly with a scripted plan. Deterministic for a given seed. */
export function runPlan(level: LevelDef, content: ContentDB, plan: ReferencePlan, seed: number): ScriptResult {
  const sim = new Sim(level, content, seed);
  const alias: Record<string, string> = {};
  const errors: string[] = [];
  const id = (name: string) => alias[name] ?? name;
  const check = (step: ScriptStep, r: CommandResult) => {
    if (!r.ok) errors.push(`wave ${sim.state.wave}: ${JSON.stringify(step)} -> ${r.error}`);
    return r;
  };
  // Read phase through a function: TS would otherwise keep the narrowed type across sim calls.
  const phase = () => sim.state.phase;
  const apply = (step: ScriptStep) => {
    if ('build' in step) {
      const r = check(step, sim.command({ kind: 'build', component: step.build, x: step.at[0], y: step.at[1] }));
      if (r.ok && r.id) alias[step.as] = r.id;
    } else if ('connect' in step) {
      check(step, sim.command({ kind: 'connect', from: id(step.connect[0]), to: id(step.connect[1]) }));
    } else if ('disconnect' in step) {
      const link = sim.state.links.find((l) => l.from === id(step.disconnect[0]) && l.to === id(step.disconnect[1]));
      check(step, sim.command({ kind: 'disconnect', link: link?.id ?? '' }));
    } else if ('configure' in step) {
      check(step, sim.command({ kind: 'configure', node: id(step.configure), key: step.key, value: step.value }));
    } else if ('upgrade' in step) {
      check(step, sim.command({ kind: 'upgrade', node: id(step.upgrade) }));
    } else {
      check(step, sim.command({ kind: 'remove', node: id(step.remove) }));
    }
  };
  while (phase() === 'prep') {
    const wave = sim.state.wave;
    for (const step of plan.before[wave] ?? []) apply(step);
    const timed = [...(plan.during?.[wave] ?? [])].sort((a, b) => a.at - b.at);
    sim.command({ kind: 'start-wave' });
    while (phase() === 'wave') {
      while (timed.length && timed[0]!.at <= sim.state.waveTick * TICK_SEC + 1e-9) for (const step of timed.shift()!.steps) apply(step);
      sim.step();
    }
  }
  return { state: sim.state, errors };
}
