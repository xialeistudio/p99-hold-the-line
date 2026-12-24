import type { ReferencePlan, ScriptStep } from '../../../../sim';

/** Stream job behind the log, results in their own store, dashboard reads only the store. */
const pipeline = (window?: string): ScriptStep[] => [
  { build: 'stream-window', at: [9, 5], as: 'job' },
  { build: 'result-store', at: [7, 5], as: 'store' },
  { connect: ['log', 'job'] },
  { connect: ['job', 'store'] },
  { connect: ['app-a', 'store'] },
  { connect: ['app-b', 'store'] },
  ...(window ? [{ configure: 'job', key: 'windowSec', value: window }] : []),
];

/** Read/write splitting: the scans move to replicas. */
const split = (): ScriptStep[] => [
  { build: 'db-proxy', at: [6, 3], as: 'proxy' },
  { disconnect: ['app-a', 'orders'] },
  { disconnect: ['app-b', 'orders'] },
  { connect: ['app-a', 'proxy'] },
  { connect: ['app-b', 'proxy'] },
  { connect: ['proxy', 'orders'] },
  { build: 'replica', at: [7, 1], as: 'r1' },
  { connect: ['proxy', 'r1'] },
];

export const refs71: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  { name: 'intuitive: bigger primary', expect: 'fail', before: { 0: [{ upgrade: 'orders' }] } },
  // Orders recover, but the dashboard is up to 12 seconds behind.
  { name: 'intuitive: stream job with the default 10 s window', expect: 'fail', before: { 0: pipeline() } },
  // One write per key every second: the small store queues writes and dashboard reads together.
  { name: 'intuitive: 1 s window without a bigger store', expect: 'fail', before: { 0: pipeline('1') } },
  { name: 'viable: stream job, 5 s window', expect: 'pass', before: { 0: pipeline('5') } },
  { name: 'viable: stream job, 2 s window', expect: 'pass', before: { 0: pipeline('2') } },
  { name: 'viable: 1 s window with a bigger store', expect: 'pass', before: { 0: [...pipeline('1'), { upgrade: 'store' }] } },
  {
    name: 'viable: read replicas take the scans',
    expect: 'pass',
    before: { 0: split(), 1: [{ build: 'replica', at: [7, 5], as: 'r2' }, { connect: ['proxy', 'r2'] }] },
  },
];
