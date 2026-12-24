import type { ReferencePlan, ScriptStep } from '../../../../sim';

const route = (mode: string): ScriptStep => ({ configure: 'router', key: 'routeMode', value: mode });
const small = (i: number): ScriptStep[] => [{ build: 'gpu-small', at: [6, i === 1 ? 5 : 1], as: `s${i}` }, { connect: ['router', `s${i}`] }];
const large: ScriptStep[] = [{ build: 'gpu-serve', at: [9, 4], as: 'gpu-b' }, { connect: ['router', 'gpu-b'] }];

export const refs104: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  { name: 'intuitive: everything to the large model, one more node', expect: 'fail', before: { 1: large } },
  {
    // Fast, cheap, every dashboard green, and the hard questions are answered wrongly.
    name: 'intuitive: everything to the small model',
    expect: 'fail',
    before: { 0: [...small(1), route('all-small')], 1: small(2) },
  },
  {
    name: 'intuitive: conservative routing with one large node',
    expect: 'fail',
    before: { 0: [...small(1), route('conservative')] },
  },
  {
    name: 'viable: conservative routing, second large node for the peak',
    expect: 'pass',
    before: { 0: [...small(1), route('conservative')], 2: large },
  },
  // Before the cascade: among equally small changes the loss advice names the first, and a cascade also needs a link.
  { name: 'viable: balanced routing', expect: 'pass', before: { 0: [...small(1), route('balanced')] } },
  {
    // Quality close to conservative with one large node; hard questions wait for two models.
    name: 'viable: cascade, two small nodes',
    expect: 'pass',
    before: { 0: [...small(1), { connect: ['s1', 'gpu-a'] }, route('cascade')], 1: [...small(2), { connect: ['s2', 'gpu-a'] }] },
  },
  { name: 'viable: aggressive routing', expect: 'pass', before: { 0: [...small(1), route('aggressive')] } },
];
