import type { ChapterDef } from '../../types';
import { cards } from './cards';
import { components } from './components';
import { en, zh } from './i18n';
import { level91 } from './levels/l9-1';
import { refs91 } from './levels/l9-1.refs';
import { level92 } from './levels/l9-2';
import { refs92 } from './levels/l9-2.refs';
import { level93 } from './levels/l9-3';
import { refs93 } from './levels/l9-3.refs';
import { level94 } from './levels/l9-4';
import { refs94 } from './levels/l9-4.refs';
import { level95 } from './levels/l9-5';
import { refs95 } from './levels/l9-5.refs';
import { level96 } from './levels/l9-6';
import { refs96 } from './levels/l9-6.refs';
import { level97 } from './levels/l9-7';
import { refs97 } from './levels/l9-7.refs';
import { traffic } from './traffic';

/** Chapter 9 · Global multi-region: distance, replication lag, quorums, partitions, cells, static stability. */
export const chapter9: ChapterDef = {
  id: 9,
  titleKey: 'chapter.9.title',
  levels: [level91, level92, level93, level94, level95, level96, level97],
  references: { '9-1': refs91, '9-2': refs92, '9-3': refs93, '9-4': refs94, '9-5': refs95, '9-6': refs96, '9-7': refs97 },
  cards,
  components,
  traffic,
  i18n: { zh, en },
};
