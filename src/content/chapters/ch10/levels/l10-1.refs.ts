import type { ReferencePlan, ScriptStep } from '../../../../sim';

const lb: ScriptStep[] = [{ build: 'lb', at: [3, 3], as: 'lb' }, { connect: ['internet', 'lb'] }];
const priority = (id: string): ScriptStep => ({ configure: id, key: 'queuePolicy', value: 'priority' });
const fixed = (i: number, prio: boolean): ScriptStep[] => [
  { build: 'gpu-fixed', at: [7, 1 + (i - 1) * 2], as: `g${i}` },
  { connect: ['lb', `g${i}`] },
  ...(prio ? [priority(`g${i}`)] : []),
];
const pool = (prio: boolean, min: number): ScriptStep[] => [
  { build: 'gpu-asg', at: [9, 3], as: 'asg' },
  { connect: ['lb', 'asg'] },
  ...(min !== 1 ? [{ configure: 'asg', key: 'minInstances', value: min }] : []),
  ...(prio ? [priority('asg')] : []),
];
const weighted: ScriptStep = { configure: 'lb', key: 'policy', value: 'weighted' };

export const refs101: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    name: 'intuitive: two GPU nodes, first come first served',
    expect: 'fail',
    before: { 0: [...lb, ...fixed(1, false), ...fixed(2, false)] },
  },
  {
    name: 'intuitive: the whole GPU quota, first come first served',
    expect: 'fail',
    before: { 0: [...lb, ...fixed(1, false), ...fixed(2, false)], 1: fixed(3, false) },
  },
  {
    // Even with every GPU the quota allows running before the peak, users still wait behind the jobs.
    name: 'intuitive: the whole quota plus a warm pool, first come first served',
    expect: 'fail',
    before: { 0: [...lb, ...fixed(1, false), ...fixed(2, false)], 1: fixed(3, false), 2: [...pool(false, 2), weighted] },
  },
  {
    // Users first, but the peak needs more GPUs than two nodes have and none can arrive in time.
    name: 'intuitive: priority, but still two GPU nodes',
    expect: 'fail',
    before: { 0: [...lb, ...fixed(1, true), ...fixed(2, true)] },
  },
  {
    name: 'viable: priority, reserve the quota, on-demand pool for the peak',
    expect: 'pass',
    before: { 0: [...lb, ...fixed(1, true), ...fixed(2, true)], 1: fixed(3, true), 2: pool(true, 1) },
  },
  {
    // Saves a reserved node; the pool has to be weighted by its real size to pull its share.
    name: 'viable: priority, two reserved nodes, weighted on-demand pool',
    expect: 'pass',
    before: { 0: [...lb, ...fixed(1, true), ...fixed(2, true)], 1: [...pool(true, 1), weighted] },
  },
  {
    // Simplest to run, close to full at the interactive peak.
    name: 'viable: priority, three reserved nodes, no on-demand pool',
    expect: 'pass',
    before: { 0: [...lb, ...fixed(1, true), ...fixed(2, true)], 1: fixed(3, true) },
  },
];
