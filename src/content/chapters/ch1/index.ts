import type { ChapterDef } from '../../types';
import { cards } from './cards';
import { en, zh } from './i18n';
import { level11 } from './levels/l1-1';
import { refs11 } from './levels/l1-1.refs';
import { level12 } from './levels/l1-2';
import { refs12 } from './levels/l1-2.refs';
import { level13 } from './levels/l1-3';
import { refs13 } from './levels/l1-3.refs';
import { level14 } from './levels/l1-4';
import { refs14 } from './levels/l1-4.refs';
import { level15 } from './levels/l1-5';
import { refs15 } from './levels/l1-5.refs';

/** Chapter 1 · From one server to a cluster. Uses only base components (src/content/base). */
export const chapter1: ChapterDef = {
  id: 1,
  titleKey: 'chapter.1.title',
  levels: [level11, level12, level13, level14, level15],
  references: { '1-1': refs11, '1-2': refs12, '1-3': refs13, '1-4': refs14, '1-5': refs15 },
  cards,
  i18n: { zh, en },
};
