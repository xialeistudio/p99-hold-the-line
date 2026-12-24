import type { ChapterDef } from '../../types';
import { cards } from './cards';
import { components } from './components';
import { en, zh } from './i18n';
import { level81 } from './levels/l8-1';
import { refs81 } from './levels/l8-1.refs';
import { level82 } from './levels/l8-2';
import { refs82 } from './levels/l8-2.refs';
import { level83 } from './levels/l8-3';
import { refs83 } from './levels/l8-3.refs';
import { level84 } from './levels/l8-4';
import { refs84 } from './levels/l8-4.refs';
import { level85 } from './levels/l8-5';
import { refs85 } from './levels/l8-5.refs';
import { traffic } from './traffic';

/** Chapter 8 · Security and multi-tenancy. */
export const chapter8: ChapterDef = {
  id: 8,
  titleKey: 'chapter.8.title',
  levels: [level81, level82, level83, level84, level85],
  references: { '8-1': refs81, '8-2': refs82, '8-3': refs83, '8-4': refs84, '8-5': refs85 },
  cards,
  components,
  traffic,
  i18n: { zh, en },
};
