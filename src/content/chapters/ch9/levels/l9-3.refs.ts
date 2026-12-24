import type { ReferencePlan, ScriptStep } from '../../../../sim';

const commit = (value: string): ScriptStep => ({ configure: 'group', key: 'commitMode', value });
const follower = (as: string, x: number, y: number): ScriptStep[] => [
  { build: 'geo-db', at: [x, y], as },
  { connect: ['leader', as] },
  { connect: ['proxy', as] },
];
/** One copy per fault domain. */
const three = [...follower('b1', 9, 1), ...follower('c1', 9, 5)];
const five = [...follower('b2', 11, 1), ...follower('c2', 11, 5)];

export const refs93: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    name: 'intuitive: two followers, asynchronous replication',
    expect: 'fail',
    before: { 0: three },
  },
  {
    // Looks safe until both followers are away: it quietly stops waiting for them.
    name: 'intuitive: semi-synchronous replication',
    expect: 'fail',
    before: { 0: [...three, commit('semi-sync')] },
  },
  {
    // Never loses an order, but takes none while any follower is away.
    name: 'intuitive: wait for every follower',
    expect: 'fail',
    before: { 0: [...three, commit('sync-all')] },
  },
  {
    name: 'viable: majority quorum, 3 copies',
    expect: 'pass',
    before: { 0: [...three, commit('quorum')] },
  },
  {
    // Same refusals, but the follower that takes over is big enough for the whole load.
    name: 'viable: majority quorum, 3 copies, bigger follower next door',
    expect: 'pass',
    before: { 0: [...three, commit('quorum')], 2: [{ upgrade: 'b1' }] },
  },
  {
    name: 'viable: majority quorum, 3 copies, 5 before the boss',
    expect: 'pass',
    before: { 0: [...three, commit('quorum')], 2: five },
  },
];
