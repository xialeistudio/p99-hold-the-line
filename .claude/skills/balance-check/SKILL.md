---
name: balance-check
description: Check a P99 level's balance by running the deterministic sim headlessly against reference architectures (intuitive-fails, viable-passes, do-nothing-fails). Use after creating or changing a level, component stats, traffic types or economy numbers, or when the user asks whether a level is too hard/easy (平衡/难度).
---

# Balance check

The sim core in `src/sim` is deterministic and has no browser dependencies, so levels can be played headlessly with scripted architectures.

## Prerequisite

This relies on a headless sim runner in `tools/` and a package.json script for it (planned in M0). If it doesn't exist yet, tell the user and offer to build it: it should load a level from `src/content/levels`, apply a scripted architecture (a list of build/connect/configure commands, applied before wave 1 and optionally between waves), run all waves with a given seed, and print per-wave SLA, money, stars and the postmortem's root causes. Check `package.json` for the actual script name.

## Reference architectures

Each level should have reference solutions stored next to the level (or in its tests):
- **do-nothing** — must fail.
- **intuitive** — the naive design from the level's failure story; must fail, and the postmortem must name the intended root cause.
- **viable-*** — at least two different passing designs; each must pass, ideally with different star ratings or cost.

If a level has no reference architectures yet, derive them from the level design (see the `design-level` skill) and add them.

## Procedure

1. Run every reference architecture over several seeds (at least 5) so results don't hinge on one RNG roll.
2. Report a table: architecture × seed → pass/fail, min SLA, final money, stars, top root cause.
3. Flag problems:
   - do-nothing or intuitive passes → level too easy or the lesson doesn't bite.
   - a viable design fails on some seeds → too much variance or too tight.
   - all viable designs get the same result → no real trade-off.
   - the intuitive failure's root cause is not the intended concept → the lesson is muddled.
4. Propose specific number changes (in `src/content`, not engine code), re-run, and show before/after.
5. Add or update the regression test so these expectations run in `pnpm test`.

Economy changes (component costs, upkeep, request prices) can affect every level: when touching them, run the check across all implemented levels, not just one.
