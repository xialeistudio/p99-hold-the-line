import type { ReferencePlan, ScriptStep } from '../../../../sim';

const build = (upgrades = 0): ScriptStep[] => [
  { build: 'svc-cb', at: [4, 3], as: 'app' },
  ...Array.from({ length: upgrades }, () => ({ upgrade: 'app' }) as ScriptStep),
  { connect: ['internet', 'app'] },
  { connect: ['app', 'recs'] },
];
const set = (key: string, value: number | boolean): ScriptStep => ({ configure: 'app', key, value });

export const refs23: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  // What 2-1 taught: bound the wait. Workers are freed, but every page that needed recs still fails.
  { name: 'intuitive: timeout 300 ms only', expect: 'fail', before: { 0: [...build(), set('timeoutMs', 300)] } },
  // Fail fast without a fallback: pages are rejected instead of degraded.
  { name: 'intuitive: circuit breaker without fallback', expect: 'fail', before: { 0: [...build(), set('timeoutMs', 300), set('breaker', true)] } },
  // Degrade on failure but keep the default timeout: the pool drains before the fallback can help.
  { name: 'intuitive: fallback only, default timeout', expect: 'fail', before: { 0: [...build(), set('fallback', true)] } },
  { name: 'viable: timeout + circuit breaker + fallback', expect: 'pass', before: { 0: [...build(), set('timeoutMs', 300), set('breaker', true), set('fallback', true)] } },
  // No breaker: a very short timeout and a bigger pool keep workers free, at twice the cost.
  { name: 'viable: bigger pool + short timeout + fallback', expect: 'pass', before: { 0: [...build(1), set('timeoutMs', 100), set('fallback', true)] } },
];
