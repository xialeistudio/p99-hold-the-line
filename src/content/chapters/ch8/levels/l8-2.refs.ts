import type { ReferencePlan, ScriptStep } from '../../../../sim';

/** Put a filter between the Internet and the app. */
const inFront = (component: string, set: Record<string, string | number>): ScriptStep[] => [
  { disconnect: ['internet', 'app'] },
  { build: component, at: [3, 3], as: 'filter' },
  { connect: ['internet', 'filter'] },
  { connect: ['filter', 'app'] },
  ...Object.entries(set).map(([key, value]) => ({ configure: 'filter', key, value })),
];
const risk = (riskThreshold: number, riskAction: string) => inFront('risk-gate', { riskThreshold, riskAction });
const perAccount: ScriptStep = { configure: 'stock', key: 'purchaseLimit', value: true };

export const refs82: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  { name: 'intuitive: loose per-IP rate limit', expect: 'fail', before: { 0: inFront('ip-limiter', { ipLimitLevel: 'loose' }) } },
  { name: 'intuitive: strict per-IP rate limit + purchase limit', expect: 'fail', before: { 0: [...inFront('ip-limiter', { ipLimitLevel: 'strict' }), perAccount] } },
  { name: 'intuitive: block everything above a low risk score', expect: 'fail', before: { 0: [...risk(30, 'block'), perAccount] } },
  { name: 'intuitive: purchase limit only', expect: 'fail', before: { 0: [perAccount] } },
  { name: 'viable: challenge above 50 + purchase limit', expect: 'pass', before: { 0: [...risk(50, 'challenge'), perAccount] } },
  // Blocks few people, but also fewer bots.
  { name: 'viable: block above 70 + purchase limit', expect: 'pass', before: { 0: [...risk(70, 'block'), perAccount] } },
  // One layer: what passes the challenge buys freely.
  { name: 'viable: challenge above 50, no purchase limit', expect: 'pass', before: { 0: risk(50, 'challenge') } },
];
