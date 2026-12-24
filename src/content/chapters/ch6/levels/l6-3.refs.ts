import type { ReferencePlan, ScriptStep } from '../../../../sim';

const apps = ['app-a', 'app-b', 'app-c'];
const shards = ['shard-a', 'shard-b', 'shard-c'];

/** Search index next to the app servers, fed from every shard by CDC. */
function addIndex(tier: number): ScriptStep[] {
  const s: ScriptStep[] = [{ build: 'search-index', at: [7, 6], as: 'index' }];
  for (let i = 0; i < tier; i++) s.push({ upgrade: 'index' });
  for (const a of apps) s.push({ connect: [a, 'index'] });
  for (const sh of shards) s.push({ connect: [sh, 'index'] });
  return s;
}

export const refs63: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // More shards: every lookup now fans out to even more of them.
    name: 'intuitive: add a fourth shard',
    expect: 'fail',
    before: {
      1: [{ build: 'shard', at: [10, 6], as: 'shard-d' }, { upgrade: 'shard-d' }, { connect: ['router', 'shard-d'] }],
    },
  },
  {
    // Bigger shards: the scatter load and the slowest-shard tail are still there.
    name: 'intuitive: upgrade the shards',
    expect: 'fail',
    before: { 1: shards.map((s): ScriptStep => ({ upgrade: s })) },
  },
  {
    name: 'viable: search index fed by CDC',
    expect: 'pass',
    before: { 0: addIndex(1) },
  },
  {
    // Index added once lookups start to hurt, saving a wave of upkeep.
    name: 'viable: index added in wave 2',
    expect: 'pass',
    before: { 1: addIndex(1) },
  },
  {
    // Start with a small index, grow it once lookups take off.
    name: 'viable: small index first, upgraded in wave 2',
    expect: 'pass',
    before: { 0: addIndex(0), 1: [{ upgrade: 'index' }] },
  },
];
