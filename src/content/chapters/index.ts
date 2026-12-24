import type { ChapterDef } from '../types';
import { chapter1 } from './ch1';
import { chapter2 } from './ch2';
import { chapter3 } from './ch3';
import { chapter4 } from './ch4';
import { chapter5 } from './ch5';
import { chapter6 } from './ch6';
import { chapter7 } from './ch7';
import { chapter8 } from './ch8';
import { chapter9 } from './ch9';
import { chapter10 } from './ch10';

/** All chapters in play order. */
export const CHAPTERS: readonly ChapterDef[] = [
  chapter1,
  chapter2,
  chapter3,
  chapter4,
  chapter5,
  chapter6,
  chapter7,
  chapter8,
  chapter9,
  chapter10,
];
