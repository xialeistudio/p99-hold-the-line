# P99: Hold the Line

A wave-based system-architecture tower defense game. Players build architectures under a budget to survive traffic surges, attacks and failures, and learn real-world system architecture along the way.

**Read `PLAN.md` first.** It is the source of truth for positioning, design principles, game systems, the chapter/level outline, tech architecture and milestones. If a decision changes, update `PLAN.md` in the same change.

## Current status

**Chapters 1–10 implemented** (54 levels), all in the free, MIT-licensed web version, live at https://p99.ddhigh.com. The finale is not started. Chapters 7–10 were checked by reference plans, exploit searches and a scripted browser pass, but not yet by human playtests. Next: playtest 7–10, then the M1 gaps (audio, analytics).

## Language

- Talk to the user in **Chinese**. Docs in `PLAN.md` / `docs/` are Chinese.
- Code, identifiers, code comments and commit messages are in **English**.
- All player-facing text goes through i18n (`src/i18n`, zh-CN and en). Never hard-code player-facing strings.

## Tech stack

TypeScript (strict) · Vite · PixiJS v8 · Preact (UI overlay) · Vitest · Cloudflare Pages (`p99.ddhigh.com`).

Package manager: **pnpm** (pinned in `package.json` → `packageManager`; if `pnpm` is not on PATH use `npx pnpm@12.30.1`). Keep this list in sync with `package.json`:

- `pnpm dev` — Vite dev server
- `pnpm build` — typecheck + production build to `dist/`
- `pnpm typecheck` — `tsc --noEmit`
- `pnpm test` — Vitest: sim unit tests, balance regression (every reference architecture), sim purity checks
- `pnpm sim [levelId] [--seeds N] [--verbose]` — headless balance runner (`tools/sim.ts`)
- `pnpm playtest [levelId...] [--sec N] [--jobs N]` — random search for the best star rating reachable per level (`tools/playtest.ts`)
- `pnpm replay [file] [--list]` — replay a recorded play session (`tools/replay.ts`). In dev the game writes every session to `playlogs/<id>.json` (gitignored) after each wave; read the latest one when the user reports a playtest problem instead of asking them to describe it.

## Code map

Engine and chapter conventions are documented in **`docs/engine.md`** (read it before adding mechanics or content); per-chapter specs are in `docs/chapters/`.

- `src/sim` — pure deterministic sim core (`Sim`, types, `runPlan`); `src/sim/advisor.ts` finds changes that would have held a lost wave; `src/sim/mechanic.ts` is the plugin interface, `src/sim/mechanics/` holds mechanics (routing, cache, autoscale, outage, ...) registered in `mechanics/index.ts`
- `src/content/base` — base components and traffic types; `src/content/chapters/chN` — one self-contained folder per chapter (levels, reference architectures, cards, chapter components/traffic, chapter i18n), registered in `chapters/index.ts`
- `src/render` — PixiJS renderer (reads sim state, emits input events); component icons in `icons.ts`
- `src/app` — `Game` controller: fixed-timestep loop, interaction state, bridges sim ↔ renderer ↔ UI; `keys.ts` keyboard shortcuts, `advice.ts` + `advisor.worker.ts` loss advice
- `src/ui` — Preact overlay (golden-signals HUD, inspector generated from component `config` fields, postmortem, cards)
- `src/i18n` — core UI text (`zh-CN.ts` base, `en.ts` type-checked against it); chapter text lives in each chapter's `i18n.ts`
- `tests/` — sim unit tests, balance regression over all reference architectures, content integrity, sim purity

## Architecture rules (do not break)

1. **`src/sim` is pure logic.** It must not import from `src/render`, `src/ui`, or use DOM / Pixi / browser APIs. Rendering and UI only read sim state and send player commands.
2. **Deterministic sim.** Fixed timestep; seeded RNG only. No `Math.random()` or `Date.now()` inside `src/sim`. Same seed + same commands = same result.
3. **Aggregate requests.** A sim packet represents N requests; rendering samples them. Never simulate real request counts one by one.
4. **Content is data.** New levels, components, traffic types and knowledge cards live in `src/content` as typed TS. Adding content should not require engine changes; if it does, generalize the engine.
5. **Order-of-magnitude realism.** Latency/cost ratios between operations must match the real world (PLAN.md §4.9).

## Design rules (every level)

Follow PLAN.md §2. In short: the intuitive approach fails first, then the real best practice saves it; one new concept per level; at least 2–3 viable architectures; every wave produces a postmortem; real terminology with a knowledge card; failures must be visually explainable.

Differentiation (PLAN.md §1.3): latency (queueing, tail latency, P99 vs SLO) is the core mechanic and the error budget is the health bar. Never add a "reputation" meter, fixed-percentage refunds, or copy the level order/content of Server Survival; check §1.3 when designing levels or mechanics.

Scope: runtime system architecture only. No software-design topics (DDD, design patterns, service-boundary design) and no engineering-process topics beyond what chapter 4 (change management) covers.

## Factual accuracy

This game teaches real engineering. Knowledge cards and real-incident levels must be factually correct:
- Verify claims about real systems and public incidents against primary sources (official postmortems, docs) before writing them. Link the source in the card.
- Never invent incident details, numbers or quotes. If unsure, say so to the user instead of guessing.

## Originality

Mechanics are in the "build infrastructure, survive traffic" genre, but names, visuals, numbers and levels are original. Do not copy any specific existing game.

## Project skills

In `.claude/skills/`:
- `design-level` — design or revise a level (concept → failure → fix → waves → content file)
- `knowledge-card` — write a knowledge card with verified facts
- `balance-check` — run headless sims to check a level is winnable and not trivial
- `deploy` — build and deploy the web version to Cloudflare Pages

## Deployment

Web version on Cloudflare Pages, custom domain `p99.ddhigh.com` (the `ddhigh.com` zone is already on Cloudflare). Deploying is outward-facing: confirm with the user before each production deploy.
