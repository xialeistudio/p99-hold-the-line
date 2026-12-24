// Star attainability check: plays every level by itself. Starting from the reference plans it tries
// random player actions (build, wire, upgrade, configure, live actions during a wave), keeps what
// saves error budget, and prints the best result it found. Answers "can anyone get 3 stars here?".
// Usage: pnpm playtest [levelId ...] [--sec N] [--jobs N] [--verbose]   (N seconds of search per level)
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { content, levels, references } from '../src/content';
import { runPlan, starsFor, type LevelDef, type ReferencePlan, type ScriptStep } from '../src/sim';

const args = process.argv.slice(2);
const opt = (name: string, dflt: number) => {
  const i = args.indexOf(name);
  return i >= 0 ? Number(args[i + 1]) : dflt;
};
const sec = opt('--sec', 12);
const jobs = opt('--jobs', Math.max(1, Math.floor(availableParallelism() * 0.7)));
const verbose = args.includes('--verbose');
const worker = args.includes('--worker');
const only = args.filter((a, i) => !a.startsWith('--') && !['--sec', '--jobs'].includes(args[i - 1] ?? ''));

const SEARCH_SEEDS = [1, 2];
const CHECK_SEEDS = [11, 12, 13, 14, 15];

/** Budget left (0..1) of a won run; lost runs score below 0, higher the further they got. */
function score(level: LevelDef, plan: ReferencePlan, seed: number): number {
  const { state, errors } = runPlan(level, content, plan, seed);
  if (errors.length) return -10;
  if (state.phase !== 'won') return -5 + state.wave / level.waves.length;
  return 1 - state.budgetUsed / state.budget;
}
const worst = (level: LevelDef, plan: ReferencePlan, seeds: number[]) => {
  let w = Infinity;
  for (const s of seeds) {
    w = Math.min(w, score(level, plan, s));
    if (w < 0) break;
  }
  return w;
};

function search(level: LevelDef): { plan: ReferencePlan; left: number; tried: number; from: string } {
  // Search randomness only decides which plans are tried; mulberry32 keeps reruns comparable.
  let a = 12345;
  const rnd = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
  let alias = 0;

  const mutate = (p: ReferencePlan): ReferencePlan => {
    const q = structuredClone(p);
    const n = level.waves.length;
    const nodes = new Map<string, string>();
    const links: Array<[string, string]> = [...(level.prelinks ?? [])].map(([x, y]) => [x, y]);
    const used = new Set<string>();
    for (const s of level.sources) nodes.set(s.id, s.component), used.add(`${s.x},${s.y}`);
    for (const s of level.prebuilt ?? []) nodes.set(s.id, s.component), used.add(`${s.x},${s.y}`);
    for (let w = 0; w < n; w++) {
      for (const s of q.before[w] ?? []) {
        if ('build' in s) nodes.set(s.as, s.build), used.add(`${s.at[0]},${s.at[1]}`);
        else if ('connect' in s) links.push([...s.connect]);
      }
    }
    const ids = [...nodes.keys()];
    const add = (w: number, ...steps: ScriptStep[]) => (q.before[w] = [...(q.before[w] ?? []), ...steps]);
    const wave = rnd() < 0.6 ? 0 : Math.floor(rnd() * n);
    const setting = (live: boolean): ScriptStep | undefined => {
      const all = ids.flatMap((id) => (content.components[nodes.get(id)!]!.config ?? []).filter((f) => !live || f.live).map((f) => ({ id, f })));
      if (all.length === 0) return undefined;
      const { id, f } = pick(all);
      const value = f.kind === 'toggle' ? rnd() < 0.5 : f.kind === 'select' ? pick(f.options) : f.min + Math.floor(rnd() * (Math.floor((f.max - f.min) / f.step) + 1)) * f.step;
      return { configure: id, key: f.key, value };
    };
    const r = rnd();
    if (r < 0.35) {
      const s = setting(false);
      if (s && 'configure' in s) {
        // Replace an earlier value of the same field in this wave instead of stacking them.
        q.before[wave] = (q.before[wave] ?? []).filter((x) => !('configure' in x && x.configure === s.configure && x.key === s.key));
        add(wave, s);
      }
    } else if (r < 0.5) add(wave, { upgrade: pick(ids) });
    else if (r < 0.75 && level.unlocked.length > 0) {
      const comp = pick(level.unlocked);
      const as = `s${++alias}`;
      const free: Array<[number, number]> = [];
      for (let x = 0; x < level.grid.w; x++) for (let y = 0; y < level.grid.h; y++) if (!used.has(`${x},${y}`)) free.push([x, y]);
      const steps: ScriptStep[] = [{ build: comp, at: pick(free), as }];
      const twin = ids.find((id) => nodes.get(id) === comp);
      if (twin && rnd() < 0.7) {
        for (const [x, y] of links) {
          if (y === twin) steps.push({ connect: [x, as] });
          if (x === twin) steps.push({ connect: [as, y] });
        }
      } else if (links.length > 0 && rnd() < 0.8) {
        const [x, y] = pick(links);
        steps.push({ disconnect: [x, y] }, { connect: [x, as] }, { connect: [as, y] });
      }
      add(wave, ...steps);
    } else if (r < 0.87) {
      const s = setting(true);
      if (s) {
        const w = Math.floor(rnd() * n);
        q.during = { ...q.during, [w]: [...(q.during?.[w] ?? []), { at: Math.round(rnd() * level.waves[w]!.duration), steps: [s] }] };
      }
    } else {
      // Undo something.
      const w = Math.floor(rnd() * n);
      if (rnd() < 0.5 && q.during?.[w]?.length) q.during[w]!.splice(Math.floor(rnd() * q.during[w]!.length), 1);
      else if (q.before[w]?.length) q.before[w]!.splice(Math.floor(rnd() * q.before[w]!.length), 1);
    }
    return rnd() < 0.35 ? mutate(q) : q;
  };

  const starts = references[level.id]!.filter((p) => p.expect === 'pass').map((plan) => ({ plan, left: worst(level, plan, SEARCH_SEEDS), from: plan.name }));
  let tried = 0;
  const until = Date.now() + sec * 1000;
  while (Date.now() < until) {
    // Round-robin over the starting architectures so one lucky start does not hide the others.
    const s = starts[tried++ % starts.length]!;
    const cand = mutate(s.plan);
    const first = score(level, cand, SEARCH_SEEDS[0]!);
    if (first <= s.left) continue;
    const left = Math.min(first, worst(level, cand, SEARCH_SEEDS.slice(1)));
    if (left > s.left) Object.assign(s, { plan: cand, left });
  }
  // Rank on seeds the search never saw: the number a real player can expect. The untouched references
  // compete too, because a tuned plan can be overfitted (e.g. go bankrupt with slightly less traffic).
  const refs = references[level.id]!.filter((p) => p.expect === 'pass').map((plan) => ({ plan, from: plan.name }));
  const checked = [...starts, ...refs].map((c) => ({ plan: c.plan, from: c.from, left: worst(level, c.plan, CHECK_SEEDS) }));
  if (verbose) for (const c of checked) console.log(`    ${c.left.toFixed(3)} ${c.from}`);
  return { ...checked.reduce((x, y) => (y.left > x.left ? y : x)), tried };
}

const todo = levels.filter((l) => only.length === 0 || only.includes(l.id));
if (worker) {
  const level = todo[0]!;
  const r = search(level);
  const refs = references[level.id]!.filter((p) => p.expect === 'pass').map((p) => worst(level, p, CHECK_SEEDS));
  const pct = (x: number) => (x < 0 ? 'LOST' : `${(x * 100).toFixed(0)}%`);
  const stars = r.left < 0 ? 0 : starsFor(r.left, level);
  console.log(`${stars === 3 ? '✓' : '✗'} ${level.id.padEnd(4)} best=${pct(r.left).padStart(4)} stars=${stars}  references=${refs.map(pct).join(' ')}  (${r.tried} tries, from "${r.from}")`);
  if (verbose) console.log(`    ${JSON.stringify({ before: r.plan.before, during: r.plan.during })}`);
  if (stars < 3) process.exitCode = 1;
} else {
  const t0 = Date.now();
  const queue = [...todo];
  const failed: string[] = [];
  const run = async () => {
    for (let l = queue.shift(); l; l = queue.shift()) {
      const id = l.id;
      const code = await new Promise<number | null>((resolve) => {
        const flags = [id, '--worker', '--sec', String(sec), ...(verbose ? ['--verbose'] : [])];
        spawn(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), ...flags], { stdio: 'inherit' }).on('close', resolve);
      });
      if (code !== 0) failed.push(id);
    }
  };
  await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, run));
  console.log(`\n${todo.length} levels in ${((Date.now() - t0) / 1000).toFixed(0)}s. ${failed.length ? `Not reaching 3 stars: ${failed.sort().join(', ')}` : 'All can reach 3 stars.'}`);
  if (failed.length) process.exitCode = 1;
}
