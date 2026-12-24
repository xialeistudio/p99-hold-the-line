import type { ReferencePlan, ScriptStep } from '../../../../sim';

/** Three app servers behind a load balancer, linked to the database and the search service. */
const core: ScriptStep[] = [
  { build: 'lb', at: [7, 3], as: 'lb' },
  { configure: 'lb', key: 'policy', value: 'weighted' },
  ...(['a', 'b', 'c'] as const).flatMap((s, i): ScriptStep[] => [
    { build: 'server', at: [9, 1 + i * 2], as: s },
    { upgrade: s },
    { connect: ['lb', s] },
    { connect: [s, 'db'] },
    { connect: [s, 'search'] },
  ]),
];
const chain = (...ids: string[]): ScriptStep[] => ids.slice(1).map((id, i) => ({ connect: [ids[i]!, id] }));
const grow: ScriptStep[] = [{ upgrade: 'b' }, { upgrade: 'c' }];
const shield: ScriptStep = { build: 'edge-shield', at: [1, 3], as: 'shield' };
const gate: ScriptStep[] = [
  { build: 'risk-gate', at: [3, 3], as: 'gate' },
  { configure: 'gate', key: 'riskAction', value: 'challenge' },
];
const limiter = (limit: number): ScriptStep[] => [
  { build: 'limiter', at: [5, 3], as: 'limiter' },
  { configure: 'limiter', key: 'limitQps', value: limit },
  { configure: 'limiter', key: 'priority', value: true },
];
const addShield: ScriptStep[] = [{ disconnect: ['internet', 'lb'] }, shield, ...chain('internet', 'shield', 'lb')];
const search: ScriptStep = { upgrade: 'search' };

export const refs85: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  { name: 'intuitive: scale out and hope', expect: 'fail', before: { 0: [...core, ...chain('internet', 'lb')], 1: [search] } },
  { name: 'intuitive: edge scrubbing only', expect: 'fail', before: { 0: [...core, ...chain('internet', 'lb')], 1: addShield, 2: [search] } },
  // The right filter in the wrong place: the flood fills it.
  { name: 'intuitive: risk gate facing the Internet', expect: 'fail', before: { 0: [...core, ...chain('internet', 'lb')], 1: [{ disconnect: ['internet', 'lb'] }, ...gate, ...chain('internet', 'gate', 'lb')], 2: [search, { upgrade: 'a' }], 3: grow } },
  {
    name: 'viable: edge scrubbing, risk gate, rate limit',
    expect: 'pass',
    before: {
      0: [...core, ...chain('internet', 'lb')],
      1: addShield,
      2: [search, { upgrade: 'a' }, { disconnect: ['shield', 'lb'] }, ...gate, ...chain('shield', 'gate', 'lb')],
      3: [{ disconnect: ['gate', 'lb'] }, ...limiter(800), ...chain('gate', 'limiter', 'lb'), { upgrade: 'b' }],
    },
  },
  {
    name: 'viable: edge scrubbing + risk gate',
    expect: 'pass',
    before: {
      0: [...core, ...chain('internet', 'lb')],
      1: addShield,
      2: [search, { upgrade: 'a' }, { disconnect: ['shield', 'lb'] }, ...gate, ...chain('shield', 'gate', 'lb')],
      3: grow,
    },
  },
  {
    name: 'viable: edge scrubbing + rate limit, orders first',
    expect: 'pass',
    before: {
      0: [...core, ...chain('internet', 'lb')],
      1: addShield,
      2: [search, { upgrade: 'a' }, { disconnect: ['shield', 'lb'] }, ...limiter(650), ...chain('shield', 'limiter', 'lb')],
      3: grow,
    },
  },
];
