import { LINK_MS, TICK_SEC, type Sim } from '../sim';
import type { NodeState } from '../types';
import { isCut, rttNow } from './regions';

// The replication group behind georep.ts: who is in it, what a write waits for, who leads.

/** How far a follower is behind, beyond its normal streaming lag. */
interface Follower {
  /** Committed writes it does not have because it was unreachable. */
  missing: number;
  /** Writes per second it works off once it is back (as long to catch up as it was away). */
  catchUp: number;
  /** Ticks it has been unreachable; 0 = connected. */
  awayTicks: number;
}

/** The level's replication group (sim.state.ext.georep). One group per level. */
interface RepState {
  leader: string;
  /** Tick at which a dead leader is replaced; -1 = no election running. */
  electAt: number;
  followers: Record<string, Follower>;
  /** Writes committed since the last tick, and their smoothed rate per second. */
  committed: number;
  writeRate: number;
  /** semi-sync: no follower acknowledged since this tick (-1 = one does), and whether it gave up waiting. */
  noAckSince: number;
  degraded: boolean;
  /** Event `lag-spike`. */
  spike: { from: number; sec: number; duration: number } | null;
  /** Failover controller: tick at which the leader last renewed its lease (was heard from). */
  heardTick: number;
  /** An isolated former leader that was replaced without its knowledge and still takes writes. */
  rival: { node: string; writes: number } | null;
}

export const healthy = (sim: Sim, leader: string): RepState => ({ leader, electAt: -1, followers: {}, committed: 0, writeRate: 0, noAckSince: -1, degraded: false, spike: null, heardTick: sim.state.tick, rival: null });

export type CommitMode = 'async' | 'semi-sync' | 'sync-all' | 'quorum';
export type FailoverMode = 'auto-timeout' | 'manual' | 'lease-majority';

/** Seconds semi-synchronous commit waits for a follower before it falls back to asynchronous. */
const SEMI_SYNC_TIMEOUT_SEC = 1;
/** Seconds from the leader's death to a new leader (level param `promoteSec`). */
const DEFAULT_PROMOTE_SEC = 3;
/** Seconds until an operator has confirmed that the leader is dead (level param `manualSec`). */
const DEFAULT_MANUAL_SEC = 15;
/** Seconds a vote takes once the old lease has run out. */
const ELECTION_SEC = 1;
/**
 * Heartbeats, and votes, need this many round trips to be reliable. Borrowed from etcd's advice for
 * election timeouts.
 */
const HEARTBEAT_ROUND_TRIPS = 10;
export const EPS = 1e-6;

export const params = (sim: Sim, n: NodeState | undefined) => (n ? sim.comp(n).params : undefined);
export const isDb = (sim: Sim, n: NodeState | undefined) => params(sim, n)?.geo === 'db';
/** Votes, but keeps no full copy: cannot be read or promoted. */
export const isVoter = (sim: Sim, n: NodeState | undefined) => isDb(sim, n) || params(sim, n)?.geo === 'witness';
export const stateOf = (sim: Sim) => sim.state.ext.georep as RepState | undefined;
export const secondsSince = (sim: Sim, tick: number) => (sim.state.tick - tick) * TICK_SEC;

// ------------------------------------------------------------ the group

/** The database that takes writes (possibly dead, until another one is promoted). */
export function leaderOf(sim: Sim): NodeState | undefined {
  const known = stateOf(sim)?.leader;
  return (known !== undefined ? sim.node(known) : undefined) ?? sim.state.nodes.find((n) => isDb(sim, n));
}

/** Databases and witnesses connected by replication links, leader first. Link direction does not matter. */
export function voters(sim: Sim): NodeState[] {
  const leader = leaderOf(sim);
  if (!leader) return [];
  const group = [leader];
  for (const n of group) {
    for (const l of sim.state.links) {
      const other = l.from === n.id ? sim.node(l.to) : l.to === n.id ? sim.node(l.from) : undefined;
      if (other && isVoter(sim, other) && !group.includes(other)) group.push(other);
    }
  }
  return group;
}

/** The databases of the group, leader first. */
export const members = (sim: Sim): NodeState[] => voters(sim).filter((n) => isDb(sim, n));

/** Everything that has a vote except the leader: followers and witnesses. */
export const peersOf = (sim: Sim) => voters(sim).slice(1);
export const followersOf = (sim: Sim) => members(sim).slice(1);
/** Votes needed to commit or to elect a leader. */
export const majorityOf = (voters: number) => Math.floor(voters / 2) + 1;

export function commitModeOf(sim: Sim): CommitMode {
  const panel = panelOf(sim);
  const byFailover = panel?.config.failoverMode === undefined ? undefined : panel.config.failoverMode === 'lease-majority' ? 'quorum' : 'semi-sync';
  return (panel?.config.commitMode ?? byFailover ?? sim.level.params?.commitMode ?? 'async') as CommitMode;
}

const panelOf = (sim: Sim) => sim.state.nodes.find((n) => params(sim, n)?.geo === 'group');
/** Set by a failover controller; undefined = a dead leader is simply replaced after `promoteSec`. */
export const failoverModeOf = (sim: Sim) => panelOf(sim)?.config.failoverMode as FailoverMode | undefined;
const leaseSec = (sim: Sim) => Number(panelOf(sim)?.config.leaseSec ?? 5);

/** Up, and the leader (or `to`) can reach it. */
export function connected(sim: Sim, n: NodeState, to = leaderOf(sim)!): boolean {
  return !n.down && !isCut(sim, sim.regionOf(to), sim.regionOf(n));
}

/** Connected and has every committed write: its acknowledgement counts. */
const acknowledges = (sim: Sim, n: NodeState) => connected(sim, n) && (stateOf(sim)?.followers[n.id]?.missing ?? 0) < EPS;

function spikeSec(sim: Sim, n: NodeState): number {
  const spike = stateOf(sim)?.spike;
  if (!spike) return 0;
  // Applying the same amount of changes takes a bigger replica proportionally less time.
  const def = sim.comp(n);
  const lasts = (spike.duration * def.tiers[0]!.capacity) / def.tiers[n.tier]!.capacity;
  return secondsSince(sim, spike.from) < lasts ? spike.sec : 0;
}

/** Seconds a follower's data trails the leader; 0 for the leader. */
export function geoLagSec(sim: Sim, n: NodeState): number {
  const leader = leaderOf(sim);
  if (!leader || leader === n) return 0;
  const st = stateOf(sim);
  const cap = sim.capacity(n);
  const behind = st && st.writeRate > EPS ? (st.followers[n.id]?.missing ?? 0) / st.writeRate : 0;
  return Number(params(sim, n)?.lagSec ?? 0) + rttNow(sim, sim.regionOf(leader), sim.regionOf(n)) / 2000 + (cap > 0 ? n.queued / cap : 0) + spikeSec(sim, n) + behind;
}

// ------------------------------------------------------------ commit

/** How long a write waits for acknowledgements in this mode, or why it cannot commit now. */
export function commitWait(sim: Sim): { ms: number } | { cause: string } {
  const leader = leaderOf(sim);
  const peers = peersOf(sim);
  const mode = commitModeOf(sim);
  if (!leader || peers.length === 0 || mode === 'async') return { ms: 0 };
  const acks = peers
    .filter((n) => acknowledges(sim, n))
    .map((n) => LINK_MS + rttNow(sim, sim.regionOf(leader), sim.regionOf(n)))
    .sort((a, b) => a - b);
  if (mode === 'sync-all') return acks.length < peers.length ? { cause: 'commit-blocked' } : { ms: acks.at(-1)! };
  if (mode === 'quorum') {
    const need = majorityOf(peers.length + 1) - 1; // the leader itself is one vote
    if (acks.length < need) return { cause: 'no-quorum' };
    if (leaseExpired(sim)) return { cause: 'lease-expired' };
    return { ms: acks[need - 1]! };
  }
  if (acks.length) return { ms: acks[0]! };
  const st = stateOf(sim);
  if (!st || st.degraded) return { ms: 0 };
  return { ms: Math.max(0, SEMI_SYNC_TIMEOUT_SEC - (st.noAckSince < 0 ? 0 : secondsSince(sim, st.noAckSince))) * 1000 };
}

/** Acknowledged writes that would be gone if this follower took over from a leader that just died. */
function lossIfPromoted(sim: Sim, st: RepState, n: NodeState): number {
  const mode = commitModeOf(sim);
  // Only writes nobody waited for can be in flight; others reached at least one up-to-date follower.
  const inFlight = mode === 'async' || (mode === 'semi-sync' && st.degraded) ? st.writeRate * (geoLagSec(sim, n) - (st.writeRate > EPS ? st.followers[n.id]!.missing / st.writeRate : 0)) : 0;
  return st.followers[n.id]!.missing + inFlight;
}

// ------------------------------------------------------------ failure handling

export function trackFollowers(sim: Sim, st: RepState): void {
  const leaderUp = !leaderOf(sim)!.down;
  for (const n of peersOf(sim)) {
    const f = (st.followers[n.id] ??= { missing: 0, catchUp: 0, awayTicks: 0 });
    if (!connected(sim, n)) {
      f.awayTicks++;
      f.missing += st.committed;
      continue;
    }
    if (f.awayTicks > 0) {
      f.catchUp = f.missing / (f.awayTicks * TICK_SEC);
      f.awayTicks = 0;
    }
    // Nothing to copy from while the leader is dead.
    if (leaderUp) f.missing = Math.max(0, f.missing - f.catchUp * TICK_SEC);
  }
  // Kept while the leader is dead: it is the rate the lost tail was written at.
  if (leaderUp) st.writeRate = st.writeRate * 0.95 + (st.committed / TICK_SEC) * 0.05;
  st.committed = 0;
}

export function trackSemiSync(sim: Sim, st: RepState): void {
  const followers = followersOf(sim);
  if (commitModeOf(sim) !== 'semi-sync' || followers.length === 0) return;
  if (followers.some((n) => acknowledges(sim, n))) {
    st.noAckSince = -1;
    st.degraded = false;
  } else if (st.noAckSince < 0) {
    st.noAckSince = sim.state.tick;
  } else if (!st.degraded && secondsSince(sim, st.noAckSince) >= SEMI_SYNC_TIMEOUT_SEC) {
    st.degraded = true;
    sim.timeline('replication-degraded', st.leader);
  }
}

/**
 * Replace a dead leader with the most up-to-date survivor, the closest one if several are. With `quorum`
 * a majority must be alive to vote.
 */
export function elect(sim: Sim, st: RepState): void {
  const old = leaderOf(sim)!;
  if (!old.down) {
    st.electAt = -1;
    return;
  }
  if (st.electAt < 0) st.electAt = sim.state.tick + Math.round(Number(sim.level.params?.promoteSec ?? DEFAULT_PROMOTE_SEC) / TICK_SEC);
  if (sim.state.tick < st.electAt) return;
  const alive = byDistance(sim, old).filter((n) => !n.down);
  if (alive.length === 0) return;
  if (electionStuck(sim)) return;
  replace(sim, st, mostRecent(sim, st, alive));
}

/** The leader is dead and the voters left are no majority: nobody can replace it. */
export function electionStuck(sim: Sim): boolean {
  return commitModeOf(sim) === 'quorum' && !!leaderOf(sim)?.down && peersOf(sim).filter((n) => !n.down).length < majorityOf(voters(sim).length);
}

/** The candidate that lacks the fewest writes, the first one if several do. */
const mostRecent = (sim: Sim, st: RepState, candidates: NodeState[]) =>
  candidates.map((n) => ({ n, loss: lossIfPromoted(sim, st, n) })).reduce((a, b) => (b.loss < a.loss - EPS ? b : a));

/** Hand over to `next`; acknowledged writes it lacks are lost. */
function replace(sim: Sim, st: RepState, next: { n: NodeState; loss: number }): void {
  const old = st.leader;
  // Every majority shares a voter with the one that acknowledged a write, so the new leader catches up from it.
  const loss = commitModeOf(sim) === 'quorum' ? 0 : next.loss;
  promote(sim, st, next.n);
  sim.timeline('leader-change', next.n.id, undefined, Math.round(loss));
  sim.bad(old, loss, 'data-loss');
}

function promote(sim: Sim, st: RepState, next: NodeState): void {
  delete st.followers[next.id];
  st.followers[st.leader] = { missing: 0, catchUp: 0, awayTicks: leaderOf(sim)!.down ? 1 : 0 };
  st.leader = next.id;
  st.electAt = -1;
  st.heardTick = sim.state.tick;
}

// ------------------------------------------------------------ failover controller

/** The round trip heartbeats need: to the closest follower, or to enough voters for a majority. */
function heartbeatRtt(sim: Sim, leader: NodeState): number {
  const rtts = peersOf(sim)
    .map((n) => rttNow(sim, sim.regionOf(leader), sim.regionOf(n)))
    .sort((a, b) => a - b);
  const need = failoverModeOf(sim) === 'lease-majority' ? majorityOf(rtts.length + 1) - 1 : 1;
  return rtts[Math.min(need, rtts.length) - 1] ?? 0;
}

/** Whether heartbeats that take this long still arrive in time to keep the lease. */
const leaseTooShort = (sim: Sim) => leaseSec(sim) * 1000 < HEARTBEAT_ROUND_TRIPS * heartbeatRtt(sim, leaderOf(sim)!);

/** A leader whose lease ran out stops taking writes on its own (mode lease-majority). */
function leaseExpired(sim: Sim): boolean {
  const st = stateOf(sim);
  return !!st && failoverModeOf(sim) === 'lease-majority' && secondsSince(sim, st.heardTick) >= leaseSec(sim) - EPS;
}

/**
 * Run a failover controller (panel config `failoverMode`, `leaseSec`). The hard part: from the outside a
 * leader that cannot be reached looks exactly like a dead one.
 */
export function superviseLeader(sim: Sim, st: RepState): void {
  reconcile(sim, st);
  const mode = failoverModeOf(sim)!;
  const leader = leaderOf(sim)!;
  const candidates = byDistance(sim, leader).filter((n) => !n.down);
  if (mode === 'manual') {
    // A person checks first: an isolated leader is alive, so nobody touches it.
    if (!leader.down) st.heardTick = sim.state.tick;
    else if (candidates.length && secondsSince(sim, st.heardTick) >= Number(sim.level.params?.manualSec ?? DEFAULT_MANUAL_SEC)) takeOver(sim, st, candidates);
    return;
  }
  const heard = (n: NodeState) => !leader.down && connected(sim, n);
  if (mode === 'auto-timeout') {
    if (candidates.length === 0 || (candidates.some(heard) && !leaseTooShort(sim))) st.heardTick = sim.state.tick;
    else if (secondsSince(sim, st.heardTick) >= leaseSec(sim)) takeOver(sim, st, candidates.filter((n) => !st.rival || n.id !== st.rival.node));
    return;
  }
  const all = voters(sim);
  const majority = majorityOf(all.length);
  if (!leader.down && all.filter((n) => connected(sim, n)).length >= majority && !leaseTooShort(sim)) {
    st.heardTick = sim.state.tick;
    return;
  }
  // The old lease must be over before anyone else may lead, then the vote itself takes a while.
  const vote = Math.max(ELECTION_SEC, (HEARTBEAT_ROUND_TRIPS * heartbeatRtt(sim, leader)) / 1000);
  if (secondsSince(sim, st.heardTick) < leaseSec(sim) + vote) return;
  takeOver(sim, st, candidates.filter((n) => all.filter((v) => connected(sim, v, n)).length >= majority));
}

function takeOver(sim: Sim, st: RepState, candidates: NodeState[]): void {
  if (candidates.length === 0) return;
  const old = leaderOf(sim)!;
  const next = mostRecent(sim, st, candidates);
  if (old.down || failoverModeOf(sim) !== 'auto-timeout' || connected(sim, next.n)) return replace(sim, st, next);
  // The old leader is alive on the other side of a partition: it never hears about this and carries on.
  st.rival = { node: old.id, writes: st.followers[next.n.id]?.missing ?? 0 };
  promote(sim, st, next.n);
  sim.timeline('second-leader', next.n.id);
}

/** The two leaders see each other again: the older one steps down and what it accepted is thrown away. */
function reconcile(sim: Sim, st: RepState): void {
  const old = st.rival && sim.node(st.rival.node);
  if (!st.rival || !old || !connected(sim, old)) return;
  const writes = st.rival.writes;
  st.rival = null;
  sim.timeline('writes-discarded', old.id, undefined, Math.round(writes));
  sim.bad(old.id, writes, 'split-brain');
}

/** Followers, closest to the leader first, the bigger one of equally close ones. */
export function byDistance(sim: Sim, leader: NodeState): NodeState[] {
  const rtt = (n: NodeState) => sim.rttMs(sim.regionOf(leader), sim.regionOf(n));
  return followersOf(sim).sort((a, b) => rtt(a) - rtt(b) || sim.capacity(b) - sim.capacity(a));
}
