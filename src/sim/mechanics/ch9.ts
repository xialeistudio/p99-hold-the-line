import type { Mechanic } from '../mechanic';
import { geocell } from './geocell';
import { geopartition } from './geopartition';
import { geopop } from './geopop';
import { georep } from './georep';
import { regions } from './regions';

/**
 * Chapter 9 mechanics, in hook order. Registered in ./index.ts. `georep` goes before `regions`: it
 * labels replication links, and leaves cut ones to `regions`. `geopartition` overrides where `georep`
 * sends the writes of a cut-off proxy, before `regions` would refuse them.
 */
export const CH9_MECHANICS: readonly Mechanic[] = [geopop, geocell, georep, geopartition, regions];
