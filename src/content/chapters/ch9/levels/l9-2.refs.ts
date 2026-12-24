import type { ReferencePlan, ScriptStep } from '../../../../sim';

const reads = (value: string): ScriptStep => ({ configure: 'proxy', key: 'geoReads', value });
/** A follower next to the overseas app servers. */
const localReplica: ScriptStep[] = [
  { build: 'geo-db', at: [6, 1], as: 'near' },
  { connect: ['leader', 'near'] },
  { connect: ['proxy', 'near'] },
];

/** The session token comes first: the loss advice prefers earlier references among equal results. */
export const refs92: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // The data is close now, but every read still goes home.
    name: 'intuitive: local replica, reads still go to the leader',
    expect: 'fail',
    before: { 0: localReplica },
  },
  {
    // Fast and wrong: confirmation pages miss the order that was just placed.
    name: 'intuitive: every read from the local replica',
    expect: 'fail',
    before: { 0: [...localReplica, reads('local')] },
  },
  {
    name: 'viable: local replica, session token',
    expect: 'pass',
    before: { 0: [...localReplica, reads('session-token')] },
  },
  {
    // A bigger replica works off the bulk update sooner, so fewer reads have to cross.
    name: 'viable: bigger local replica, session token',
    expect: 'pass',
    before: { 0: [...localReplica, reads('session-token')], 2: [{ upgrade: 'near' }] },
  },
  {
    // Right as long as the lag stays under the window.
    name: 'viable: local replica, leader for 1 s after a write',
    expect: 'pass',
    before: { 0: [...localReplica, reads('window-pin')] },
  },
];
