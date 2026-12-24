import type { ComponentDef, ContentDB, LevelDef, ReferencePlan, TrafficTypeDef } from '../sim';
import { components as baseComponents } from './base/components';
import { traffic as baseTraffic } from './base/traffic';
import { CHAPTERS } from './chapters';
import type { CardDef } from './types';

export type { CardDef, CardSource, ChapterDef } from './types';
export { CHAPTERS };

function merge<T>(base: Record<string, T>, parts: Array<Record<string, T> | undefined>, what: string): Record<string, T> {
  const out = { ...base };
  for (const p of parts) {
    for (const [id, v] of Object.entries(p ?? {})) {
      if (id in out) throw new Error(`duplicate ${what} id: ${id}`);
      out[id] = v;
    }
  }
  return out;
}

const components: Record<string, ComponentDef> = merge(baseComponents, CHAPTERS.map((c) => c.components), 'component');
const traffic: Record<string, TrafficTypeDef> = merge(baseTraffic, CHAPTERS.map((c) => c.traffic), 'traffic');

export const content: ContentDB = { components, traffic };
export const levels: LevelDef[] = CHAPTERS.flatMap((c) => c.levels);
export const references: Record<string, ReferencePlan[]> = Object.assign({}, ...CHAPTERS.map((c) => c.references));
export const cards: Record<string, CardDef> = merge({}, CHAPTERS.map((c) => c.cards), 'card');
