import type { ReferencePlan, ScriptStep } from '../../../../sim';

const eventTime = (wait: number, lateness = 0): ScriptStep[] => [
  { configure: 'job', key: 'timeSemantics', value: 'event' },
  { configure: 'job', key: 'watermarkDelaySec', value: wait },
  ...(lateness ? [{ configure: 'job', key: 'allowedLatenessSec', value: lateness }] : []),
];

export const refs72: ReferencePlan[] = [
  // Windows by arrival time: every latency chart is green and the numbers are wrong.
  { name: 'do-nothing', expect: 'fail', before: {} },
  { name: 'intuitive: bigger job and store', expect: 'fail', before: { 0: [{ upgrade: 'store' }], 1: [{ upgrade: 'job' }] } },
  { name: 'intuitive: event time without waiting', expect: 'fail', before: { 0: eventTime(0) } },
  // Corrections do not come for free: publishing first and fixing 40% later is not an answer.
  { name: 'intuitive: no waiting, correct everything afterwards', expect: 'fail', before: { 0: eventTime(0, 20) } },
  { name: 'intuitive: wait 15 s for everybody', expect: 'fail', before: { 0: eventTime(15) } },
  { name: 'viable: wait 5 s, correct up to 20 s late', expect: 'pass', before: { 0: eventTime(5, 20) } },
  { name: 'viable: wait 8 s, drop the rest', expect: 'pass', before: { 0: eventTime(8) } },
  { name: 'viable: wait 5 s, drop the rest', expect: 'pass', before: { 0: eventTime(5) } },
];
