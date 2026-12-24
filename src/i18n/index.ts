import { en } from './en';
import { CHAPTERS } from '../content/chapters';
import { zhCN, type MessageKey } from './zh-CN';

export type Locale = 'zh-CN' | 'en';
export type { MessageKey };

// Core UI text plus every chapter's text. Chapter keys are checked for collisions in tests.
const tables: Record<Locale, Record<string, string>> = {
  'zh-CN': Object.assign({}, zhCN, ...CHAPTERS.map((c) => c.i18n.zh)),
  en: Object.assign({}, en, ...CHAPTERS.map((c) => c.i18n.en)),
};

/** Every key of a locale (for tests). */
export function localeTable(l: Locale): Readonly<Record<string, string>> {
  return tables[l];
}
let current: Locale = 'zh-CN';
const listeners = new Set<() => void>();

export function detectLocale(): Locale {
  try {
    const saved = localStorage.getItem('p99.locale');
    if (saved === 'zh-CN' || saved === 'en') return saved;
  } catch {
    // storage unavailable
  }
  return typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en';
}

export function getLocale(): Locale {
  return current;
}

export function setLocale(l: Locale): void {
  current = l;
  try {
    localStorage.setItem('p99.locale', l);
  } catch {
    // storage unavailable
  }
  if (typeof document !== 'undefined') document.documentElement.lang = l;
  for (const fn of listeners) fn();
}

export function onLocaleChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Translate a key. Content files store keys as plain strings, so unknown keys are returned as-is. */
export function t(key: MessageKey | string, params?: Record<string, string | number>): string {
  let s = tables[current][key] ?? tables['zh-CN'][key] ?? key;
  if (params) for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}
