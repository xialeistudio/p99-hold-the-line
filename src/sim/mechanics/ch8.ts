import type { Mechanic } from '../mechanic';
import { identity } from './identity';
import { shuffleshard } from './shuffleshard';
import { tenancy } from './tenancy';
import { threat } from './threat';

/** Chapter 8 mechanics, in hook order. Registered in ./index.ts. */
export const CH8_MECHANICS: readonly Mechanic[] = [identity, tenancy, shuffleshard];

/** Must run before `shed`, which consumes the batches it rejects. */
export const CH8_BEFORE_SHED: readonly Mechanic[] = [threat];
