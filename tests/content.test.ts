import { describe, expect, it } from 'vitest';
import { cards, CHAPTERS, content, levels, references } from '../src/content';
import { en } from '../src/i18n/en';
import { localeTable } from '../src/i18n';
import { zhCN } from '../src/i18n/zh-CN';
import { CORE_BAD_CAUSES, MECHANICS } from '../src/sim';

// Content integrity rules every chapter must satisfy (see docs/engine.md).

const CORE_TIMELINE = ['bad', 'saturated', 'node-down', 'node-up'];

function requiredKeys(): string[] {
  const keys: string[] = [];
  for (const c of Object.values(content.components)) {
    keys.push(c.nameKey, c.descKey);
    for (const f of c.config ?? []) {
      keys.push(`config.${f.key}.name`, `config.${f.key}.desc`);
      if (f.kind === 'select') for (const o of f.options) keys.push(`config.${f.key}.${o}`, `config.${f.key}.${o}.desc`);
    }
  }
  for (const tr of Object.values(content.traffic)) keys.push(tr.nameKey);
  for (const ch of CHAPTERS) keys.push(ch.titleKey);
  for (const l of levels) {
    keys.push(l.codeKey, l.subtitleKey, l.briefKey);
    if (l.hintKey) keys.push(l.hintKey);
    if (l.latencyLabelKey) keys.push(...['', '.desc', '.slo', '.sloValue'].map((x) => l.latencyLabelKey + x));
    for (const r of l.requirements ?? []) keys.push(r.key);
    for (const w of l.waves) {
      if (w.introKey) keys.push(w.introKey);
      for (const e of w.events ?? []) keys.push(`forecast.${e.kind}`);
    }
    for (const c of l.cards ?? []) for (const f of ['title', 'what', 'why', 'fix', 'game', 'interview']) keys.push(`card.${c}.${f}`);
  }
  const causes = [...CORE_BAD_CAUSES, ...MECHANICS.flatMap((m) => m.causes ?? [])];
  for (const c of causes) keys.push(`cause.${c}`, `action.${c}`);
  for (const k of [...CORE_TIMELINE, ...MECHANICS.flatMap((m) => m.timelineKinds ?? [])]) keys.push(`timeline.${k}`);
  for (const k of MECHANICS.flatMap((m) => m.eventKinds ?? [])) keys.push(`forecast.${k}`);
  return keys;
}

describe('content integrity', () => {
  it('every referenced i18n key exists in both locales', () => {
    const zh = localeTable('zh-CN');
    const enT = localeTable('en');
    const missing = requiredKeys().filter((k) => !(k in zh) || !(k in enT));
    expect([...new Set(missing)]).toEqual([]);
  });

  it('chapter text has identical key sets in zh and en, and no key collides with core or another chapter', () => {
    const seen = new Map<string, string>();
    for (const k of Object.keys(zhCN)) seen.set(k, 'core');
    for (const ch of CHAPTERS) {
      expect(Object.keys(ch.i18n.en).sort(), `chapter ${ch.id} en keys`).toEqual(Object.keys(ch.i18n.zh).sort());
      for (const k of Object.keys(ch.i18n.zh)) {
        expect(seen.get(k), `key ${k} in chapter ${ch.id}`).toBeUndefined();
        seen.set(k, `chapter ${ch.id}`);
      }
    }
    expect(Object.keys(en).sort()).toEqual(Object.keys(zhCN).sort());
  });

  it('level ids are unique and every level has references and at least one knowledge card', () => {
    const ids = levels.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const l of levels) {
      expect(references[l.id], `references for ${l.id}`).toBeDefined();
      expect((l.cards ?? []).length, `cards for ${l.id}`).toBeGreaterThan(0);
      for (const c of l.cards ?? []) {
        expect(cards[c], `card ${c} of ${l.id}`).toBeDefined();
        expect(cards[c]!.sources.length, `sources of card ${c}`).toBeGreaterThan(0);
      }
    }
  });

  it('levels only use known components, traffic types and event kinds', () => {
    const handled = new Set(MECHANICS.flatMap((m) => m.eventKinds ?? []));
    for (const l of levels) {
      for (const id of [...l.unlocked, ...(l.prebuilt ?? []).map((p) => p.component), ...l.sources.map((s) => s.component)]) {
        expect(content.components[id], `component ${id} in ${l.id}`).toBeDefined();
      }
      for (const w of l.waves) {
        for (const tr of w.traffic) expect(content.traffic[tr.type], `traffic ${tr.type} in ${l.id}`).toBeDefined();
        for (const e of w.events ?? []) expect(handled.has(e.kind), `event ${e.kind} in ${l.id}`).toBe(true);
      }
    }
  });

  it('mechanic ids are unique', () => {
    const ids = MECHANICS.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
