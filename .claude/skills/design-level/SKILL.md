---
name: design-level
description: Design a new P99 level or revise an existing one, from the architecture concept it teaches to waves, requirement card and the content file. Use when the user asks to design, add, plan or rework a level/关卡/章节, or to turn a PLAN.md level row into playable content.
---

# Design a level

A level exists to teach one real system-architecture concept through failure. Work through these steps in order and show the user the design (steps 1–5) before writing content files.

## 1. Locate the level

Find the level's row in `PLAN.md` §5 (chapter, scene, core concept). If the level is not in PLAN.md, agree on where it fits with the user and add it there first.

List what the player already knows (concepts and components unlocked by earlier levels). A level may only rely on those plus **one** new concept.

## 2. Define the lesson as a failure story

Write three lines:
- **Intuitive approach**: what a reasonable player builds with what they know so far.
- **How it fails**: the concrete, visible failure (which node, which metric, what the player sees).
- **Real fix**: the industry practice that saves it, by its real name.

If the intuitive approach does not clearly fail, the level does not teach anything. Redesign the pressure until it does.

## 3. Requirement card

Write the business constraints: ✅ hard requirements (heavy penalty), ⏱ latency/SLA targets, 🟡 relaxable requirements (over-guaranteeing them should cost money or latency). The card must make the trade-off in step 2 matter.

## 4. Waves

Usually 3–5 waves:
- Early waves: introduce the new traffic/threat in small amounts so the player can see it.
- Middle waves: ramp volume (`base × growth^n`, growth ≈ 1.1–1.15).
- Last wave: Boss event that tests the concept, ×3 or more volume, or a failure event.

Specify per wave: duration, traffic mix and curves, events, and the starting budget/unlocks for the level.

## 5. Viable solutions

Sketch at least 2–3 architectures that can pass, with their trade-offs (cost vs. safety). Sketch the intuitive one that should fail. These become the balance-check targets.

## 6. Postmortem and knowledge card

- Write the expected postmortem for the failing architecture (timeline, root cause, impact, action items). The sim's postmortem generator must be able to produce this from sim events; if it can't, note what sim events are missing.
- Create or reuse a knowledge card for the new concept with the `knowledge-card` skill.

## 7. Write content

Put the level in `src/content/levels/` following the existing level files' types. All player-facing text uses i18n keys with both zh-CN and en entries. Do not change engine code just for one level; if the engine lacks a needed mechanic, tell the user and design it as a general mechanic.

## 8. Verify

Run the `balance-check` skill: the intuitive architecture must fail, each viable architecture must pass, and the level must not be passable by doing nothing. Then update `PLAN.md` if the level changed from the outline.
