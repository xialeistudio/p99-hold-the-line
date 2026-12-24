// Replay a recorded play session (playlogs/<id>.json, written by the dev server) and print what
// happened: the player's actions per wave and each wave's result.
// Usage: pnpm replay [file] [--list]   (no file = the most recent log)
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { content, levels } from '../src/content';
import { replayLog, type PlayAction, type PlayLog, type WaveSummary } from '../src/sim';

const DIR = 'playlogs';
const args = process.argv.slice(2);
const files = (() => {
  try {
    return readdirSync(DIR)
      .filter((f) => f.endsWith('.json'))
      .map((f) => join(DIR, f))
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  } catch {
    return [];
  }
})();

if (args.includes('--list')) {
  for (const f of files.slice(0, 30)) {
    const l = JSON.parse(readFileSync(f, 'utf8')) as PlayLog;
    console.log(`${f}  level=${l.level}  waves=${l.waves.length}  end=${l.end.phase}@w${l.end.wave + 1}`);
  }
  process.exit(0);
}

const file = args.find((a) => !a.startsWith('--')) ?? files[0];
if (!file) {
  console.error('No play logs found in playlogs/. Play a level with `pnpm dev` first.');
  process.exit(1);
}
const log = JSON.parse(readFileSync(file, 'utf8')) as PlayLog;
const level = levels.find((l) => l.id === log.level);
if (!level) throw new Error(`unknown level ${log.level}`);

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const fmtAction = (a: PlayAction): string => {
  switch (a.kind) {
    case 'build': return `build ${a.component} @${a.x},${a.y}`;
    case 'remove': return `remove ${a.node}`;
    case 'move': return `move ${a.node} -> ${a.x},${a.y}`;
    case 'connect': return `connect ${a.from} -> ${a.to}`;
    case 'disconnect': return `disconnect ${a.link}`;
    case 'upgrade': return `upgrade ${a.node}`;
    case 'configure': return `configure ${a.node}.${a.key} = ${String(a.value)}`;
    case 'start-wave': return 'START WAVE';
    case 'retry-wave': return a.keep ? 'RETRY WAVE (keep architecture)' : 'RETRY WAVE (restore prep checkpoint)';
  }
};
const fmtWave = (w: WaveSummary) =>
  `  wave ${w.wave + 1} (try ${w.attempt}): ${w.outcome}${w.lossReason ? ` (${w.lossReason})` : ''}` +
  ` sli=${pct(w.sli)} p99=${w.p99Ms.toFixed(0)}ms bad=${w.bad.toFixed(0)} budgetUsed=${w.budgetUsed.toFixed(0)}` +
  ` budgetLeft=${pct(w.budgetLeft)} money=${w.money.toFixed(0)} (income ${w.income.toFixed(0)} / upkeep ${w.upkeep.toFixed(0)})` +
  `\n    top bad: ${w.topBad.map((b) => `${b.cause}@${b.node}=${b.count.toFixed(0)}`).join(', ') || '-'}` +
  `\n    arch: ${w.arch.nodes.filter((n) => n.component !== 'internet').map((n) => `${n.id}:${n.component}@t${n.tier + 1}${Object.keys(n.config).length ? JSON.stringify(n.config) : ''}`).join(' ')}` +
  `\n    links: ${w.arch.links.map(([a, b]) => `${a}>${b}`).join(' ')}`;

console.log(`${file}\nlevel ${log.level}  seed ${log.seed}  started ${log.startedAt}  locale ${log.locale}  end ${log.end.phase} at wave ${log.end.wave + 1}`);
console.log(`SLO ${pct(level.slo.target)} < ${level.slo.latencyMs}ms, start money ${level.startMoney}\n`);
console.log('Actions:');
for (const e of log.entries) {
  const where = e.phase === 'wave' ? `w${e.wave + 1} t=${(e.waveTick / 10).toFixed(1)}s` : `w${e.wave + 1} ${e.phase}`;
  console.log(`  [${where}] ${fmtAction(e.action)}${e.ok ? '' : `  -> REJECTED (${e.error})`}`);
}

const { sim, waves } = replayLog(level, content, log);
console.log('\nWaves (replayed):');
for (const w of waves) console.log(fmtWave(w));
const same = JSON.stringify(waves.map((w) => [w.wave, w.outcome, w.bad.toFixed(3)])) === JSON.stringify(log.waves.map((w) => [w.wave, w.outcome, w.bad.toFixed(3)]));
console.log(`\nReplay matches the recorded waves: ${same ? 'yes' : 'NO (log incomplete or sim changed since)'}`);
console.log(`Final: phase=${sim.state.phase} wave=${sim.state.wave + 1} budgetLeft=${pct(sim.budgetLeft())} money=${sim.state.money.toFixed(0)}`);
