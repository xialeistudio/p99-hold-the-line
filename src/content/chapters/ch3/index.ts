import type { ChapterDef } from '../../types';
import { cards } from './cards';
import { components } from './components';
import { en, zh } from './i18n';
import { traffic } from './traffic';
import { level31 } from './levels/l3-1';
import { refs31 } from './levels/l3-1.refs';
import { level32 } from './levels/l3-2';
import { refs32 } from './levels/l3-2.refs';
import { level33 } from './levels/l3-3';
import { refs33 } from './levels/l3-3.refs';
import { level34 } from './levels/l3-4';
import { refs34 } from './levels/l3-4.refs';
import { level35 } from './levels/l3-5';
import { refs35 } from './levels/l3-5.refs';

/** Chapter 3 · Going async: queues, backpressure and the correctness problems they bring. */
export const chapter3: ChapterDef = {
  id: 3,
  titleKey: 'chapter.3.title',
  levels: [level31, level32, level33, level34, level35],
  references: { '3-1': refs31, '3-2': refs32, '3-3': refs33, '3-4': refs34, '3-5': refs35 },
  cards,
  components,
  traffic,
  i18n: { zh, en },
};
