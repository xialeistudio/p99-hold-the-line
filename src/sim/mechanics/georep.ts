import type { Mechanic } from '../mechanic';
import { TICK_SEC, type Sim } from '../sim';
import type { Batch, Label, LinkState, NodeState } from '../types';
import {
  byDistance, commitWait, connected, elect, electionStuck, EPS, failoverModeOf, followersOf, geoLagSec, healthy, isDb, isVoter, leaderOf, majorityOf, members,
  params, peersOf, secondsSince, stateOf, superviseLeader, trackFollowers, trackSemiSync, voters,
} from './geogroup';
import { addDelay, cutRegion, isCut, payTransfer, retag, rttNow } from './regions';

const opOf = (sim: Sim, b: Batch) => sim.content.traffic[b.type]?.params?.op;
/** Down until the end of the wave (plain number: state must stay JSON). */
const REST_OF_WAVE = 1e9;

function takeDown(sim: Sim, n: NodeState, sec: number | undefined): void {
  n.down = true;
  n.downSinceTick = sim.state.tick;
  n.downUntilTick = sim.state.tick + (sec === undefined ? REST_OF_WAVE : Math.round(sec / TICK_SEC));
  sim.timeline('node-down', n.id);
  sim.dropQueue(n, 'node-down');
}

// ------------------------------------------------------------ proxy

/** The databases that are closest to `from` among these links. */
function nearest(sim: Sim, from: NodeState, links: LinkState[]): LinkState[] {
  const region = sim.regionOf(from);
  const far = (l: LinkState) => {
    const to = sim.regionOf(sim.node(l.to)!);
    return isCut(sim, region, to) ? Infinity : rttNow(sim, region, to);
  };
  const best = Math.min(...links.map(far));
  return links.filter((l) => far(l) === best);
}

const staleShare = (afterSec: number, lagSec: number) => (lagSec > 0 ? Math.exp(-afterSec / lagSec) : 0);

/** Links to members of the group, without databases the health check has already taken out. */
function dbLinks(sim: Sim, node: NodeState, links: LinkState[]): LinkState[] {
  const group = new Set(members(sim).map((n) => n.id));
  return links.filter((l) => group.has(l.to));
}

function isDead(sim: Sim, proxy: NodeState, link: LinkState): boolean {
  const t = sim.node(link.to)!;
  return t.down && secondsSince(sim, t.downSinceTick) >= (sim.comp(proxy).healthCheckSec ?? Infinity);
}

/** Talk about voters instead of copies: there is a failover controller, or a witness without a copy. */
const countsVotes = (sim: Sim) => failoverModeOf(sim) !== undefined || voters(sim).length > members(sim).length;

/** Why this member of the group does not take writes, if it does not. */
function refusal(sim: Sim, node: NodeState): string | undefined {
  if (leaderOf(sim) === node || stateOf(sim)?.rival?.node === node.id) return undefined;
  // It led when the write was sent.
  return failoverModeOf(sim) === 'lease-majority' ? 'lease-expired' : 'read-only';
}

/** The leader this proxy can reach: during a split brain each side of the partition has its own. */
function reachableLeader(sim: Sim, proxy: NodeState): NodeState | undefined {
  const leader = leaderOf(sim);
  const rival = sim.node(stateOf(sim)?.rival?.node ?? '');
  return leader && rival && !connected(sim, leader, proxy) && connected(sim, rival, proxy) ? rival : leader;
}

/**
 * One replication group across regions.
 * - Databases (`params.geo: 'db'`) and witnesses ('witness': a vote without data) joined by links form the group. The first one is the leader until it
 *   dies; followers trail by `params.lagSec` + half a round trip + their own backlog. A read of the
 *   user's own write (traffic `fresh` / `freshAfterSec`) is stale with probability exp(-after / lag).
 * - A panel (`params.geo: 'group'`) or the level param `commitMode` sets what a write waits for:
 *   async | semi-sync | sync-all | quorum (see commitWait).
 * - A follower that was away misses what was committed meanwhile and needs as long again to catch up;
 *   until then it does not acknowledge writes.
 * - A dead leader is replaced after level param `promoteSec`; what the new one lacks is `data-loss`.
 * - With a failover controller (panel config `failoverMode`, `leaseSec`, see superviseLeader):
 *   auto-timeout promotes a follower that lost contact, even if the leader is only cut off. Then both
 *   take writes until they meet again, and the older leader's are discarded (`split-brain`). manual
 *   replaces a dead leader after `manualSec` and leaves an isolated one alone. lease-majority needs a
 *   majority of votes, and the old leader stops by itself when its lease runs out (`lease-expired`).
 * - A proxy (`params.geo: 'proxy'`) sends writes to the leader and reads to the closest database.
 *   Config `geoReads` handles reads of the user's own writes: local, window-pin (leader for
 *   `params.windowSec` after a write), session-token (local only once the replica has caught up; the
 *   default without the field), or leader (all reads).
 * - Events: `lag-spike` (params.sec), `replica-outage` (params.count, closest to the leader first),
 *   `leader-crash` (its region's storage
 *   fails: every copy and witness there goes down; no duration = rest of the wave), `leader-isolation` (cuts off the leader's region).
 */
export const georep: Mechanic = {
  id: 'georep',
  // stale-read, read-only and data-loss are registered by the chapter 6 mechanics.
  causes: ['commit-wait', 'commit-blocked', 'no-quorum', 'lease-expired', 'split-brain'],
  causeWeights: { 'split-brain': 20 },
  slowCauses: ['commit-wait'],
  eventKinds: ['lag-spike', 'replica-outage', 'leader-crash', 'leader-isolation'],
  timelineKinds: ['lag-spike', 'replication-degraded', 'leader-change', 'second-leader', 'writes-discarded'],
  onWaveStart(sim) {
    const leader = leaderOf(sim);
    if (!leader) return;
    sim.state.ext.georep = healthy(sim, leader.id);
  },
  onWaveEnd(sim) {
    // Whoever leads now stays leader; everything else has recovered by the next wave.
    const st = stateOf(sim);
    if (st) sim.state.ext.georep = healthy(sim, st.leader);
  },
  onEvent(sim, ev) {
    const st = stateOf(sim);
    if (!st || !this.eventKinds!.includes(ev.kind)) return false;
    const leader = leaderOf(sim)!;
    if (ev.kind === 'lag-spike') {
      st.spike = { from: sim.state.tick, sec: Number(ev.params?.sec ?? 3), duration: ev.duration ?? 10 };
      for (const n of followersOf(sim)) sim.timeline('lag-spike', n.id, undefined, st.spike.sec);
    } else if (ev.kind === 'leader-crash') {
      const zone = sim.regionOf(leader);
      for (const n of voters(sim)) if (!n.down && sim.regionOf(n) === zone) takeDown(sim, n, ev.duration);
    } else if (ev.kind === 'leader-isolation') {
      cutRegion(sim, sim.regionOf(leader) ?? '', ev.duration ?? 0);
    } else {
      const targets = byDistance(sim, leader).filter((n) => !n.down);
      for (const n of targets.slice(0, Number(ev.params?.count ?? 1))) takeDown(sim, n, ev.duration);
    }
    return true;
  },
  preTick(sim) {
    const st = stateOf(sim);
    if (!st) return;
    trackFollowers(sim, st);
    trackSemiSync(sim, st);
    if (failoverModeOf(sim)) superviseLeader(sim, st);
    else elect(sim, st);
  },
  onArrive(sim, node, b) {
    if (!isDb(sim, node) || node.down || b.meta?.accepted) return undefined;
    const cause = !members(sim).includes(node) ? 'no-route' : opOf(sim, b) === 'write' ? refusal(sim, node) : undefined;
    if (!cause) return undefined;
    sim.bad(node.id, b.count, cause, b);
    return null;
  },
  onServed(sim, node, b, stageId) {
    const p = params(sim, node);
    const op = opOf(sim, b);
    const after = Number(sim.content.traffic[b.type]?.params?.freshAfterSec ?? 0);
    const ownWrite = op === 'read' && !!sim.content.traffic[b.type]?.params?.fresh;
    if (p?.geo === 'proxy' && ownWrite && (node.config.geoReads ?? 'session-token') === 'session-token') {
      const near = nearest(sim, node, dbLinks(sim, node, sim.outLinks(node.id)).filter((l) => !isDead(sim, node, l)));
      const lag = Math.max(0, ...near.map((l) => geoLagSec(sim, sim.node(l.to)!)));
      const behind = staleShare(after, lag);
      const parts = [
        { ...b, count: b.count * behind, meta: { ...b.meta, toLeader: true } },
        { ...b, count: b.count * (1 - behind), meta: { ...b.meta, caughtUp: true } },
      ];
      return parts.filter((x) => x.count > 0);
    }
    // Everybody knows the leader is dead, and nobody can get enough votes to replace it.
    const leader = p?.geo === 'proxy' && op === 'write' ? leaderOf(sim) : undefined;
    if (leader?.down && electionStuck(sim) && secondsSince(sim, leader.downSinceTick) >= (sim.comp(node).healthCheckSec ?? Infinity)) {
      sim.bad(leader.id, b.count, 'no-quorum', b);
      return [];
    }
    if (p?.geo !== 'db' || stageId === undefined || !sim.comp(node).provides.includes(stageId)) return undefined;
    // Taken by a replica on its own during a partition, see geopartition.ts: nothing to replicate yet.
    if (b.meta?.accepted) return [{ ...b, meta: retag(b.meta, ['accepted']) }];
    if (ownWrite && !b.meta?.caughtUp) {
      const stale = b.count * staleShare(after, geoLagSec(sim, node));
      if (stale <= 0) return undefined;
      sim.bad(node.id, stale, 'stale-read', b);
      return [{ ...b, count: b.count - stale }];
    }
    const st = stateOf(sim);
    if (op !== 'write' || !st) return b.meta?.caughtUp ? [{ ...b, meta: retag(b.meta, ['caughtUp']) }] : undefined;
    if (st.rival?.node === node.id) {
      st.rival.writes += b.count;
      return undefined;
    }
    const wait = commitWait(sim);
    if ('cause' in wait) {
      sim.bad(node.id, b.count, wait.cause, b);
      return [];
    }
    st.committed += b.count;
    const home = sim.regionOf(node);
    payTransfer(sim, b.count * peersOf(sim).filter((n) => connected(sim, n) && sim.rttMs(home, sim.regionOf(n)) > 0).length);
    return wait.ms > 0 ? [addDelay(b, node.id, wait.ms, 'commit-wait')] : undefined;
  },
  filterTargets(sim, node, links, b) {
    if (params(sim, node)?.geo !== 'proxy') return undefined;
    const dbs = dbLinks(sim, node, links);
    const leader = reachableLeader(sim, node);
    // Taken from the unfiltered links: a write has nowhere else to go, even when the leader is dead.
    const toLeader = sim.outLinks(node.id).filter((l) => l.to === leader?.id);
    if (opOf(sim, b) === 'write') return toLeader;
    const mode = node.config.geoReads ?? 'session-token';
    const p = sim.content.traffic[b.type]?.params;
    const pinned = mode === 'window-pin' && !!p?.fresh && Number(p.freshAfterSec ?? 0) <= Number(params(sim, node)?.windowSec ?? 1);
    if ((mode === 'leader' || pinned || b.meta?.toLeader) && toLeader.length && !leader!.down) return toLeader;
    return dbs.length ? nearest(sim, node, dbs) : dbs;
  },
  weights(sim, node, links) {
    if (params(sim, node)?.geo !== 'proxy') return undefined;
    return links.map((l) => sim.capacity(sim.node(l.to)!));
  },
  nodeInfo(sim, node): Label | undefined {
    const wave = sim.state.phase === 'wave';
    if (params(sim, node)?.geo === 'group') {
      if (stateOf(sim)?.degraded && wave) return { key: 'ch9.info.degraded' };
      if (stateOf(sim)?.rival) return { key: 'ch9.info.split' };
      const n = voters(sim).length;
      return { key: countsVotes(sim) ? 'ch9.info.voters' : 'ch9.info.group', params: { n } };
    }
    if (!isVoter(sim, node)) return undefined;
    if (!voters(sim).includes(node)) return { key: 'ch9.info.detached' };
    if (!isDb(sim, node)) return { key: 'ch9.info.witness' };
    const util = Math.round((node.arrivalRate / Math.max(EPS, sim.capacity(node))) * 100);
    const rival = stateOf(sim)?.rival;
    if (rival && (rival.node === node.id || leaderOf(sim) === node)) return { key: 'ch9.info.two-leaders', params: { util } };
    if (leaderOf(sim) === node) return wave ? { key: 'ch9.info.leader-load', params: { util } } : { key: 'ch9.info.leader' };
    const lag = geoLagSec(sim, node).toFixed(1);
    return wave ? { key: 'ch9.info.follower-load', params: { util, lag } } : { key: 'ch9.info.follower', params: { lag } };
  },
  inspect(sim, node): Label[] | undefined {
    const group = voters(sim);
    if (params(sim, node)?.geo === 'group') {
      const n = group.length;
      const wait = commitWait(sim);
      if (failoverModeOf(sim) === 'lease-majority' && n - majorityOf(n) === 0) return [{ key: 'ch9.inspect.no-spare', params: { n, majority: majorityOf(n) } }];
      return [
        { key: countsVotes(sim) ? 'ch9.inspect.voters' : 'ch9.inspect.group', params: { n, majority: majorityOf(n), spare: n - majorityOf(n) } },
        'ms' in wait ? { key: 'ch9.inspect.commit', params: { ms: Math.round(wait.ms) } } : { key: 'ch9.inspect.commit-stopped' },
      ];
    }
    if (!isVoter(sim, node)) return undefined;
    if (!group.includes(node)) return [{ key: 'ch9.inspect.detached' }];
    if (!isDb(sim, node)) return [{ key: 'ch9.inspect.witness' }];
    if (leaderOf(sim) === node) return [{ key: 'ch9.inspect.leader' }];
    return [{ key: 'ch9.inspect.follower', params: { lag: geoLagSec(sim, node).toFixed(2) } }];
  },
  linkInfo(sim, link) {
    const [a, b] = [sim.node(link.from), sim.node(link.to)];
    if (!isVoter(sim, a) || !isVoter(sim, b) || isCut(sim, sim.regionOf(a!), sim.regionOf(b!))) return undefined;
    const st = stateOf(sim);
    if (st?.degraded && sim.state.phase === 'wave') return { label: { key: 'ch9.link.degraded' } };
    return { label: { key: 'ch9.link.replication' } }; // the lag is shown on the follower
  },
};
