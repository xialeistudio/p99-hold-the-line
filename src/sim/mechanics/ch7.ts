import type { Mechanic } from '../mechanic';
import { colocation } from './colocation';
import { risk } from './risk';
import { scancost } from './scancost';
import { stream } from './stream';

/** Chapter 7 mechanics, in hook order (see ./index.ts). */
export const CH7_MECHANICS: readonly Mechanic[] = [stream, scancost, colocation, risk];
