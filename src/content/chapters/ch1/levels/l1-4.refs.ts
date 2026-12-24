import type { ReferencePlan, ScriptStep } from '../../../../sim';

const decommissionFleet: ScriptStep[] = [{ remove: 'app-a' }, { remove: 'app-b' }, { remove: 'app-c' }, { remove: 'app-d' }];

export const refs14: ReferencePlan[] = [
  {
    // Keep the fleet sized for peak: always fast, never profitable.
    name: 'do-nothing',
    expect: 'fail',
    before: {},
  },
  {
    // Replace everything with autoscaling at its defaults: cheap, but the boss ramp outruns warm-up.
    name: 'intuitive: autoscaling only, default minimum',
    expect: 'fail',
    before: {
      0: [...decommissionFleet, { build: 'asg', at: [6, 3], as: 'asg' }, { connect: ['lb', 'asg'] }],
    },
  },
  {
    // Raising the minimum during the wave, once the jump shows: the new instances are still
    // warming up while the burst burns the budget.
    name: 'intuitive: autoscaling, raise the minimum when the spike hits',
    expect: 'fail',
    before: {
      0: [...decommissionFleet, { build: 'asg', at: [6, 3], as: 'asg' }, { connect: ['lb', 'asg'] }],
    },
    during: { 2: [{ at: 12, steps: [{ configure: 'asg', key: 'minInstances', value: 8 }] }] },
  },
  {
    name: 'viable: autoscaling, raise the minimum before the known peak',
    expect: 'pass',
    before: {
      0: [...decommissionFleet, { build: 'asg', at: [6, 3], as: 'asg' }, { connect: ['lb', 'asg'] }],
      2: [{ configure: 'asg', key: 'minInstances', value: 6 }],
    },
  },
  {
    name: 'viable: reserved baseline + autoscaled burst (weighted)',
    expect: 'pass',
    before: {
      0: [
        { remove: 'app-a' },
        { remove: 'app-b' },
        { remove: 'app-c' },
        { build: 'asg', at: [6, 2], as: 'asg' },
        { connect: ['lb', 'asg'] },
        { configure: 'lb', key: 'policy', value: 'weighted' },
        { configure: 'asg', key: 'minInstances', value: 3 },
      ],
    },
  },
];
