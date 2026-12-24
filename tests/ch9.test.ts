import { describe, expect, it } from 'vitest';
import { content as game, levels, references } from '../src/content';
import { runPlan, Sim, type ContentDB, type LevelDef, type Scalar, type TrafficStream, type WaveEvent } from '../src/sim';
import { autoscaleState } from '../src/sim';
import { commitWait, geoLagSec, leaderOf, members, stateOf, voters } from '../src/sim/mechanics/geogroup';
import { isCut, rttNow } from '../src/sim/mechanics/regions';

// Unit tests for the chapter 9 mechanics (src/sim/mechanics: regions, geopop, georep), on small
// purpose-built levels that use the chapter's real components and traffic.

const REGIONS: LevelDef['regions'] = [
  { id: 'a', nameKey: 'a', x: 0, y: 0, w: 6, h: 6 },
  { id: 'b', nameKey: 'b', x: 6, y: 0, w: 6, h: 6 },
  { id: 'c', nameKey: 'c', x: 0, y: 6, w: 12, h: 6 },
];
/** First cell of each region; nodes are laid out from there. */
const ORIGIN: Record<string, [number, number]> = { a: [0, 0], b: [6, 0], c: [0, 6] };

const content: ContentDB = {
  ...game,
  components: { ...game.components, dns: { ...game.components['lb']!, id: 'dns', healthCheckSec: 3, config: [], params: { global: true, nearest: 1 } } },
};

interface Setup {
  /** id -> component@region, or component@region:tier. The first `users` nodes are sources. */
  nodes: Record<string, string>;
  links: Array<[string, string]>;
  rate: Array<[type: string, from: string, qps: number]>;
  config?: Record<string, Record<string, Scalar>>;
  events?: WaveEvent[];
  duration?: number;
  params?: Record<string, Scalar>;
  sloMs?: number;
}

function build(s: Setup): Sim {
  const used: Record<string, number> = {};
  const placed = Object.entries(s.nodes).map(([id, spec]) => {
    const [component, rest] = spec.split('@') as [string, string];
    const [region, tier] = rest.split(':') as [string, string | undefined];
    const i = (used[region] = (used[region] ?? -1) + 1);
    const [x, y] = ORIGIN[region]!;
    return { id, component, x: x + (i % 6), y: y + Math.floor(i / 6), tier: Number(tier ?? 0), ...(s.config?.[id] ? { config: s.config[id] } : {}) };
  });
  const level: LevelDef = {
    id: 'T', codeKey: '', subtitleKey: '', briefKey: '', grid: { w: 12, h: 12 }, startMoney: 1e6,
    regions: REGIONS, rtt: [['a', 'b', 2], ['a', 'c', 40], ['b', 'c', 40]],
    slo: { target: 0.0001, latencyMs: s.sloMs ?? 1000 }, params: s.params ?? {},
    sources: placed.filter((p) => p.component === 'geo-users'),
    prebuilt: placed.filter((p) => p.component !== 'geo-users'),
    prelinks: s.links, unlocked: [],
    waves: [{ duration: s.duration ?? 10, traffic: s.rate.map(([type, from, qps]): TrafficStream => ({ type, from, rate: [[0, qps]] })), events: s.events ?? [] }],
  };
  const sim = new Sim(level, content, 1);
  // Only what is counted matters here, not winning.
  sim.state.budget = 1e9;
  return sim;
}

function run(sim: Sim, onTick?: (sim: Sim) => void) {
  sim.command({ kind: 'start-wave' });
  while (sim.state.phase === 'wave') {
    sim.step();
    onTick?.(sim);
  }
  const report = sim.state.reports[0]!;
  return { sim, report, bad: (cause: string) => report.badBy.filter((b) => b.cause === cause).reduce((a, b) => a + b.count, 0) };
}

const at = (sec: number, sim: Sim) => sim.state.waveTick === Math.round(sec * 10);

describe('regions: what distance costs', () => {
  const direct = (over: Partial<Setup> = {}): Setup => ({ nodes: { users: 'geo-users@c', app: 'server@a' }, links: [['users', 'app']], rate: [['geo-api', 'users', 10]], ...over });

  it('a request pays the round trip once, a new connection three times', () => {
    const warm = run(build(direct()));
    expect(warm.report.p50Ms).toBeGreaterThan(40);
    expect(warm.report.p50Ms).toBeLessThan(80);
    // 30% of 100 requests need 3 x 40 ms + 20 ms.
    const { bad } = run(build(direct({ params: { newConnShare: 0.3 }, sloMs: 100 })));
    expect(bad('cross-region')).toBeCloseTo(30, 0);
  });

  it('a request inside its region is unaffected', () => {
    const { report } = run(build(direct({ nodes: { users: 'geo-users@a', app: 'server@a' }, params: { newConnShare: 0.3, wanPrice: 1 } })));
    expect(report.p99Ms).toBeLessThan(40);
    expect(report.upkeep).toBeLessThan(15);
  });

  it('serial database queries multiply the round trip', () => {
    const setup = (type: string): Setup => ({ nodes: { users: 'geo-users@c', app: 'server@c', db: 'geo-db@a' }, links: [['users', 'app'], ['app', 'db']], rate: [[type, 'users', 10]], sloMs: 100 });
    expect(run(build(setup('geo-view'))).bad('cross-region')).toBeLessThan(1);
    expect(run(build(setup('geo-browse'))).bad('cross-region')).toBeGreaterThan(95);
  });

  it('charges for every request that crosses', () => {
    const cost = (wanPrice: number) => run(build(direct({ params: { wanPrice } }))).report.upkeep;
    expect(cost(0.1) - cost(0)).toBeCloseTo(10, 1);
  });

  it('wan-jitter multiplies the round trip while it lasts', () => {
    const seen: number[] = [];
    run(build(direct({ events: [{ kind: 'wan-jitter', at: 2, duration: 3, params: { factor: 5 } }] })), (sim) => {
      if ([1, 3, 6].some((t) => at(t, sim))) seen.push(rttNow(sim, 'a', 'c'));
    });
    expect(seen).toEqual([40, 200, 40]);
  });

  it('a partition refuses requests over the cut and heals', () => {
    const { bad, report } = run(build(direct({ events: [{ kind: 'region-partition', at: 2, duration: 3, params: { region: 'c' } }] })), (sim) => {
      if (at(3, sim)) {
        expect([isCut(sim, 'a', 'c'), isCut(sim, 'b', 'c'), isCut(sim, 'a', 'b')]).toEqual([true, true, false]);
        expect(sim.linkInfo(sim.state.links[0]!)?.broken).toBe(true);
      }
    });
    expect(bad('partition-reject')).toBeCloseTo(30, 0);
    expect(report.timeline.map((e) => e.kind)).toEqual(expect.arrayContaining(['partition-start', 'partition-heal']));
  });

  it('a region outage takes down its nodes; a global traffic manager moves users to the next region', () => {
    const { sim, bad } = run(
      build({
        nodes: { users: 'geo-users@a', dns: 'dns@a', near: 'server@a', far: 'server@c' },
        links: [['users', 'dns'], ['dns', 'near'], ['dns', 'far']],
        rate: [['geo-api', 'users', 20]],
        params: { newConnShare: 0.3 },
        events: [{ kind: 'region-outage', at: 3, duration: 5, params: { region: 'a' } }],
      }),
    );
    // Only the 3 s until the health check notices are lost (the traffic manager itself is not in a region).
    expect(bad('node-down')).toBeGreaterThan(50);
    expect(bad('node-down')).toBeLessThan(70);
    expect(sim.node('far')!.served).toBeGreaterThan(30);
    expect(sim.node('far')!.served).toBeLessThan(60);
  });
});

describe('point of presence', () => {
  const setup = (popMode: string, type: string, extra: Partial<Setup> = {}): Setup => ({
    nodes: { users: 'geo-users@c', pop: 'geo-pop@c', app: 'server@a' },
    links: [['users', 'pop'], ['pop', 'app']],
    rate: [[type, 'users', 20]],
    config: { pop: { popMode } },
    params: { newConnShare: 0.3 },
    sloMs: 100,
    ...extra,
  });

  it('answers static files from its cache in both modes', () => {
    for (const mode of ['static-only', 'full-site']) expect(run(build(setup(mode, 'geo-static'))).sim.node('app')!.served).toBeCloseTo(10, 0);
  });

  it('only full-site ends the connection of dynamic requests at the edge', () => {
    expect(run(build(setup('static-only', 'geo-api'))).bad('cross-region')).toBeCloseTo(60, 0);
    expect(run(build(setup('full-site', 'geo-api'))).bad('cross-region')).toBeLessThan(1);
  });

  it('prefers a service in its own region and falls back to the origin', () => {
    const { sim } = run(
      build(
        setup('static-only', 'geo-api', {
          nodes: { users: 'geo-users@c', pop: 'geo-pop@c', app: 'server@a', local: 'server@c' },
          links: [['users', 'pop'], ['pop', 'app'], ['pop', 'local']],
          events: [{ kind: 'node-down', at: 5, duration: 3 }],
        }),
      ),
    );
    expect(sim.node('local')!.served).toBeGreaterThan(120);
    expect(sim.node('app')!.served).toBeGreaterThan(50);
    expect(sim.node('app')!.served).toBeLessThan(70);
  });
});

describe('replication lag and reads of your own writes', () => {
  /** Users, app and proxy in region c, 40 ms from the leader in a, with a follower next to them. */
  const setup = (geoReads: string, type: string, extra: Partial<Setup> = {}): Setup => ({
    nodes: { users: 'geo-users@c', app: 'server@c:1', proxy: 'geo-proxy@c', leader: 'geo-db@a', near: 'geo-db@c' },
    links: [['users', 'app'], ['app', 'proxy'], ['proxy', 'leader'], ['proxy', 'near'], ['leader', 'near']],
    rate: [[type, 'users', 50]],
    config: { proxy: { geoReads } },
    ...extra,
  });

  it('writes go to the leader, plain reads to the closest copy', () => {
    const { sim, bad } = run(build(setup('local', 'geo-order', { rate: [['geo-order', 'users', 20], ['geo-view', 'users', 50]] })));
    expect(sim.node('leader')!.served).toBeCloseTo(200, 0);
    expect(sim.node('near')!.served).toBeCloseTo(500, 0);
    expect(bad('read-only') + bad('stale-read')).toBe(0);
  });

  it('a follower lags by its base lag plus half a round trip; the leader does not lag', () => {
    const sim = build(setup('local', 'geo-view'));
    expect(geoLagSec(sim, sim.node('near')!)).toBeCloseTo(0.32);
    expect(geoLagSec(sim, sim.node('leader')!)).toBe(0);
  });

  it('local reads right after a write are stale, the later they come the less', () => {
    // exp(-0.2 / 0.32) = 54% and exp(-2 / 0.32) = 0.2% of 500 requests, plus a little for the queue.
    const { bad } = run(build(setup('local', 'geo-confirm')));
    expect(bad('stale-read')).toBeGreaterThan(260);
    expect(bad('stale-read')).toBeLessThan(290);
    expect(run(build(setup('local', 'geo-my-orders'))).bad('stale-read')).toBeLessThan(3);
  });

  it('window-pin holds only while the lag stays under the window; session-token always', () => {
    const spike = (mode: string, type: string) => run(build(setup(mode, type, { events: [{ kind: 'lag-spike', at: 1, duration: 60, params: { sec: 3 } }] })));
    expect(spike('window-pin', 'geo-confirm').bad('stale-read')).toBe(0);
    expect(spike('window-pin', 'geo-my-orders').bad('stale-read')).toBeGreaterThan(200);
    const token = spike('session-token', 'geo-my-orders');
    expect(token.bad('stale-read')).toBe(0);
    // The share the follower has not caught up with reads the leader instead.
    expect(token.sim.node('leader')!.served).toBeGreaterThan(200);
    expect(token.sim.node('near')!.served).toBeGreaterThan(200);
  });

  it('a bigger follower works off a lag spike sooner', () => {
    const lagAt = (tier: number) => {
      let lag = 0;
      const s = setup('local', 'geo-view', { events: [{ kind: 'lag-spike', at: 1, duration: 6, params: { sec: 3 } }] });
      s.nodes.near = `geo-db@c:${tier}`;
      run(build(s), (sim) => {
        if (at(6, sim)) lag = geoLagSec(sim, sim.node('near')!);
      });
      return lag;
    };
    expect(lagAt(0)).toBeGreaterThan(3);
    expect(lagAt(1)).toBeLessThan(1);
  });

  it('a database without a replication link is not in the group and gets no traffic', () => {
    const s = setup('local', 'geo-view');
    s.links.pop();
    const { sim } = run(build(s));
    expect(members(sim).map((n) => n.id)).toEqual(['leader']);
    expect(sim.node('near')!.served).toBe(0);
    expect(sim.nodeInfo(sim.node('near')!)?.key).toBe('ch9.info.detached');
  });
});

describe('commit modes under failures', () => {
  /** Leader in a with `followers` in b, b, c, c (2 and 40 ms away), 100 writes per second. */
  const setup = (commitMode: string, followers: number, events: WaveEvent[], duration = 20): Setup => {
    const ids = ['b1', 'c1', 'b2', 'c2'].slice(0, followers);
    return {
      nodes: { users: 'geo-users@a', app: 'server@a:2', proxy: 'geo-proxy-basic@a', leader: 'geo-db@a:1', group: 'geo-group@a', ...Object.fromEntries(ids.map((id) => [id, `geo-db@${id[0]}:1`])) },
      links: [['users', 'app'], ['app', 'proxy'], ['proxy', 'leader'], ...ids.flatMap((id): Array<[string, string]> => [['leader', id], ['proxy', id]])],
      rate: [['geo-order', 'users', 100]],
      config: { group: { commitMode } },
      events,
      duration,
      sloMs: 300,
    };
  };
  const away = (count: number, at = 5, duration = 5): WaveEvent => ({ kind: 'replica-outage', at, duration, params: { count } });
  const crash = (at: number): WaveEvent => ({ kind: 'leader-crash', at });
  const wait = (mode: string, followers: number) => commitWait(build(setup(mode, followers, [])));

  it('a write waits for the acknowledgement its mode needs', () => {
    expect(wait('async', 2)).toEqual({ ms: 0 });
    expect(wait('semi-sync', 2)).toEqual({ ms: 2.5 });
    expect(wait('sync-all', 2)).toEqual({ ms: 40.5 });
    // Majority of 3 = leader + closest; of 5 (2, 2, 40, 40) = leader + two closest; of 4 = the same two.
    expect(wait('quorum', 2)).toEqual({ ms: 2.5 });
    expect(wait('quorum', 4)).toEqual({ ms: 2.5 });
    expect(wait('quorum', 3)).toEqual({ ms: 2.5 });
    expect(wait('quorum', 0)).toEqual({ ms: 0 });
  });

  it('the wait is blamed on the commit, not on a queue', () => {
    const s = setup('sync-all', 2, []);
    s.sloMs = 90;
    const { report } = run(build(s));
    expect(report.badBy[0]).toMatchObject({ cause: 'commit-wait', node: 'leader' });
  });

  it('one follower away: only sync-all stops', () => {
    const bad = (mode: string) => run(build(setup(mode, 2, [away(1)]))).report.bad;
    for (const mode of ['async', 'semi-sync', 'quorum']) expect(bad(mode), mode).toBeLessThan(1);
    expect(run(build(setup('sync-all', 2, [away(1)]))).bad('commit-blocked')).toBeCloseTo(500, -1);
  });

  it('two followers away: 3 copies refuse writes, 5 keep going, 4 are no better than 3', () => {
    const refused = (followers: number) => run(build(setup('quorum', followers, [away(2)]))).bad('no-quorum');
    expect(refused(2)).toBeCloseTo(500, -1);
    expect(refused(3)).toBeGreaterThan(450);
    expect(refused(4)).toBe(0);
  });

  it('semi-sync waits 1 s, then degrades to async until a follower has caught up', () => {
    const degraded: Record<number, boolean> = {};
    const { report, bad } = run(build(setup('semi-sync', 2, [away(2)])), (sim) => {
      for (const t of [5.5, 7, 12, 16]) if (at(t, sim)) degraded[t] = sim.nodeInfo(sim.node('group')!)?.key === 'ch9.info.degraded';
    });
    // Away from 5 s to 10 s, so catching up until 15 s.
    expect(degraded).toEqual({ 5.5: false, 7: true, 12: true, 16: false });
    expect(report.timeline.some((e) => e.kind === 'replication-degraded')).toBe(true);
    expect(bad('commit-wait')).toBeGreaterThan(50);
    expect(bad('commit-wait')).toBeLessThan(100);
  });

  it('leader crash: async loses the replication lag, the other modes nothing', () => {
    const lost = (mode: string) => run(build(setup(mode, 2, [crash(10)]))).bad('data-loss');
    expect(lost('async')).toBeGreaterThan(25); // 100/s x 0.3 s
    expect(lost('async')).toBeLessThan(40);
    for (const mode of ['semi-sync', 'sync-all', 'quorum']) expect(lost(mode), mode).toBe(0);
  });

  it('leader crash while the followers catch up: semi-sync has silently lost its guarantee, quorum has not', () => {
    const events = [away(2), crash(12)];
    // Missing 5 s x 100, 2 s of it made up.
    expect(run(build(setup('semi-sync', 2, events))).bad('data-loss')).toBeCloseTo(300, -2);
    expect(run(build(setup('quorum', 2, events))).bad('data-loss')).toBe(0);
    expect(run(build(setup('quorum', 4, events))).bad('data-loss')).toBe(0);
  });

  it('a follower takes over 3 s after the crash and there is never a second writable leader', () => {
    const { sim } = run(build(setup('quorum', 2, [crash(5)])), (s) => {
      if (at(7.9, s)) expect(leaderOf(s)!.id).toBe('leader');
      if (at(8.2, s)) expect(leaderOf(s)!.id).toBe('b1');
    });
    expect(sim.node('b1')!.served).toBeGreaterThan(1000);
    expect(sim.node('c1')!.served).toBe(0);
  });

  it('without a surviving majority no leader is elected; without followers there is nobody to elect', () => {
    const events = [away(1, 4, 30), crash(5)];
    const stuck = run(build(setup('quorum', 2, events, 15)));
    expect(leaderOf(stuck.sim)!.id).toBe('leader');
    expect(stuck.bad('data-loss')).toBe(0);
    expect(leaderOf(run(build(setup('async', 0, [crash(5)], 10))).sim)!.id).toBe('leader');
  });

  it('the crash takes every copy in the region of the leader with it', () => {
    const s = setup('quorum', 2, [crash(5)]);
    s.nodes.b1 = 'geo-db@a:1';
    const { sim } = run(build(s));
    expect(leaderOf(sim)!.id).toBe('leader'); // one of three voters left
  });

  it('a crashed leader that comes back rejoins as a follower', () => {
    const { sim } = run(build(setup('quorum', 2, [{ kind: 'leader-crash', at: 5, duration: 6 }])));
    expect(leaderOf(sim)!.id).toBe('b1');
    expect(sim.state.reports[0]!.timeline.filter((e) => e.kind === 'leader-change')).toHaveLength(1);
  });
});

describe('writes during a partition', () => {
  /** Leader in a, a complete overseas side in c that is cut off from 3 s to 8 s. */
  const setup = (cart: string, checkout: string, extra: Partial<Setup> = {}): Setup => ({
    nodes: { users: 'geo-users@c', app: 'server@c:2', proxy: 'geo-proxy-cap@c', leader: 'geo-db@a:1', near: 'geo-db@c', queue: 'geo-pending@c' },
    links: [['users', 'app'], ['app', 'proxy'], ['proxy', 'leader'], ['proxy', 'near'], ['proxy', 'queue'], ['leader', 'near']],
    rate: [['geo-cart', 'users', 40], ['geo-checkout', 'users', 20], ['geo-view', 'users', 50]],
    config: { proxy: { partitionCart: cart, partitionCheckout: checkout } },
    events: [{ kind: 'region-partition', at: 3, duration: 5, params: { region: 'c' } }],
    duration: 15,
    ...extra,
  });

  it('reject refuses writes and keeps serving local reads', () => {
    const { bad, sim } = run(build(setup('reject', 'reject')));
    expect(bad('partition-reject')).toBeCloseTo(300, -1);
    expect(sim.node('near')!.served).toBeCloseTo(750, -1);
  });

  it('accept merges carts for free, but orders clash when the network heals and not before', () => {
    let during = -1;
    const { bad, report } = run(build(setup('accept', 'accept')), (sim) => {
      if (at(7.5, sim)) during = sim.state.budgetUsed;
    });
    expect(during).toBeLessThan(1);
    expect(bad('partition-reject')).toBe(0);
    expect(bad('write-conflict')).toBeCloseTo(10, 0); // 10% of 5 s x 20
    expect(report.timeline.find((e) => e.kind === 'writes-merged')!.t).toBeGreaterThan(7.9);
  });

  it('pending answers right away and cancels a few orders later; a queued cart is not visible', () => {
    const { bad, sim } = run(build(setup('pending', 'pending')));
    expect(bad('late-cancel')).toBeCloseTo(10, 0);
    expect(bad('cart-deferred')).toBeCloseTo(200, -1);
    expect(bad('partition-reject')).toBe(0);
    expect(sim.node('queue')!.served).toBeCloseTo(300, -1);
  });

  it('a queue on the other side of the cut is out of reach: refused once, not cancelled as well', () => {
    const s = setup('accept', 'pending');
    s.nodes.queue = 'geo-pending@a';
    const sim = build(s);
    expect(sim.inspect(sim.node('proxy')!).map((l) => l.key)).toContain('ch9.inspect.no-pending');
    const r = run(sim);
    expect(r.bad('partition-reject')).toBeCloseTo(100, 0);
    expect(r.bad('late-cancel')).toBe(0);
  });

  it('pending without a linked queue is a refusal', () => {
    const s = setup('accept', 'pending');
    s.links = s.links.filter(([, to]) => to !== 'queue');
    const sim = build(s);
    expect(sim.inspect(sim.node('proxy')!).map((l) => l.key)).toContain('ch9.inspect.no-pending');
    expect(run(sim).bad('partition-reject')).toBeCloseTo(100, 0);
  });
});

describe('failover controller', () => {
  /** Users and app in every region; leader in a, follower in b, optionally a witness in c. 90 writes/s. */
  const setup = (failoverMode: string, leaseSec: number, witness: boolean, events: WaveEvent[], duration = 40): Setup => ({
    nodes: {
      ...Object.fromEntries(['a', 'b', 'c'].flatMap((r) => [[`users-${r}`, `geo-users@${r}`], [`app-${r}`, `server@${r}:1`], [`proxy-${r}`, `geo-proxy-basic@${r}`]])),
      leader: 'geo-db@a:1',
      follower: 'geo-db@b:1',
      control: 'geo-group-ha@a',
      ...(witness ? { witness: 'geo-witness@c' } : {}),
    },
    links: [
      ...['a', 'b', 'c'].flatMap((r): Array<[string, string]> => [[`users-${r}`, `app-${r}`], [`app-${r}`, `proxy-${r}`], [`proxy-${r}`, 'leader'], [`proxy-${r}`, 'follower']]),
      ['leader', 'follower'],
      ...(witness ? [['leader', 'witness'] as [string, string]] : []),
    ],
    rate: ['a', 'b', 'c'].map((r) => ['geo-order', `users-${r}`, 30]),
    config: { control: { failoverMode, leaseSec } },
    events,
    duration,
  });
  const isolate: WaveEvent = { kind: 'leader-isolation', at: 5, duration: 20 };
  const crash: WaveEvent = { kind: 'leader-crash', at: 5, duration: 25 };
  const jitter: WaveEvent = { kind: 'wan-jitter', at: 5, duration: 20, params: { factor: 60 } };
  const kinds = (r: ReturnType<typeof run>, kind: string) => r.report.timeline.filter((e) => e.kind === kind);

  it('a witness votes and acknowledges, but is no database', () => {
    const sim = build(setup('lease-majority', 5, true, []));
    expect(voters(sim).map((n) => n.id)).toEqual(['leader', 'follower', 'witness']);
    expect(members(sim).map((n) => n.id)).toEqual(['leader', 'follower']);
    const r = run(sim);
    expect(sim.node('witness')!.served).toBe(0);
    expect(r.report.bad).toBeLessThan(1);
  });

  it('auto-timeout replaces a dead leader within the timeout and loses nothing', () => {
    const r = run(build(setup('auto-timeout', 5, false, [crash])));
    expect(leaderOf(r.sim)!.id).toBe('follower');
    expect(r.bad('split-brain') + r.bad('data-loss')).toBe(0);
    expect(r.bad('node-down')).toBeCloseTo(450, -2);
  });

  it('auto-timeout on an isolated leader: two leaders, and the older one loses its writes', () => {
    let both = false;
    const r = run(build(setup('auto-timeout', 5, false, [isolate])), (sim) => {
      if (at(15, sim)) both = ['leader', 'follower'].every((id) => sim.nodeInfo(sim.node(id)!)?.key === 'ch9.info.two-leaders');
    });
    expect(both).toBe(true);
    // Zone a alone, for the whole 20 s: nobody else had the writes from before the takeover either.
    expect(r.bad('split-brain')).toBeCloseTo(600, -2);
    expect(kinds(r, 'writes-discarded')).toHaveLength(1);
  });

  it('manual failover replaces a dead leader late and leaves an isolated one alone', () => {
    const dead = run(build(setup('manual', 5, false, [crash])));
    expect(kinds(dead, 'leader-change')[0]!.t).toBeCloseTo(20, 0);
    const alive = run(build(setup('manual', 5, false, [isolate])));
    expect(leaderOf(alive.sim)!.id).toBe('leader');
    expect(alive.bad('split-brain')).toBe(0);
    expect(alive.bad('partition-reject')).toBeCloseTo(1200, -2);
  });

  it('two voters cannot elect anybody', () => {
    const dead = run(build(setup('lease-majority', 5, false, [crash])));
    expect(leaderOf(dead.sim)!.id).toBe('leader');
    expect(dead.bad('no-quorum')).toBeGreaterThan(2000);
    const cut = run(build(setup('lease-majority', 5, false, [isolate])));
    expect(leaderOf(cut.sim)!.id).toBe('leader');
    expect(cut.bad('no-quorum') + cut.bad('partition-reject')).toBeGreaterThan(1700);
  });

  it('lease-majority: one second after the lease, and never two writable leaders at any tick', () => {
    for (const event of [crash, isolate, jitter]) {
      for (const lease of [1, 3, 5]) {
        const good: number[] = [];
        const r = run(build(setup('lease-majority', lease, true, [event])), (sim) => {
          expect(stateOf(sim)?.rival ?? null).toBeNull();
          if (at(5.8, sim) || at(5.8 + lease, sim)) good.push(sim.state.stats.good);
        });
        // The leader that was cut off commits nothing while the others wait for its lease to run out.
        if (event === isolate) expect(good[1]! - good[0]!).toBeLessThan(1);
        expect(r.bad('split-brain') + r.bad('data-loss')).toBe(0);
        if (event !== jitter) expect(kinds(r, 'leader-change')[0]!.t).toBeCloseTo(5 + lease + 1, 0);
      }
    }
  });

  it('a lease shorter than 10 round trips is lost during jitter, a longer one is not', () => {
    const mild: WaveEvent = { kind: 'wan-jitter', at: 5, duration: 20, params: { factor: 6 } }; // 240 ms
    // The leader is 40 ms away from both other voters.
    const spread = (lease: number): Setup => {
      const s = setup('lease-majority', lease, true, [mild]);
      return { ...s, nodes: { ...s.nodes, leader: 'geo-db@c:1', witness: 'geo-witness@a', follower: 'geo-db@b:1' }, params: {} };
    };
    const short = run(build(spread(2)));
    // It moves once, to the pair of voters that are 2 ms apart, and stays there.
    expect(kinds(short, 'leader-change')).toHaveLength(1);
    expect(short.bad('lease-expired')).toBeGreaterThan(100);
    const long = run(build(spread(2.5)));
    expect(kinds(long, 'leader-change')).toHaveLength(0);
    expect(long.bad('lease-expired')).toBe(0);
  });
});

describe('cells', () => {
  /** 100 QPS from a and from c (40 ms), 10% of them away from home. */
  const setup = (cellRouting: string, cells: Record<string, string>, extra: Partial<Setup> = {}): Setup => ({
    nodes: { 'users-a': 'geo-users@a', 'users-c': 'geo-users@c', 'router-a': 'geo-cell-router@a', 'router-c': 'geo-cell-router@c', ...cells },
    links: [['users-a', 'router-a'], ['users-c', 'router-c'], ...Object.keys(cells).flatMap((id): Array<[string, string]> => [['router-a', id], ['router-c', id]])],
    rate: [['geo-cell-order', 'users-a', 100], ['geo-cell-order', 'users-c', 100]],
    config: { 'router-a': { cellRouting }, 'router-c': { cellRouting } },
    params: { awayShare: 0.1 },
    ...extra,
  });

  it('with a single cell every user belongs to it, whatever the routing', () => {
    for (const mode of ['nearest', 'home']) expect(run(build(setup(mode, { one: 'geo-cell@a:1' }))).bad('wrong-cell')).toBe(0);
  });

  it('nearest sends travellers to a cell without their data, home finds it', () => {
    const cells = { ca: 'geo-cell@a:1', cc: 'geo-cell@c:1' };
    // Region b has no cell and belongs to a or c; users away from a go half to b, half to c, and so on.
    expect(run(build(setup('nearest', cells))).bad('wrong-cell')).toBeGreaterThan(100);
    const home = run(build(setup('home', cells)));
    expect(home.bad('wrong-cell')).toBe(0);
    expect(home.report.good).toBeCloseTo(2000, -1);
  });

  it('linking users straight to a cell is no way around the router', () => {
    const s = setup('home', { ca: 'geo-cell@a:1', cc: 'geo-cell@c:1' });
    s.links = [['users-a', 'ca'], ['users-c', 'cc']];
    const { bad, report } = run(build(s));
    expect(bad('wrong-cell')).toBeGreaterThan(100);
    expect(report.good + report.bad).toBeCloseTo(report.total, 3);
  });

  it('splits a region over its cells and does not route around a dead one', () => {
    const { sim, bad } = run(build(setup('home', { a1: 'geo-cell@a', a2: 'geo-cell@a', cc: 'geo-cell@c:2' }, { params: { awayShare: 0 }, events: [{ kind: 'node-down', at: 5, duration: 2 }] })));
    expect(sim.node('a1')!.served).toBeCloseTo(sim.node('a2')!.served, 3);
    // The busiest cell is cc: 2 s x 100 and what was queued.
    expect(bad('node-down')).toBeGreaterThan(190);
    expect(bad('node-down')).toBeLessThan(215);
    expect(sim.node('a1')!.served + sim.node('a2')!.served).toBeCloseTo(1000, 0);
  });
});

describe('static stability', () => {
  const setup = (minInstances: number, controlPlaneSec: number): Setup => ({
    nodes: { 'users-a': 'geo-users@a', 'users-c': 'geo-users@c', dns: 'geo-dns@b', near: 'geo-asg@a', far: 'geo-asg@c' },
    links: [['users-a', 'dns'], ['users-c', 'dns'], ['dns', 'near'], ['dns', 'far']],
    rate: [['geo-api', 'users-a', 140], ['geo-api', 'users-c', 140]],
    config: { near: { minInstances }, far: { minInstances } },
    events: [{ kind: 'region-outage', at: 5, duration: 20, params: { region: 'a', controlPlaneSec } }],
    duration: 30,
  });

  it('autoscaling saves the day only while the control plane works', () => {
    const far = (s: Setup) => {
      let n = 0;
      const r = run(build(s), (sim) => {
        if (at(20, sim)) n = autoscaleState(sim.node('far')!)!.instances;
      });
      return { ...r, n, slow: r.bad('launch-blocked'), told: r.report.timeline.some((e) => e.kind === 'launch-blocked') };
    };
    const works = far(setup(2, 0));
    expect(works).toMatchObject({ n: 4, told: false });
    const blocked = far(setup(2, 25));
    expect(blocked).toMatchObject({ n: 2, told: true });
    expect(blocked.slow).toBeGreaterThan(500);
    // Enough running instances: nothing to launch, nothing to go wrong.
    const ready = far(setup(4, 25));
    expect(ready).toMatchObject({ n: 4, told: false });
    expect(ready.report.badBy.filter((b) => b.cause !== 'node-down').reduce((a, b) => a + b.count, 0)).toBeLessThan(5);
  });

  it('an outage without a named region hits the busiest one', () => {
    const outage: WaveEvent = { kind: 'region-outage', at: 5, duration: 3 };
    const down = (a: number, c: number) => run(build({ ...setup(4, 0), rate: [['geo-api', 'users-a', a], ['geo-api', 'users-c', c]], events: [outage] })).report.timeline.find((e) => e.kind === 'region-down')!.node;
    expect(down(140, 50)).toBe('a');
    expect(down(50, 140)).toBe('c');
  });

  it('of equally close and equally recent followers, the bigger one takes over', () => {
    const { sim } = run(
      build({
        nodes: { users: 'geo-users@c', app: 'server@c', proxy: 'geo-proxy-basic@c', leader: 'geo-db-l@a', small: 'geo-db-l@b', big: 'geo-db-l@b:2' },
        links: [['users', 'app'], ['app', 'proxy'], ['proxy', 'leader'], ['proxy', 'small'], ['proxy', 'big'], ['leader', 'small'], ['leader', 'big']],
        rate: [['geo-order', 'users', 10]],
        events: [{ kind: 'leader-crash', at: 2 }],
      }),
    );
    expect(leaderOf(sim)!.id).toBe('big');
  });
});

/** Ways around the lesson that used to earn 3 stars. */
describe('shortcuts stay closed', () => {
  const level = (id: string) => levels.find((l) => l.id === id)!;
  const steps = (id: string, name: string, wave: number) => references[id]!.find((p) => p.name === name)!.before[wave]!;

  it('9-2: the only copy of the data cannot be replaced by an empty database overseas', () => {
    const sim = new Sim(level('9-2'), game, 1);
    expect(sim.command({ kind: 'remove', node: 'leader' })).toEqual({ ok: false, error: 'prebuilt-fixed' });
    expect(sim.command({ kind: 'remove', node: 'app-a' }).ok).toBe(true);
  });

  it('9-7: emptying East before the boss wave does not dodge the outage', () => {
    const name = 'viable: three regions with spare capacity, quorum';
    const before = { 0: steps('9-7', name, 0), 1: steps('9-7', name, 1), 3: [...steps('9-7', name, 3), { disconnect: ['dns', 'app-east'] as [string, string] }] };
    const { state, errors } = runPlan(level('9-7'), game, { name: 'evacuate', expect: 'fail', before }, 1);
    expect(errors).toEqual([]);
    expect(state.phase).toBe('lost');
  });

  it('every level: requests are conserved, state is JSON, and a retry from a saved prep state replays exactly', () => {
    for (const l of levels.filter((x) => x.id.startsWith('9-'))) {
      for (const plan of references[l.id]!) {
        const { state } = runPlan(l, game, plan, 1);
        for (const r of state.reports) {
          // Settlements after the fact (discarded, lost or cancelled writes) come on top of a request already answered.
          const late = r.badBy.filter((b) => ['data-loss', 'split-brain', 'write-conflict', 'late-cancel'].includes(b.cause)).reduce((a, b) => a + b.count, 0);
          if (r.outcome === 'cleared') expect(r.good + r.bad - late, `${l.id} ${plan.name} wave ${r.wave + 1}`).toBeCloseTo(r.total, 3);
        }
        expect(JSON.parse(JSON.stringify(state))).toEqual(state);
      }
      const play = (sim: Sim) => {
        sim.command({ kind: 'start-wave' });
        while (sim.state.phase === 'wave') sim.step();
        return JSON.stringify(sim.state);
      };
      const first = new Sim(l, game, 1);
      play(first);
      if (first.state.phase !== 'prep') continue;
      const saved = JSON.parse(JSON.stringify(first.state));
      const again = new Sim(l, game, 1);
      again.state = saved;
      expect(play(again), l.id).toBe(play(first));
    }
  }, 60000);
});
