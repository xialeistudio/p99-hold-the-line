import type { ReferencePlan, ScriptStep } from '../../../../sim';

const cfg = (retries: number, budget: boolean): ScriptStep[] => [
  { configure: 'app', key: 'retries', value: retries },
  { configure: 'app', key: 'retryBudget', value: budget },
];

export const refs22: ReferencePlan[] = [
  // The inherited client does not retry: every error reaches the user.
  { name: 'do-nothing', expect: 'fail', before: {} },
  // Backoff + jitter is built in: it spreads retries in time but does not bound the extra load.
  { name: 'intuitive: retry 3 times (backoff + jitter), no budget', expect: 'fail', before: { 0: cfg(3, false) } },
  { name: 'viable: retry 3 times, retry budget', expect: 'pass', before: { 0: cfg(3, true) } },
  { name: 'viable: retry 2 times, retry budget', expect: 'pass', before: { 0: cfg(2, true) } },
  // Few attempts bound the amplification to 2x: survivable, but the slowdown still costs a lot.
  { name: 'viable: retry once, no budget', expect: 'pass', before: { 0: cfg(1, false) } },
  // Giving up early turns slow successes into failures and retries while the dependency is congested.
  { name: 'viable: retry budget, but timeout cut to 250 ms', expect: 'pass', before: { 0: [...cfg(2, true), { configure: 'app', key: 'timeoutMs', value: 250 }] } },
];
