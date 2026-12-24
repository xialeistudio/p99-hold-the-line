import type { ChapterDef } from '../../types';
import { cards } from './cards';
import { components } from './components';
import { en, zh } from './i18n';
import { level71 } from './levels/l7-1';
import { refs71 } from './levels/l7-1.refs';
import { level72 } from './levels/l7-2';
import { refs72 } from './levels/l7-2.refs';
import { level73 } from './levels/l7-3';
import { refs73 } from './levels/l7-3.refs';
import { level74 } from './levels/l7-4';
import { refs74 } from './levels/l7-4.refs';
import { level75 } from './levels/l7-5';
import { refs75 } from './levels/l7-5.refs';
import { traffic } from './traffic';

/** Chapter 7 · Data processing: windows, watermarks, exactly-once, mixed workloads, risk engine. */
export const chapter7: ChapterDef = {
  id: 7,
  titleKey: 'chapter.7.title',
  levels: [level71, level72, level73, level74, level75],
  references: { '7-1': refs71, '7-2': refs72, '7-3': refs73, '7-4': refs74, '7-5': refs75 },
  cards,
  components,
  traffic,
  i18n: { zh, en },
};
