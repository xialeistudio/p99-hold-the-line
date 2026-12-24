import type { ReferencePlan, ScriptStep } from '../../../../sim';

const wire: ScriptStep[] = [{ connect: ['internet', 'app'] }, { connect: ['app', 'recs'] }];

export const refs21: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // Default client: no call timeout, so every slow call holds its worker.
    name: 'intuitive: one app service, default timeout',
    expect: 'fail',
    before: { 0: [{ build: 'svc', at: [4, 3], as: 'app' }, ...wire] },
  },
  {
    // Throw capacity at it: the pool is still tied up by the slow dependency.
    name: 'intuitive: bigger app service, default timeout',
    expect: 'fail',
    before: { 0: [{ build: 'svc', at: [4, 3], as: 'app' }, { upgrade: 'app' }, ...wire] },
  },
  {
    name: 'viable: bigger app service + timeout 250 ms',
    expect: 'pass',
    before: { 0: [{ build: 'svc', at: [4, 3], as: 'app' }, { upgrade: 'app' }, ...wire, { configure: 'app', key: 'timeoutMs', value: 250 }] },
  },
  {
    name: 'viable: timeout 250 ms + deadline propagation',
    expect: 'pass',
    before: {
      0: [
        { build: 'svc', at: [4, 3], as: 'app' },
        ...wire,
        { configure: 'app', key: 'timeoutMs', value: 250 },
        { configure: 'app', key: 'propagateDeadline', value: true },
      ],
    },
  },
];
