// Shared by tests/balance-chN.test.ts (one file per chapter, so Vitest runs them in parallel).
import { describe, expect, it } from 'vitest';
import { CHAPTERS } from '../src/content/chapters';
import { content, references } from '../src/content';
import { localeTable } from '../src/i18n';
import { runPlan, starThresholds, type LevelDef, type ReferencePlan, type SimState } from '../src/sim';

const text = localeTable('en');
const SEEDS = [1, 2, 3, 4, 5];
/** 3 stars must hold with this much budget to spare, so the rating never depends on traffic noise. */
const STAR_MARGIN = 0.02;

export function checkChapter(n: number): void {
  it(`chapter ${n} is registered`, () => expect(CHAPTERS[n - 1]?.id).toBe(n));
  for (const level of CHAPTERS[n - 1]!.levels) {
    describe(`balance ${level.id}`, () => {
      const plans = references[level.id] ?? [];
      const worstLeft = new Map<string, number>();
      it('has do-nothing, intuitive-fail and at least two viable references', () => {
        expect(plans.some((p) => p.name === 'do-nothing')).toBe(true);
        expect(plans.filter((p) => p.expect === 'fail').length).toBeGreaterThanOrEqual(2);
        expect(plans.filter((p) => p.expect === 'pass').length).toBeGreaterThanOrEqual(2);
      });
      for (const plan of plans) {
        it(`${plan.name} -> ${plan.expect}`, () => worstLeft.set(plan.name, check(level, plan)));
      }
      it('viable architectures earn different ratings', () => {
        const [two, three] = starThresholds(level);
        const ratings = [...worstLeft.values()].filter((x) => x >= 0).map((x) => (x >= three ? 3 : x >= two ? 2 : 1));
        expect(new Set(ratings).size).toBeGreaterThan(1);
      });
      it('3 stars are reachable for every seed', () => {
        const best = Math.max(...worstLeft.values());
        expect(best).toBeGreaterThanOrEqual(starThresholds(level)[1] + STAR_MARGIN);
      });
    });
  }
}

/** Price of every remaining upgrade plus one fully upgraded copy of each component on sale. */
function everything(level: LevelDef, state: SimState): number {
  const from = (id: string, tier: number) => content.components[id]!.tiers.slice(tier).reduce((a, x) => a + x.cost, 0);
  const upgrades = state.nodes.filter((n) => !content.components[n.component]!.source).reduce((a, n) => a + from(n.component, n.tier + 1), 0);
  return upgrades + level.unlocked.reduce((a, id) => a + from(id, 0), 0);
}

/** Play the plan with every seed. Returns the least budget left (0..1), or -1 for plans that lose. */
function check(level: LevelDef, plan: ReferencePlan): number {
  let worst = Infinity;
  for (const seed of SEEDS) {
    const { state, errors } = runPlan(level, content, plan, seed);
    expect(errors, `seed ${seed}`).toEqual([]);
    expect(state.phase, `seed ${seed}`).toBe(plan.expect === 'pass' ? 'won' : 'lost');
    for (const e of state.reports.flatMap((r) => r.timeline)) {
      expect(text, `timeline of ${plan.name}`).toHaveProperty([`timeline.${e.kind}`]);
      if (e.cause) expect(text, `timeline of ${plan.name}`).toHaveProperty([`cause.${e.cause}`]);
    }
    if (plan.expect === 'pass' && level.unlocked.length > 0) {
      const last = state.reports.at(-1)!;
      const cash = state.money - last.income + last.upkeep;
      expect(cash, `seed ${seed}: cash before the last wave must not buy everything`).toBeLessThan(everything(level, state));
    }
    worst = Math.min(worst, state.phase === 'won' ? 1 - state.budgetUsed / state.budget : -1);
  }
  return worst;
}
