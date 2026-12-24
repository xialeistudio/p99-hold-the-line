---
name: knowledge-card
description: Write or review a P99 knowledge card (知识卡) explaining a real system-architecture concept or public incident, with verified facts and sources. Use when adding a concept to a level, filling the 图鉴/codex, or writing a real-incident level.
---

# Write a knowledge card

Knowledge cards are what players take away into real work and interviews. Accuracy matters more than wit.

## Card fields

Every card has zh-CN and en versions of:

1. **Title** — the real industry term (e.g. 重试风暴 / Retry storm). Include common aliases.
2. **What it is** — 1–2 sentences.
3. **Why it happens** — the mechanism, with a concrete number where possible (e.g. 3 retries per layer × 5 layers = 3⁵ amplification).
4. **How to fix** — the real practices, named (e.g. exponential backoff + jitter, retry budget). Mention their costs or trade-offs.
5. **In the game** — which level/mechanic shows it, one line.
6. **Real-world case** (optional) — only a public, verifiable case, with a link to the primary source.
7. **Interview angle** — one common interview question it answers.

Keep each field short. A card should fit on one screen.

## Accuracy rules

- Verify every claim about a real system, product or incident against a primary source (official postmortem, official docs, the original paper). Search the web when needed; record the URL in the card's `sources`.
- Never invent incident details, dates, durations or numbers. If a primary source can't be found, drop the real-world case rather than guess, and tell the user.
- Prefer vendor-neutral wording. Name a specific product only when the concept is tied to it.
- Do not overstate: if a practice "reduces" a risk, don't say it "eliminates" it.

## Where cards live

Cards are typed content in `src/content/cards/`, keyed by a stable id (kebab-case, English, e.g. `retry-storm`). Follow the existing card files' types. Levels reference cards by id. Reuse an existing card instead of creating a near-duplicate; check the folder first.

## Review checklist

When reviewing a card: facts verified with sources, zh and en say the same thing, the fix names real practices, no hard-coded text outside i18n, and the "in the game" line matches how the level actually behaves.
