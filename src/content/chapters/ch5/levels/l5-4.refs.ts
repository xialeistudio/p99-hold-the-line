import type { ReferencePlan, ScriptStep } from '../../../../sim';

const burnAlert: ScriptStep[] = [
  { build: 'alertmgr', at: [5, 6], as: 'am' },
  { configure: 'am', key: 'alertRule', value: 'burn' },
  { configure: 'am', key: 'alertBurnRate', value: 5 },
];
const probe = (interval: number): ScriptStep[] => [
  { build: 'probe', at: [8, 6], as: 'probe' },
  { configure: 'probe', key: 'probeIntervalSec', value: interval },
];

export const refs54: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // Internal alerting only: catches the bad deploy, is blind to the edge failure.
    name: 'intuitive: internal SLO burn-rate alert only',
    expect: 'fail',
    before: { 0: burnAlert },
  },
  {
    // CPU alert on every node: pages only for load, which never changes during either incident.
    name: 'intuitive: CPU alert on every node',
    expect: 'fail',
    before: { 0: [{ build: 'alertmgr', at: [5, 6], as: 'am' }, { configure: 'am', key: 'alertRule', value: 'cpu' }, { configure: 'am', key: 'alertCpuPercent', value: 70 }] },
  },
  {
    name: 'viable: black-box probe + SLO burn-rate alert',
    expect: 'pass',
    before: { 0: [...burnAlert, ...probe(4)] },
  },
  {
    name: 'viable: fast black-box probe + SLO burn-rate alert',
    expect: 'pass',
    before: { 0: [...burnAlert, ...probe(2)] },
  },
  {
    name: 'viable: fast black-box probe alone',
    expect: 'pass',
    before: { 0: probe(2) },
  },
];
