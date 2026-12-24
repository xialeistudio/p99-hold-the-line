import type { ReferencePlan, ScriptStep } from '../../../../sim';

const build = (upgrades = 0): ScriptStep[] => [
  { build: 'svc-pool', at: [4, 3], as: 'app' },
  ...Array.from({ length: upgrades }, () => ({ upgrade: 'app' }) as ScriptStep),
  { connect: ['internet', 'app'] },
  { connect: ['app', 'orders-db'] },
  { connect: ['app', 'reports'] },
];
const bulkhead = (pct: number): ScriptStep[] => [
  { configure: 'app', key: 'bulkhead', value: true },
  { configure: 'app', key: 'bulkheadPct', value: pct },
];

export const refs24: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  // One shared pool.
  { name: 'intuitive: one shared pool', expect: 'fail', before: { 0: build() } },
  // More workers: the reports still take whatever pool there is.
  { name: 'intuitive: biggest shared pool', expect: 'fail', before: { 0: build(1) } },
  { name: 'viable: bulkhead, 20% of workers for reports', expect: 'pass', before: { 0: [...build(), ...bulkhead(20)] } },
  { name: 'viable: bulkhead 10% on a bigger service', expect: 'pass', before: { 0: [...build(1), ...bulkhead(10)] } },
  // Partition too large: orders are safe, but the reporting database gets more queries than it can answer in time.
  { name: 'viable: bulkhead, 30% of workers for reports', expect: 'pass', before: { 0: [...build(), ...bulkhead(30)] } },
  { name: 'viable: bulkhead 20% on a bigger service', expect: 'pass', before: { 0: [...build(1), ...bulkhead(20)] } },
];
