import type { ChapterDef } from '../../types';
import { cards } from './cards';
import { components } from './components';
import { en, zh } from './i18n';
import { level61 } from './levels/l6-1';
import { refs61 } from './levels/l6-1.refs';
import { level62 } from './levels/l6-2';
import { refs62 } from './levels/l6-2.refs';
import { level63 } from './levels/l6-3';
import { refs63 } from './levels/l6-3.refs';
import { level64 } from './levels/l6-4';
import { refs64 } from './levels/l6-4.refs';
import { level65 } from './levels/l6-5';
import { refs65 } from './levels/l6-5.refs';
import { level66 } from './levels/l6-6';
import { refs66 } from './levels/l6-6.refs';
import { levelX } from './levels/l6-x';
import { refsX } from './levels/l6-x.refs';
import { traffic } from './traffic';

/** Chapter 6 · Data at scale: replicas, sharding, scatter-gather, hot shards, tiering, fan-out, failover. */
export const chapter6: ChapterDef = {
  id: 6,
  titleKey: 'chapter.6.title',
  levels: [level61, level62, level63, level64, level65, level66, levelX],
  references: { '6-1': refs61, '6-2': refs62, '6-3': refs63, '6-4': refs64, '6-5': refs65, '6-6': refs66, '6-X': refsX },
  cards,
  components,
  traffic,
  i18n: { zh, en },
};
