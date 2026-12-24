import type { ChapterDef } from '../../types';
import { cards } from './cards';
import { components } from './components';
import { en, zh } from './i18n';
import { level51 } from './levels/l5-1';
import { refs51 } from './levels/l5-1.refs';
import { level52 } from './levels/l5-2';
import { refs52 } from './levels/l5-2.refs';
import { level53 } from './levels/l5-3';
import { refs53 } from './levels/l5-3.refs';
import { level54 } from './levels/l5-4';
import { refs54 } from './levels/l5-4.refs';

/** Chapter 5 · Observability: fog of war, tracing, SLO alerting, black-box probing. */
export const chapter5: ChapterDef = {
  id: 5,
  titleKey: 'chapter.5.title',
  levels: [level51, level52, level53, level54],
  references: { '5-1': refs51, '5-2': refs52, '5-3': refs53, '5-4': refs54 },
  cards,
  components,
  i18n: { zh, en },
};
