// Headless balance runner: plays every reference architecture of a level over several seeds.
// Usage: pnpm sim [levelId] [--seeds N] [--verbose]
import { content, levels, references } from '../src/content';
import { runPlan, starsFor } from '../src/sim';

const args = process.argv.slice(2);
const seedsIdx = args.indexOf('--seeds');
const seeds = seedsIdx >= 0 ? Number(args[seedsIdx + 1]) : 5;
const verbose = args.includes('--verbose');
const only = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--seeds');

let problems = 0;
for (const level of levels) {
  if (only && level.id !== only) continue;
  console.log(`\n=== Level ${level.id}  (SLO ${level.slo.target * 100}% < ${level.slo.latencyMs}ms)`);
  for (const plan of references[level.id] ?? []) {
    const rows: string[] = [];
    let passes = 0;
    for (let seed = 1; seed <= seeds; seed++) {
      const { state, errors } = runPlan(level, content, plan, seed);
      const won = state.phase === 'won';
      if (won) passes++;
      const left = state.budget > 0 ? 1 - state.budgetUsed / state.budget : 1;
      const last = state.reports[state.reports.length - 1];
      const top = last?.badBy[0];
      rows.push(
        `  seed ${seed}: ${won ? 'PASS' : 'FAIL'} waves=${state.reports.length}/${level.waves.length}` +
          ` budgetLeft=${(left * 100).toFixed(0)}% stars=${won ? starsFor(left, level) : 0} money=${state.money.toFixed(0)}` +
          (last ? ` lastP99=${last.p99Ms.toFixed(0)}ms` : '') +
          (state.phase === 'lost' ? ` loss=${last?.lossReason}` : '') +
          (top ? ` top=${top.cause}@${top.node}(${top.count.toFixed(0)})` : '') +
          (errors.length ? ` ERRORS=${errors.join('; ')}` : ''),
      );
      if (verbose && seed === 1) {
        for (const r of state.reports) {
          rows.push(
            `      w${r.wave + 1}: sli=${(r.sli * 100).toFixed(2)}% p50=${r.p50Ms.toFixed(0)} p99=${r.p99Ms.toFixed(0)}ms bad=${r.bad.toFixed(0)} income=${r.income.toFixed(0)} upkeep=${r.upkeep.toFixed(0)}`,
          );
        }
      }
      if (errors.length) problems++;
    }
    const ok = plan.expect === 'pass' ? passes === seeds : passes === 0;
    if (!ok) problems++;
    console.log(`${ok ? '✓' : '✗'} ${plan.name}  expect=${plan.expect}  passed ${passes}/${seeds}`);
    for (const r of rows) console.log(r);
  }
}
if (problems) {
  console.log(`\n${problems} problem(s)`);
  process.exit(1);
}
