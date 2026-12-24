import type { ChapterDef } from '../../types';
import { cards } from './cards';
import { components } from './components';
import { en, zh } from './i18n';
import { level21 } from './levels/l2-1';
import { refs21 } from './levels/l2-1.refs';
import { level22 } from './levels/l2-2';
import { refs22 } from './levels/l2-2.refs';
import { level23 } from './levels/l2-3';
import { refs23 } from './levels/l2-3.refs';
import { level24 } from './levels/l2-4';
import { refs24 } from './levels/l2-4.refs';
import { level25 } from './levels/l2-5';
import { refs25 } from './levels/l2-5.refs';
import { level26 } from './levels/l2-6';
import { refs26 } from './levels/l2-6.refs';
import { traffic } from './traffic';

/** Chapter 2 · Stability: when a dependency slows down or fails, do not go down with it. */
export const chapter2: ChapterDef = {
  id: 2,
  titleKey: 'chapter.2.title',
  levels: [level21, level22, level23, level24, level25, level26],
  references: { '2-1': refs21, '2-2': refs22, '2-3': refs23, '2-4': refs24, '2-5': refs25, '2-6': refs26 },
  cards,
  components,
  traffic,
  i18n: { zh, en },
};
