import type { ReferencePlan, ScriptStep } from '../../../../sim';

const cron = (intervalSec: number, upgrade = false): ScriptStep[] => [
  { build: 'cron', at: [7, 1], as: 'cron' },
  ...(upgrade ? [{ upgrade: 'cron' } as ScriptStep] : []),
  { connect: ['cron', 'db'] },
  { configure: 'cron', key: 'scanIntervalSec', value: intervalSec },
];

const delayQueue: ScriptStep[] = [
  { build: 'dq', at: [7, 5], as: 'dq' },
  { connect: ['dq', 'db'] },
];

export const refs34: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // The textbook cron job: SELECT ... WHERE expires_at < now() every 5 seconds.
    name: 'intuitive: scheduled table scan every 5 s',
    expect: 'fail',
    before: { 0: cron(5) },
  },
  {
    // Scanning rarely spares the database but releases the stock late.
    name: 'intuitive: scheduled table scan every 30 s',
    expect: 'fail',
    before: { 0: cron(30, true) },
  },
  {
    // Scanning often is precise, but the scan cost grows with the number of pending reservations.
    name: 'intuitive: scheduled table scan every 1 s',
    expect: 'fail',
    before: { 0: cron(1, true) },
  },
  {
    name: 'viable: delay queue',
    expect: 'pass',
    before: { 0: delayQueue },
  },
  {
    // The same plus a bigger database: more headroom for the peak, at a price.
    name: 'viable: delay queue + upgraded database',
    expect: 'pass',
    before: { 0: [...delayQueue, { upgrade: 'db' }] },
  },
  {
    // Buying hardware for the polling job: more headroom, but the scan still grows with the pending rows.
    name: 'intuitive: table scan every 5 s on an upgraded database',
    expect: 'fail',
    before: { 0: [...cron(5, true), { upgrade: 'db' }] },
  },
];
