import type { ChapterDef } from '../../types';
import { cards } from './cards';
import { components } from './components';
import { en, zh } from './i18n';
import { level41 } from './levels/l4-1';
import { refs41 } from './levels/l4-1.refs';
import { level42 } from './levels/l4-2';
import { refs42 } from './levels/l4-2.refs';
import { level43 } from './levels/l4-3';
import { refs43 } from './levels/l4-3.refs';
import { level44 } from './levels/l4-4';
import { refs44 } from './levels/l4-4.refs';
import { traffic } from './traffic';

/** Chapter 4 · Change management: canary, rollback, online schema change, blast radius. */
export const chapter4: ChapterDef = {
  id: 4,
  titleKey: 'chapter.4.title',
  levels: [level41, level42, level43, level44],
  references: { '4-1': refs41, '4-2': refs42, '4-3': refs43, '4-4': refs44 },
  cards,
  components,
  traffic,
  i18n: { zh, en },
};
