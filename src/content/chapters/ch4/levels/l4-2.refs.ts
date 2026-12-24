import type { ReferencePlan, ScriptStep } from '../../../../sim';

const blueGreen: ScriptStep = { configure: 'svc', key: 'rollout', value: 'blue-green' };
const auto: ScriptStep = { configure: 'svc', key: 'autoRollback', value: true };
const flag: ScriptStep = { configure: 'svc', key: 'featureFlag', value: true };
const rollback: ScriptStep = { configure: 'svc', key: 'rollback', value: true };

export const refs42: ReferencePlan[] = [
  {
    name: 'do-nothing',
    expect: 'fail',
    before: {},
  },
  {
    // Detection is automatic, but the rollback is a 25 s redeploy.
    name: 'intuitive: in-place + auto-rollback',
    expect: 'fail',
    before: { 0: [auto] },
  },
  {
    // The flag kills the feature defect instantly, but not the broken build in the boss wave.
    name: 'intuitive: in-place + feature flag + auto-rollback',
    expect: 'fail',
    before: { 0: [flag, auto] },
  },
  {
    name: 'viable: blue/green + auto-rollback',
    expect: 'pass',
    before: { 0: [blueGreen, auto] },
  },
  {
    name: 'viable: blue/green + feature flag + auto-rollback',
    expect: 'pass',
    before: { 0: [blueGreen, flag, auto] },
  },
  {
    // An operator on the dashboard: flips the flag / the router by hand 3 s after the deploy.
    name: 'viable: blue/green + feature flag, manual rollback',
    expect: 'pass',
    before: { 0: [blueGreen, flag] },
    during: {
      0: [{ at: 8, steps: [{ configure: 'svc', key: 'featureFlag', value: false }] }],
      2: [{ at: 11, steps: [rollback] }],
    },
  },
];
