import type { ReferencePlan } from '../../../../sim';

export const refs41: ReferencePlan[] = [
  {
    // Default pipeline: every release goes to 100% of traffic at once.
    name: 'do-nothing',
    expect: 'fail',
    before: {},
  },
  {
    // Fast rollback tooling does not help when the rollback itself is a 25 s redeploy.
    name: 'intuitive: all-at-once + auto-rollback',
    expect: 'fail',
    before: { 0: [{ configure: 'svc', key: 'autoRollback', value: true }] },
  },
  {
    // A canary nobody evaluates is just a slower full rollout.
    name: 'intuitive: canary, no analysis',
    expect: 'fail',
    before: { 0: [{ configure: 'svc', key: 'rollout', value: 'canary' }] },
  },
  {
    name: 'viable: canary 5% + auto-rollback',
    expect: 'pass',
    before: {
      0: [
        { configure: 'svc', key: 'rollout', value: 'canary' },
        { configure: 'svc', key: 'autoRollback', value: true },
      ],
    },
  },
  {
    name: 'viable: canary 15% + auto-rollback',
    expect: 'pass',
    before: {
      0: [
        { configure: 'svc', key: 'rollout', value: 'canary' },
        { configure: 'svc', key: 'canaryPct', value: 15 },
        { configure: 'svc', key: 'autoRollback', value: true },
      ],
    },
  },
  {
    // Operator watches the error rate and pulls the canary by hand (live config) 4 s after the deploy.
    name: 'viable: canary 5% + manual rollback',
    expect: 'pass',
    before: { 0: [{ configure: 'svc', key: 'rollout', value: 'canary' }] },
    during: {
      1: [{ at: 9, steps: [{ configure: 'svc', key: 'rollback', value: true }] }],
      2: [{ at: 12, steps: [{ configure: 'svc', key: 'rollback', value: true }] }],
    },
  },
];
