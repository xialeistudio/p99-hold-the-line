import { describe, expect, it } from 'vitest';
import { content, levels } from '../src/content';
import { runPlan, type LevelDef, type ReferencePlan, type ScriptStep, type SimState, type TrafficStream } from '../src/sim';

// Unit tests for the chapter 6 mechanics (src/sim/mechanics: datapath, sharding, readcache,
// tiering, feed, failover). Each test plays a one-wave variant of a real level.

const level = (id: string) => levels.find((l) => l.id === id)!;

/** A one-wave copy of a level with its own traffic, no noise, and a loose SLO so only causes matter. */
function oneWave(id: string, traffic: TrafficStream[], duration = 20): LevelDef {
  const l = level(id);
  return { ...l, startMoney: 1e6, slo: { target: 0.01, latencyMs: 1000 }, waves: [{ duration, traffic }] };
}

function play(l: LevelDef, steps: ScriptStep[], seed = 1): SimState {
  const plan: ReferencePlan = { name: 'test', expect: 'pass', before: { 0: steps } };
  const r = runPlan(l, content, plan, seed);
  expect(r.errors).toEqual([]);
  return r.state;
}

const bad = (s: SimState, cause: string) => s.reports.flatMap((r) => r.badBy).filter((b) => b.cause === cause).reduce((a, b) => a + b.count, 0);
const served = (s: SimState, id: string) => s.nodes.find((n) => n.id === id)!.served;
/** Requests served by each node of a component, in build order (prebuilt first). */
const servedBy = (s: SimState, component: string) => s.nodes.filter((n) => n.component === component).map((n) => n.served);
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

const apps61 = ['app-a', 'app-b', 'app-c'];
const proxyAndReplicas: ScriptStep[] = [
  { build: 'db-proxy', at: [7, 3], as: 'proxy' },
  ...apps61.flatMap((a): ScriptStep[] => [{ disconnect: [a, 'primary'] }, { connect: [a, 'proxy'] }]),
  { connect: ['proxy', 'primary'] },
  { build: 'replica', at: [10, 1], as: 'r1' },
  { connect: ['proxy', 'r1'] },
  { build: 'replica', at: [10, 5], as: 'r2' },
  { connect: ['proxy', 'r2'] },
];
const ryw: ScriptStep = { configure: 'proxy', key: 'readConsistency', value: 'read-your-writes' };

describe('read/write splitting and replication lag', () => {
  const tr = (type: string, rate: number): TrafficStream => ({ type, from: 'internet', rate: [[0, rate]] });

  it('writes only ever reach the primary, reads spread over the replicas', () => {
    const s = play(oneWave('6-1', [tr('order-submit', 60), tr('shop-read', 120)]), [...proxyAndReplicas, ryw]);
    const primary = served(s, 'primary');
    const replicas = sum(servedBy(s, 'replica'));
    expect(primary).toBeGreaterThan(1100); // ~60/s x 20 s of writes
    expect(primary).toBeLessThan(1400);
    expect(replicas).toBeGreaterThan(2200); // ~120/s x 20 s of reads
    expect(bad(s, 'read-only')).toBe(0);
  });

  it('without a proxy a write sent to a replica fails as read-only', () => {
    const s = play(oneWave('6-1', [tr('order-submit', 40)]), [
      { build: 'replica', at: [10, 1], as: 'r1' },
      ...apps61.flatMap((a): ScriptStep[] => [{ connect: [a, 'r1'] }]),
    ]);
    expect(bad(s, 'read-only')).toBeGreaterThan(100);
  });

  it('replica lag makes read-after-write reads stale unless read-your-writes routing is on', () => {
    const traffic = [tr('order-submit', 40), tr('order-confirm', 40)];
    const eventual = play(oneWave('6-1', traffic), proxyAndReplicas);
    const withRyw = play(oneWave('6-1', traffic), [...proxyAndReplicas, ryw]);
    // 40/s x 20 s = 800 confirmation reads; lag 0.4 s, read 0.2 s after the write: exp(-0.5) = 61% are stale.
    expect(bad(eventual, 'stale-read')).toBeGreaterThan(400);
    expect(bad(eventual, 'stale-read')).toBeLessThan(560);
    expect(bad(withRyw, 'stale-read')).toBe(0);
  });

  it('plain reads never count as stale', () => {
    const s = play(oneWave('6-1', [tr('shop-read', 150)]), proxyAndReplicas);
    expect(bad(s, 'stale-read')).toBe(0);
  });
});

describe('sharding', () => {
  const apps = ['app-a', 'app-b', 'app-c'];
  const build = (key: string, id: string, n = 3): ScriptStep[] => [
    { build: 'shard-router', at: [7, 3], as: 'router' },
    ...apps.flatMap((a): ScriptStep[] => [{ disconnect: [a, 'primary'] }, { connect: [a, 'router'] }]),
    { configure: 'router', key: 'shardKey', value: key },
    { configure: 'router', key: 'idScheme', value: id },
    { remove: 'primary' },
    ...Array.from({ length: n }, (_, i): ScriptStep[] => [
      { build: 'shard', at: [9, 1 + i], as: `s${i}` },
      { upgrade: `s${i}` },
      { upgrade: `s${i}` },
      { connect: ['router', `s${i}`] },
    ]).flat(),
  ];
  const w = (rate: number): TrafficStream[] => [{ type: 'order-submit', from: 'internet', rate: [[0, rate]] }];

  it('a hash key spreads writes evenly; a time-range key sends them to the newest shard', () => {
    const hashed = play(oneWave('6-2', w(150)), build('user-id', 'snowflake'));
    const ranged = play(oneWave('6-2', w(150)), build('created-at', 'snowflake'));
    const share = (s: SimState) => {
      const per = servedBy(s, 'shard');
      const total = sum(per);
      return per.map((x) => x / total);
    };
    for (const x of share(hashed)) expect(Math.abs(x - 1 / 3)).toBeLessThan(0.05);
    const r = share(ranged);
    expect(r[2]).toBeGreaterThan(0.8); // the last shard connected is the newest
    expect(r[0]).toBeLessThan(0.1);
  });

  it('per-shard auto-increment collides only with more than one shard; snowflake never does', () => {
    const auto = play(oneWave('6-2', w(150)), build('user-id', 'auto-increment'));
    const snow = play(oneWave('6-2', w(150)), build('user-id', 'snowflake'));
    const single = play(oneWave('6-2', w(150)), build('user-id', 'auto-increment', 1));
    expect(bad(auto, 'id-conflict')).toBeGreaterThan(100);
    expect(bad(snow, 'id-conflict')).toBe(0);
    expect(bad(single, 'id-conflict')).toBe(0);
  });
});

describe('scatter-gather and CDC', () => {
  const lookups: TrafficStream[] = [{ type: 'order-lookup', from: 'internet', rate: [[0, 60]] }];

  it('a query without the shard key fans out to every shard, and more shards fan it out more', () => {
    const three = play(oneWave('6-3', lookups), []);
    const perShard = ['shard-a', 'shard-b', 'shard-c'].map((id) => served(three, id));
    // 60/s x 20 s = 1200 lookups; each of the 3 shards serves every one of them.
    for (const x of perShard) {
      expect(x).toBeGreaterThan(1100);
      expect(x).toBeLessThan(1300);
    }
    const four = play(oneWave('6-3', lookups), [{ build: 'shard', at: [10, 6], as: 'd' }, { connect: ['router', 'd'] }]);
    expect(servedBy(four, 'shard')).toHaveLength(4);
    expect(sum(servedBy(four, 'shard'))).toBeGreaterThan(4400); // 4 x ~1200
  });

  it('a search index answers lookups without touching the shards and is fed by CDC from writes', () => {
    const traffic: TrafficStream[] = [...lookups, { type: 'order-submit', from: 'internet', rate: [[0, 50]] }];
    const s = play(oneWave('6-3', traffic), [
      { build: 'search-index', at: [7, 6], as: 'index' },
      { connect: ['app-a', 'index'] },
      { connect: ['app-b', 'index'] },
      { connect: ['app-c', 'index'] },
      { connect: ['shard-a', 'index'] },
      { connect: ['shard-b', 'index'] },
      { connect: ['shard-c', 'index'] },
    ]);
    const shardTotal = ['shard-a', 'shard-b', 'shard-c'].reduce((a, id) => a + served(s, id), 0);
    expect(shardTotal).toBeGreaterThan(900); // only the ~1000 writes
    expect(shardTotal).toBeLessThan(1200);
    // lookups (~1200) plus one CDC event per write (~1000)
    expect(sum(servedBy(s, 'search-index'))).toBeGreaterThan(2000);
  });
});

describe('hot shard', () => {
  const traffic: TrafficStream[] = [{ type: 'seller-write', from: 'internet', rate: [[0, 120]] }];

  it('hash sharding sends the giant seller to one shard; a dedicated shard pins it to the last one', () => {
    const hashed = play(oneWave('6-4', traffic), []);
    const first = served(hashed, 'shard-a');
    const others = [served(hashed, 'shard-b'), served(hashed, 'shard-c'), served(hashed, 'shard-d')];
    expect(first).toBeGreaterThan(3 * Math.max(...others));
    const dedicated = play(oneWave('6-4', traffic), [{ configure: 'router', key: 'hotTenants', value: 'dedicated' }]);
    expect(served(dedicated, 'shard-d')).toBeGreaterThan(2 * served(dedicated, 'shard-a'));
  });

  it('a saturated shard next to idle siblings is reported as hot-shard', () => {
    const s = play(oneWave('6-4', [{ type: 'seller-write', from: 'internet', rate: [[0, 900]] }], 15), []);
    expect(bad(s, 'hot-shard')).toBeGreaterThan(100);
  });

  it('slow requests name the concept, not generic queueing', () => {
    const strict = (l: LevelDef): LevelDef => ({ ...l, slo: { ...l.slo, latencyMs: 300 } });
    const hot = play(strict(oneWave('6-4', [{ type: 'seller-write', from: 'internet', rate: [[0, 490]] }], 15)), []);
    expect(bad(hot, 'hot-shard-slow')).toBeGreaterThan(10);
    expect(bad(hot, 'hot-shard-slow')).toBeGreaterThan(5 * bad(hot, 'slow'));
    const scan = play(strict(oneWave('6-3', [
      { type: 'orders-by-user', from: 'internet', rate: [[0, 150]] },
      { type: 'order-lookup', from: 'internet', rate: [[0, 230]] },
    ], 15)), []);
    expect(bad(scan, 'cross-shard-slow')).toBeGreaterThan(10);
    expect(bad(scan, 'cross-shard-slow')).toBeGreaterThan(5 * bad(scan, 'slow'));
  });

  it('a read cache absorbs the cacheable reads but lets writes through', () => {
    const mixed: TrafficStream[] = [
      { type: 'seller-read', from: 'internet', rate: [[0, 200]] },
      { type: 'seller-write', from: 'internet', rate: [[0, 50]] },
    ];
    const apps = ['app-a', 'app-b', 'app-c'];
    const plain = play(oneWave('6-4', mixed), []);
    const cached = play(oneWave('6-4', mixed), [
      { build: 'read-cache', at: [6, 3], as: 'cache' },
      ...apps.flatMap((a): ScriptStep[] => [{ disconnect: [a, 'router'] }, { connect: [a, 'cache'] }]),
      { connect: ['cache', 'router'] },
    ]);
    const shardOps = (s: SimState) => s.nodes.filter((n) => n.component === 'shard').reduce((a, n) => a + n.served, 0);
    expect(shardOps(plain)).toBeGreaterThan(4800);
    expect(shardOps(cached)).toBeLessThan(shardOps(plain) * 0.55);
    expect(shardOps(cached)).toBeGreaterThan(1000); // the writes still arrive
  });
});

describe('tiering', () => {
  const traffic: TrafficStream[] = [
    { type: 'order-view', from: 'internet', rate: [[0, 100]] },
    { type: 'history-read', from: 'internet', rate: [[0, 20]] },
  ];
  const archive: ScriptStep[] = [
    { build: 'object-archive', at: [9, 5], as: 'archive' },
    { connect: ['app-a', 'archive'] },
    { connect: ['app-b', 'archive'] },
  ];

  it('cold reads route to the archive and never to the online database', () => {
    const s = play(oneWave('6-5', traffic), archive);
    const arch = sum(servedBy(s, 'object-archive'));
    expect(arch).toBeGreaterThan(300); // ~20/s x 20 s
    expect(arch).toBeLessThan(450);
    expect(served(s, 'db')).toBeGreaterThan(1900); // only hot reads
    expect(served(s, 'db')).toBeLessThan(2100);
  });

  it('trimming the online tier without an archive loses cold reads; with one it is fine and upkeep drops', () => {
    const trim: ScriptStep = { configure: 'db', key: 'retention', value: 'recent' };
    expect(bad(play(oneWave('6-5', traffic), [trim]), 'cold-miss')).toBeGreaterThan(300);
    const ok = play(oneWave('6-5', traffic), [trim, ...archive]);
    expect(bad(ok, 'cold-miss')).toBe(0);
    const full = play(oneWave('6-5', traffic), archive);
    expect(ok.reports[0]!.upkeep).toBeLessThan(full.reports[0]!.upkeep * 0.6);
  });
});

describe('feed fan-out', () => {
  const post: TrafficStream[] = [{ type: 'post', from: 'internet', rate: [[0, 50]] }];
  const celeb: TrafficStream[] = [{ type: 'celeb-post', from: 'internet', rate: [[0, 2]] }];
  const mode = (value: string): ScriptStep[] => [
    { configure: 'svc-a', key: 'fanout', value },
    { configure: 'svc-b', key: 'fanout', value },
  ];

  it('push multiplies a post by the follower count in the store; pull and hybrid do not for celebrities', () => {
    const push = play(oneWave('6-6', post), mode('push'));
    // 50 posts/s x 20 s x 40 followers
    expect(served(push, 'store')).toBeGreaterThan(36000);
    expect(served(push, 'store')).toBeLessThan(44000);
    expect(served(play(oneWave('6-6', celeb), mode('push')), 'store')).toBeGreaterThan(100000);
    expect(served(play(oneWave('6-6', celeb), mode('hybrid')), 'store')).toBeLessThan(200);
    expect(served(play(oneWave('6-6', post), mode('pull')), 'store')).toBeLessThan(1500);
  });

  it('pull multiplies reads by the number of followees', () => {
    const reads: TrafficStream[] = [{ type: 'feed-read', from: 'internet', rate: [[0, 50]] }];
    expect(served(play(oneWave('6-6', reads), mode('push')), 'store')).toBeLessThan(1200);
    expect(served(play(oneWave('6-6', reads), mode('pull')), 'store')).toBeGreaterThan(36000);
  });

  it('an overloaded store reports fan-out overload', () => {
    const s = play(oneWave('6-6', [...post, { type: 'celeb-post', from: 'internet', rate: [[0, 6]] }], 15), mode('push'));
    expect(bad(s, 'fanout-overload')).toBeGreaterThan(100);
  });
});

describe('failover', () => {
  const traffic: TrafficStream[] = [
    { type: 'shop-read', from: 'internet', rate: [[0, 100]] },
    { type: 'order-submit', from: 'internet', rate: [[0, 30]] },
  ];
  const withOutage = (): LevelDef => {
    const l = oneWave('6-X', traffic, 40);
    return { ...l, waves: [{ ...l.waves[0]!, events: [{ kind: 'dc-outage', at: 10, duration: 20, params: { prefix: 'a-' } }] }] };
  };

  it('the outage takes down every node of the site and the health check moves traffic to B after a delay', () => {
    const s = play(withOutage(), []);
    expect(bad(s, 'node-down')).toBeGreaterThan(100); // requests sent to A before the health check notices
    expect(bad(s, 'node-down')).toBeLessThan(600);
    expect(served(s, 'b-app1') + served(s, 'b-app2')).toBeGreaterThan(300); // B took over
  });

  it('async replication loses the writes inside the replication lag, sync does not', () => {
    const asyncRun = play(withOutage(), []);
    const syncRun = play(withOutage(), [
      { configure: 'a-db', key: 'replication', value: 'sync' },
      { configure: 'b-db', key: 'replication', value: 'sync' },
    ]);
    expect(bad(asyncRun, 'data-loss')).toBeGreaterThan(10);
    expect(bad(syncRun, 'data-loss')).toBe(0);
  });

  it('active-active keeps B warm and halves the requests lost while the health check notices', () => {
    const pb = play(withOutage(), []);
    const aa = play(withOutage(), [{ configure: 'gslb', key: 'dcRouting', value: 'active-active' }]);
    expect(bad(aa, 'node-down')).toBeLessThan(bad(pb, 'node-down') * 0.7);
  });
});
