import type { ReferencePlan, ScriptStep } from '../../../../sim';

const alert = (rule: string, extra: ScriptStep[] = []): ScriptStep[] => [
  { build: 'alertmgr', at: [5, 6], as: 'am' },
  { configure: 'am', key: 'alertRule', value: rule },
  ...extra,
];

export const refs53: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // The default alert everyone starts with: CPU above 70%. Pages constantly, and never sees the bad deploy.
    name: 'intuitive: CPU > 70% alert',
    expect: 'fail',
    before: { 0: alert('cpu') },
  },
  {
    // Alert on everything: the real page arrives after dozens of false ones.
    name: 'intuitive: alert on everything (CPU > 60% + low burn rate)',
    expect: 'fail',
    before: { 0: alert('both', [{ configure: 'am', key: 'alertCpuPercent', value: 60 }, { configure: 'am', key: 'alertBurnRate', value: 5 }]) },
  },
  {
    name: 'viable: page on SLO burn rate only',
    expect: 'pass',
    before: { 0: alert('burn', [{ configure: 'am', key: 'alertBurnRate', value: 5 }]) },
  },
  {
    name: 'viable: burn-rate page + CPU alert raised to 90%',
    expect: 'pass',
    before: { 0: alert('both', [{ configure: 'am', key: 'alertCpuPercent', value: 90 }, { configure: 'am', key: 'alertBurnRate', value: 6 }]) },
  },
  {
    // Sensitive enough to detect early, still above what a self-healing blip burns.
    name: 'viable: burn-rate page at 2x',
    expect: 'pass',
    before: { 0: alert('burn', [{ configure: 'am', key: 'alertBurnRate', value: 2 }]) },
  },
  {
    // Pages on every blip as well: earlier detection, slower response.
    name: 'viable: burn-rate page at 1x',
    expect: 'pass',
    before: { 0: alert('burn', [{ configure: 'am', key: 'alertBurnRate', value: 1 }]) },
  },
];
