import type { ComponentDef, LevelDef, ReferencePlan, TrafficTypeDef } from '../sim';

export interface CardSource {
  title: string;
  url: string;
}

/** Knowledge card. Text lives in i18n: `card.<id>.title|what|why|fix|game|interview`. */
export interface CardDef {
  id: string;
  /** Primary references checked when the card was written. */
  sources: CardSource[];
}

/**
 * Everything a chapter contributes. Chapters are self-contained folders under
 * src/content/chapters/chN and are registered in src/content/chapters/index.ts.
 */
export interface ChapterDef {
  /** 1-based chapter number (PLAN.md §5). */
  id: number;
  /** i18n key, e.g. 'chapter.2.title'. */
  titleKey: string;
  levels: LevelDef[];
  /** Reference architectures per level id (balance checks and regression tests). */
  references: Record<string, ReferencePlan[]>;
  cards?: Record<string, CardDef>;
  /** New components introduced by the chapter (ids must be globally unique). */
  components?: Record<string, ComponentDef>;
  /** New traffic types introduced by the chapter (ids must be globally unique). */
  traffic?: Record<string, TrafficTypeDef>;
  /** All chapter text. `en` must have exactly the keys of `zh`. */
  i18n: { zh: Record<string, string>; en: Record<string, string> };
}
