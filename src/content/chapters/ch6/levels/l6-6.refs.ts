import type { ReferencePlan, ScriptStep } from '../../../../sim';

const mode = (value: string): ScriptStep[] => [
  { configure: 'svc-a', key: 'fanout', value },
  { configure: 'svc-b', key: 'fanout', value },
];

/** Cache between the feed services and the store (pulls of hot timelines hit the cache). */
const addCache: ScriptStep[] = [
  { build: 'read-cache', at: [8, 3], as: 'cache' },
  { disconnect: ['svc-a', 'store'] },
  { disconnect: ['svc-b', 'store'] },
  { connect: ['svc-a', 'cache'] },
  { connect: ['svc-b', 'cache'] },
  { connect: ['cache', 'store'] },
];

export const refs66: ReferencePlan[] = [
  // Default config is pure push: it holds until the celebrity posts.
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // A bigger store: the celebrity's fan-out is still larger than any store.
    name: 'intuitive: pure push, upgrade the store',
    expect: 'fail',
    before: { 2: [{ upgrade: 'store' }] },
  },
  {
    // Pull on read: posts are cheap, but every feed read merges ~40 timelines.
    name: 'intuitive: pure pull',
    expect: 'fail',
    before: { 0: mode('pull') },
  },
  {
    name: 'viable: hybrid (push ordinary, pull celebrities)',
    expect: 'pass',
    before: { 0: mode('hybrid') },
  },
  {
    name: 'viable: hybrid with a read cache',
    expect: 'pass',
    before: { 0: [...mode('hybrid'), ...addCache] },
  },
  {
    // Pull is affordable once a cache absorbs the repeated timeline reads.
    name: 'viable: pull with a read cache',
    expect: 'pass',
    before: { 0: [...mode('pull'), ...addCache] },
  },
  {
    // The store is no longer the bottleneck: give the feed services headroom for the peak.
    name: 'viable: hybrid, feed services upgraded before the boss',
    expect: 'pass',
    before: { 0: mode('hybrid'), 2: [{ upgrade: 'svc-a' }, { upgrade: 'svc-b' }] },
  },
  {
    name: 'viable: hybrid with a read cache, feed services upgraded',
    expect: 'pass',
    before: { 0: [...mode('hybrid'), ...addCache], 2: [{ upgrade: 'svc-a' }, { upgrade: 'svc-b' }] },
  },
];
