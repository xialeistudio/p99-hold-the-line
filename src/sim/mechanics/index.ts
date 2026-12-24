import type { Mechanic } from '../mechanic';
import { amplify } from './amplify';
import { autoscale } from './autoscale';
import { alerting } from './alerting';
import { cache } from './cache';
import { calls } from './calls';
import { CH10_MECHANICS } from './ch10';
import { CH7_MECHANICS } from './ch7';
import { CH8_BEFORE_SHED, CH8_MECHANICS } from './ch8';
import { CH9_MECHANICS } from './ch9';
import { configpush } from './configpush';
import { datapath } from './datapath';
import { dependency } from './dependency';
import { failover } from './failover';
import { fanout } from './fanout';
import { faults } from './faults';
import { feed } from './feed';
import { flash } from './flash';
import { outage } from './outage';
import { outbox } from './outbox';
import { queue } from './queue';
import { readcache } from './readcache';
import { release } from './release';
import { retry } from './retry';
import { routing } from './routing';
import { saga } from './saga';
import { schema } from './schema';
import { sharding } from './sharding';
import { shed } from './shed';
import { stageroute } from './stageroute';
import { telemetry } from './telemetry';
import { tiering } from './tiering';
import { timers } from './timers';
import { workers } from './workers';

export { autoscaleState, type AutoscaleState } from './autoscale';

/**
 * All mechanics, in hook order. Chapter mechanics are appended here (one import + one entry each).
 * Order matters where hooks return "first value wins" (capacity, weights, observed, nodeInfo).
 */
export const MECHANICS: readonly Mechanic[] = [
  outage, autoscale, cache, routing,
  // chapter 2: stability (stageroute right after routing: it narrows targets by next stage)
  stageroute, dependency, calls, retry, workers, ...CH8_BEFORE_SHED, shed, flash,
  // chapter 3: async
  queue, outbox, timers, saga,
  // chapter 4: change management
  release, configpush, schema,
  // chapter 5: observability
  telemetry, fanout, faults, alerting,
  // chapter 6: data at scale
  datapath, sharding, readcache, feed, tiering, failover, amplify,
  // chapters 7-10: lists live in ./chN.ts
  ...CH7_MECHANICS, ...CH8_MECHANICS, ...CH9_MECHANICS, ...CH10_MECHANICS,
];
