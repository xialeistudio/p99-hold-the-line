import type { ReferencePlan, ScriptStep } from '../../../../sim';

/** Put a limiter between the Internet and the app service. */
const limiter = (limit: number, priority: boolean): ScriptStep[] => [
  { disconnect: ['internet', 'app'] },
  { build: 'limiter', at: [2, 3], as: 'lim' },
  { connect: ['internet', 'lim'] },
  { connect: ['lim', 'app'] },
  { configure: 'lim', key: 'limitQps', value: limit },
  { configure: 'lim', key: 'priority', value: priority },
];

export const refs25: ReferencePlan[] = [
  // Accept everything.
  { name: 'do-nothing', expect: 'fail', before: {} },
  // Skip recommendations, but still accept every request: the app service itself is overloaded.
  { name: 'intuitive: degrade only, no limiter', expect: 'fail', before: { 0: [{ configure: 'app', key: 'degrade', value: true }] } },
  // A limiter that admits more than the system can serve does not protect it.
  { name: 'intuitive: limiter set far above capacity', expect: 'fail', before: { 0: limiter(1400, false) } },
  { name: 'viable: limiter at 500 QPS, checkout first', expect: 'pass', before: { 0: limiter(500, true) } },
  { name: 'viable: degrade recommendations + limiter at 650 QPS', expect: 'pass', before: { 0: [...limiter(650, true), { configure: 'app', key: 'degrade', value: true }] } },
  // Too cautious: safe, but it rejects traffic the system could have served.
  { name: 'viable: limiter at 400 QPS, checkout first', expect: 'pass', before: { 0: limiter(400, true) } },
  // Without priority the limiter drops orders and browsing alike.
  { name: 'viable: degrade + limiter at 600 QPS, no priority', expect: 'pass', before: { 0: [...limiter(600, false), { configure: 'app', key: 'degrade', value: true }] } },
];
