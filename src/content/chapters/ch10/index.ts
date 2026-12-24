import type { ChapterDef } from '../../types';
import { cards } from './cards';
import { components } from './components';
import { en, zh } from './i18n';
import { level101 } from './levels/l10-1';
import { refs101 } from './levels/l10-1.refs';
import { level102 } from './levels/l10-2';
import { refs102 } from './levels/l10-2.refs';
import { level103 } from './levels/l10-3';
import { refs103 } from './levels/l10-3.refs';
import { level104 } from './levels/l10-4';
import { refs104 } from './levels/l10-4.refs';
import { level105 } from './levels/l10-5';
import { refs105 } from './levels/l10-5.refs';
import { level106 } from './levels/l10-6';
import { refs106 } from './levels/l10-6.refs';
import { traffic } from './traffic';

/** Chapter 10 · AI inference serving: GPU queues, batching, streaming, model routing, semantic caching. */
export const chapter10: ChapterDef = {
  id: 10,
  titleKey: 'chapter.10.title',
  levels: [level101, level102, level103, level104, level105, level106],
  references: { '10-1': refs101, '10-2': refs102, '10-3': refs103, '10-4': refs104, '10-5': refs105, '10-6': refs106 },
  cards,
  components,
  traffic,
  i18n: { zh, en },
};
