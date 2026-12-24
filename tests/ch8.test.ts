import { describe, expect, it } from 'vitest';
import { content, levels, references } from '../src/content';
import { advise, plannedRequests, runPlan, Sim, type LevelDef, type Scalar, type WaveDef } from '../src/sim';
import { CH8_BEFORE_SHED, CH8_MECHANICS } from '../src/sim/mechanics/ch8';
import { assign, shares } from '../src/sim/mechanics/shuffleshard';
import { allocate, waterFill } from '../src/sim/mechanics/tenancy';
import { flagged } from '../src/sim/mechanics/threat';

// Focused tests for the chapter 8 mechanics (identity, threat, tenancy, shuffleshard).

type Config = Array<[node: string, key: string, value: Scalar]>;
const levelOf = (id: string) => levels.find((l) => l.id === id)!;
const phaseOf = (sim: Sim) => sim.state.phase;

/** Play one wave of a level (with changes) and return the finished sim. Budget and money never end it. */
function wave(id: string, index: number, config: Config, change: Partial<LevelDef> = {}, def = content): Sim {
  const base = levelOf(id);
  const sim = new Sim({ ...base, ...change, waves: change.waves ?? [base.waves[index]!] }, def, 1);
  sim.state.budget = 1e9;
  sim.state.money = 1e9;
  for (const [node, key, value] of config) expect(sim.command({ kind: 'configure', node, key, value }).ok).toBe(true);
  sim.command({ kind: 'start-wave' });
  while (phaseOf(sim) === 'wave') sim.step();
  return sim;
}
const lost = (sim: Sim, cause: string) => sim.state.reports[0]!.badBy.filter((b) => b.cause === cause).reduce((a, b) => a + b.count, 0);

describe('hostile traffic in the levels', () => {
  it('does not enlarge the error budget or the request totals', () => {
    for (const id of ['8-1', '8-2', '8-5']) {
      const level = levelOf(id);
      const users = { ...level, waves: level.waves.map((w) => ({ ...w, traffic: w.traffic.filter((s) => !content.traffic[s.type]!.params?.hostile) })) };
      expect(plannedRequests(level, content)).toBeCloseTo(plannedRequests(users, content));
      expect(new Sim(level, content, 1).state.budget).toBeCloseTo((1 - level.slo.target) * plannedRequests(users));
    }
  });
  it('blocked bots are neither good nor bad, and earn nothing', () => {
    const bots: WaveDef = { duration: 20, traffic: [{ type: 'anon-call', from: 'internet', rate: [[0, 50]] }] };
    const r = wave('8-1', 0, [['gateway', 'verifyMode', 'signed']], { waves: [bots] }).state.reports[0]!;
    expect([r.total, r.good, r.bad, r.income]).toEqual([0, 0, 0, 0]);
  });
});

describe('identity', () => {
  const both = (mode: string): Config => [['order', 'verifyMode', mode], ['ledger', 'verifyMode', mode]];
  /** Checks per second that reach the authentication service with 200 QPS of users. */
  const authLoad = (config: Config) => {
    const sim = wave('8-1', 0, config, { waves: [{ duration: 30, traffic: [{ type: 'user-call', from: 'internet', rate: [[0, 200]] }] }] });
    return sim.state.reports[0]!.peaks.auth?.qps ?? 0;
  };

  it('load on the authentication service follows the mode and the lifetime', () => {
    expect(authLoad(both('off'))).toBe(0);
    expect(authLoad(both('introspect'))).toBeCloseTo(400, -1);
    expect(authLoad([...both('introspect-cached'), ['auth', 'tokenTtlSec', 5]])).toBeCloseTo(80, -1);
    // Signed tokens are renewed once for the whole path.
    expect(authLoad([...both('signed'), ['auth', 'tokenTtlSec', 5]])).toBeCloseTo(40, -1);
  });

  it('the gateway cannot see calls made by a compromised internal service', () => {
    const atGateway = wave('8-1', 1, [['gateway', 'verifyMode', 'introspect']]);
    // 3 per second from second 10 to 50.
    expect(lost(atGateway, 'unauthorized-access')).toBeCloseTo(120, -1);
    expect(lost(wave('8-1', 1, both('signed')), 'unauthorized-access')).toBe(0);
  });

  it('a revoked credential works for one lifetime, or not at all with introspection', () => {
    for (const ttl of [5, 10]) {
      const sim = wave('8-1', 2, [...both('signed'), ['auth', 'tokenTtlSec', ttl]]);
      expect(lost(sim, 'stale-credential')).toBeGreaterThan(2 * ttl * 0.8);
      expect(lost(sim, 'stale-credential')).toBeLessThanOrEqual(2 * ttl);
    }
    expect(lost(wave('8-1', 2, both('introspect')), 'stale-credential')).toBe(0);
  });

  it('requests are refused when the authentication service cannot answer', () => {
    const busy: WaveDef = { duration: 20, traffic: [{ type: 'user-call', from: 'internet', rate: [[0, 1000]] }] };
    const sim = wave('8-1', 0, both('introspect'), { waves: [busy] });
    expect(lost(sim, 'auth-unavailable')).toBeGreaterThan(1000);
    // Checks are internal: every user request is accounted for exactly once.
    const r = sim.state.reports[0]!;
    expect(r.good + r.bad).toBeCloseTo(r.total, 0);
  });

  it('without a link to the authentication service, checks that need it fail', () => {
    const level = levelOf('8-1');
    const sim = wave('8-1', 0, both('introspect'), { prelinks: level.prelinks!.filter(([, to]) => to !== 'auth') });
    expect(sim.state.reports[0]!.good).toBe(0);
  });
});

describe('threat', () => {
  const order = (w: WaveDef): WaveDef => ({ ...w, traffic: [...w.traffic].reverse() });

  it('interpolates the flagged share between the given thresholds', () => {
    const p = { risk10: 1, risk30: 0.8, risk50: 0.4 };
    expect([10, 20, 30, 40, 50, 90].map((t) => flagged(p, t))).toEqual([1, 0.9, 0.8, 0.6000000000000001, 0.4, 0.4]);
    expect(flagged(undefined, 50)).toBe(0);
  });

  it('a challenge hurts fewer people than a block and lets a few bots through', () => {
    const play = (action: string) => {
      const level = levelOf('8-2');
      const prebuilt = [...level.prebuilt!, { id: 'gate', component: 'risk-gate', x: 3, y: 3, config: { riskThreshold: 50, riskAction: action } }];
      const sim = wave('8-2', 2, [], { prebuilt, prelinks: [['internet', 'gate'], ['gate', 'app'], ['app', 'stock']] });
      return { people: lost(sim, 'false-positive') + lost(sim, 'challenge-abandoned'), scalped: lost(sim, 'scalped') };
    };
    const block = play('block');
    const challenge = play('challenge');
    // 5% of 18,000 people are flagged; a tenth of them give up on a challenge.
    expect(block.people).toBeCloseTo(900, -2);
    expect(challenge.people).toBeCloseTo(90, -1);
    // 10% of 12,000 bots are not flagged; 10% of the others pass the challenge.
    expect(block.scalped).toBeCloseTo(1200, -2);
    expect(challenge.scalped).toBeCloseTo(2280, -2);
  });

  it('the purchase limit removes part of the bot purchases and no people', () => {
    const free = wave('8-2', 1, []);
    const limited = wave('8-2', 1, [['stock', 'purchaseLimit', true]]);
    expect(lost(limited, 'scalped') / lost(free, 'scalped')).toBeCloseTo(0.45, 2);
    expect(limited.state.reports[0]!.good).toBeCloseTo(free.state.reports[0]!.good, 0);
  });

  it('admission does not depend on the order of streams in the wave', () => {
    const plan = references['8-5']!.find((p) => p.name.includes('orders first'))!;
    const level = levelOf('8-5');
    const calm = { ...level, startMoney: 1e6, slo: { ...level.slo, target: 0.01 } };
    // Without noise, whose random numbers are drawn per stream. Latency still depends a little on
    // the position in the queue (core behaviour), so only requests turned away are compared.
    const waves = level.waves.map((w) => ({ ...w, noise: 0 }));
    const limited = (ws: WaveDef[]) =>
      runPlan({ ...calm, waves: ws }, content, plan, 1).state.reports.flatMap((r) => r.badBy).filter((b) => b.cause === 'rate-limited').reduce((x, b) => x + b.count, 0);
    const a = limited(waves);
    expect(a).toBeGreaterThan(1000);
    expect(limited(waves.map(order)) / a).toBeCloseTo(1, 1);
  });

  it('a flood fills the first node behind the entry, unless it is scrubbed', () => {
    const flood: WaveDef = { duration: 20, traffic: [{ type: 'shop-page', from: 'internet', rate: [[0, 100]] }, { type: 'l4-flood', from: 'internet', rate: [[0, 3000]] }] };
    const app = { id: 'app', component: 'server', x: 5, y: 3, tier: 2 };
    const open = wave('8-5', 0, [], { waves: [flood], prebuilt: [app], prelinks: [['internet', 'app']] });
    expect(lost(open, 'ingress-saturated')).toBeGreaterThan(1500);
    const shield = { id: 'shield', component: 'edge-shield', x: 2, y: 3 };
    const safe = wave('8-5', 0, [], { waves: [flood], prebuilt: [shield, app], prelinks: [['internet', 'shield'], ['shield', 'app']] });
    expect(safe.state.reports[0]!.bad).toBeLessThan(1);
  });

  it('losses are no longer blamed on an attack once it has passed', () => {
    const waves: WaveDef[] = [{ duration: 40, traffic: [{ type: 'shop-page', from: 'internet', rate: [[0, 100], [20, 100], [21, 900]] }, { type: 'l4-flood', from: 'internet', rate: [[0, 300], [10, 300], [10, 0]] }] }];
    const attackLoss = (seconds: number) => {
      const cut = waves.map((w) => ({ ...w, duration: seconds }));
      const sim = wave('8-5', 0, [], { waves: cut, prebuilt: [{ id: 'app', component: 'server', x: 5, y: 3, tier: 2 }], prelinks: [['internet', 'app']] });
      return { attack: lost(sim, 'ingress-saturated') + lost(sim, 'attack-overload') + lost(sim, 'attack-slow'), own: lost(sim, 'queue-full') };
    };
    // The flood ends at 10 s; the later overload is the shop's own traffic.
    const early = attackLoss(15);
    const all = attackLoss(40);
    expect(early.attack).toBeGreaterThan(100);
    expect(all.attack).toBeCloseTo(early.attack, 0);
    expect(all.own).toBeGreaterThan(1000);
  });
});

describe('filters and limits cannot be gamed', () => {
  const gated = (gates: Array<Record<string, Scalar>>) => {
    const level = levelOf('8-2');
    const nodes = gates.map((config, i) => ({ id: `g${i}`, component: 'ipLimitLevel' in config ? 'ip-limiter' : 'risk-gate', x: 1 + i, y: 1, config }));
    const chain = ['internet', ...nodes.map((n) => n.id), 'app', 'stock'];
    const sim = wave('8-2', 2, [], { prebuilt: [...level.prebuilt!, ...nodes], prelinks: chain.slice(1).map((id, i) => [chain[i]!, id]) });
    return { people: lost(sim, 'false-positive') + lost(sim, 'challenge-abandoned'), scalped: lost(sim, 'scalped') };
  };
  it('a second filter of the same kind changes nothing', () => {
    const configs: Array<Record<string, Scalar>> = [{ riskThreshold: 50, riskAction: 'challenge' }, { riskThreshold: 70, riskAction: 'block' }, { ipLimitLevel: 'loose' }];
    for (const config of configs) {
      const one = gated([config]);
      const three = gated([config, config, config]);
      expect(three.people).toBeCloseTo(one.people, 3);
      expect(three.scalped).toBeCloseTo(one.scalped, 3);
    }
  });
  it('a stricter second gate adds up to what it flags alone', () => {
    const strict = { riskThreshold: 50, riskAction: 'block' };
    const both = gated([{ riskThreshold: 70, riskAction: 'block' }, strict]);
    expect(both.people).toBeCloseTo(gated([strict]).people, 3);
    expect(both.scalped).toBeCloseTo(gated([strict]).scalped, 3);
  });
  it('people turned away because a flood fills a rate limiter are not cheap rejections', () => {
    const flood: WaveDef = { duration: 20, traffic: [{ type: 'shop-order', from: 'internet', rate: [[0, 100]] }, { type: 'l4-flood', from: 'internet', rate: [[0, 2500]] }] };
    const prebuilt = [
      { id: 'lim', component: 'limiter', x: 2, y: 3, config: { limitQps: 800, priority: true } },
      { id: 'app', component: 'server', x: 5, y: 3, tier: 2 },
      ...levelOf('8-5').prebuilt!,
    ];
    const sim = wave('8-5', 0, [], { waves: [flood], prebuilt, prelinks: [['internet', 'lim'], ['lim', 'app'], ['app', 'db']] });
    expect(lost(sim, 'ingress-saturated')).toBeGreaterThan(1000);
    expect(lost(sim, 'rate-limited')).toBeLessThan(200);
  });
  it('a lower total limit does not hide refused bursts', () => {
    const level = levelOf('8-3');
    const refused = (limitQps: number) => {
      const prebuilt = [...level.prebuilt!, { id: 'gate', component: 'quota-gate', x: 3, y: 3, config: { quotaMode: 'hard', limitQps } }];
      return lost(wave('8-3', 2, [], { prebuilt, prelinks: [['internet', 'gate'], ['gate', 'app'], ['app', 'db']] }), 'burst-denied');
    };
    expect(refused(350) / refused(600)).toBeGreaterThan(0.95);
  });
  it('a quota gate cannot spread one stream over several stacks', () => {
    expect(content.components['quota-gate']!.maxOut).toBe(1);
  });
});

describe('accounting over whole levels', () => {
  /** Reported by a mechanic for attack traffic, on top of the user requests. */
  const damage = new Set(['scalped', 'unauthorized-access', 'stale-credential']);
  for (const id of ['8-1', '8-2', '8-3', '8-4', '8-5']) {
    it(`${id}: every user request is good or bad once, in every plan and cleared wave`, () => {
      for (const plan of references[id]!) {
        for (const r of runPlan(levelOf(id), content, plan, 3).state.reports) {
          if (r.outcome !== 'cleared') continue;
          const bad = r.badBy.filter((b) => !damage.has(b.cause)).reduce((a, b) => a + b.count, 0);
          expect(Math.abs(r.good + bad - r.total) / r.total, `${plan.name}, wave ${r.wave + 1}`).toBeLessThan(1e-6);
        }
      }
    });
    it(`${id}: replaying a wave from its saved prep state gives the same result`, () => {
      const level = levelOf(id);
      const sim = new Sim(level, content, 5);
      const play = (s: Sim) => {
        s.state.budget = 1e9;
        s.state.money = 1e6;
        s.command({ kind: 'start-wave' });
        while (phaseOf(s) === 'wave') s.step();
        return JSON.stringify(s.state.reports.at(-1));
      };
      play(sim);
      const saved = JSON.stringify(sim.state);
      const first = play(sim);
      const again = new Sim(level, content, 5);
      again.state = JSON.parse(saved);
      expect(JSON.stringify(again.state)).toBe(saved);
      expect(play(again)).toBe(first);
    });
  }
});

describe('tenancy', () => {
  const contract = [100, 100, 100, 250];

  it('water-filling is max-min fair and gives away no more than there is', () => {
    expect(waterFill([10, 50, 100], 90)).toEqual([10, 40, 40]);
    expect(waterFill([10, 20], 90)).toEqual([10, 20]);
    expect(waterFill([5, 5], 0)).toEqual([0, 0]);
  });

  it('fair share honours contracts, conserves the limit and lends what is idle', () => {
    const sum = (xs: number[]) => xs.reduce((a, x) => a + x, 0);
    const burst = allocate('fair-share', [100, 160, 100, 1200], contract, 600);
    expect(sum(burst)).toBeCloseTo(600);
    burst.forEach((x, i) => expect(x).toBeGreaterThanOrEqual(contract[i]! - 1e-9));
    expect(allocate('fair-share', [50, 160, 50, 100], contract, 600)).toEqual([50, 160, 50, 100]);
    expect(allocate('hard', [50, 160, 50, 100], contract, 600)).toEqual([50, 100, 50, 100]);
    expect(allocate('global', [80, 80, 80, 960], contract, 600)).toEqual([40, 40, 40, 480]);
    // Contracts above the limit: scaled, never exceeded.
    expect(sum(allocate('fair-share', [100, 100, 100, 250], contract, 275))).toBeCloseTo(275);
  });

  const gated = (mode: string, w: WaveDef) => {
    const level = levelOf('8-3');
    const prebuilt = [...level.prebuilt!, { id: 'gate', component: 'quota-gate', x: 3, y: 3, config: { quotaMode: mode, limitQps: 600 } }];
    return wave('8-3', 0, [], { waves: [w], prebuilt, prelinks: [['internet', 'gate'], ['gate', 'app'], ['app', 'db']] });
  };

  it('only the total-limit mode starves tenants that are within their contract', () => {
    const w = levelOf('8-3').waves[1]!;
    expect(lost(gated('global', w), 'tenant-starved')).toBeGreaterThan(3000);
    expect(lost(gated('fair-share', w), 'tenant-starved')).toBeLessThan(100);
    expect(lost(gated('fair-share', w), 'over-quota')).toBeGreaterThan(5000);
  });

  it('refusing what is above contract does not count as an error, losing contract requests does', () => {
    const errors = (mode: string) => {
      const level = levelOf('8-3');
      const prebuilt = [...level.prebuilt!, { id: 'gate', component: 'quota-gate', x: 3, y: 3, config: { quotaMode: mode, limitQps: 600 } }];
      const sim = new Sim({ ...level, waves: [level.waves[1]!], prebuilt, prelinks: [['internet', 'gate'], ['gate', 'app'], ['app', 'db']] }, content, 1);
      sim.command({ kind: 'start-wave' });
      for (let i = 0; i < 250; i++) sim.step();
      return sim.liveErrorRate()!;
    };
    expect(errors('fair-share')).toBeLessThan(0.01);
    expect(errors('global')).toBeGreaterThan(0.05);
  });

  it('a fixed quota refuses a burst the system could have served', () => {
    const w = levelOf('8-3').waves[2]!;
    expect(lost(gated('hard', w), 'burst-denied')).toBeGreaterThan(2000);
    expect(lost(gated('fair-share', w), 'burst-denied')).toBeLessThan(1);
  });

  it('every tenant request ends up good or bad exactly once', () => {
    for (const mode of ['global', 'hard', 'fair-share']) {
      const r = gated(mode, levelOf('8-3').waves[3]!).state.reports[0]!;
      expect(r.good + r.bad).toBeCloseTo(r.total, 0);
    }
  });

  it('the result does not depend on the order of tenants in the wave', () => {
    const w = { ...levelOf('8-3').waves[1]!, noise: 0 };
    const a = gated('global', w).state.budgetUsed;
    expect(gated('global', { ...w, traffic: [...w.traffic].reverse() }).state.budgetUsed / a).toBeCloseTo(1, 1);
  });

  it('the router separates the tenant with the largest contract', () => {
    const level = levelOf('8-3');
    const prebuilt = [
      ...level.prebuilt!,
      { id: 'router', component: 'tenant-router', x: 3, y: 3 },
      { id: 'app2', component: 'tenant-app', x: 6, y: 5 },
      { id: 'db2', component: 'tenant-db', x: 9, y: 5 },
    ];
    const sim = wave('8-3', 0, [], { prebuilt, prelinks: [['internet', 'router'], ['router', 'app'], ['router', 'app2'], ['app', 'db'], ['app2', 'db2']] });
    const { peaks } = sim.state.reports[0]!;
    expect(peaks.db2!.qps).toBeLessThan(215);
    expect(peaks.db2!.qps).toBeGreaterThan(190);
    expect(peaks.db!.qps).toBeLessThan(260);
    expect(sim.nodeInfo(sim.node('app2')!)).toEqual({ key: 'info.dedicated-tenant', params: { tenant: 'D' } });
  });
});

describe('shuffle sharding', () => {
  /** Share of the other customers' requests lost once the bad customer has crashed all it can reach. */
  const loss = (mode: string, failover: boolean, bad = 5) => {
    const t = assign(mode, 8, 2, 28);
    const down = Array.from({ length: 8 }, (_, w) => t[bad]!.includes(w));
    const s = shares(t, down, failover, bad);
    const toDead = s.direct.reduce((a, x, w) => a + (down[w] ? x : 0), 0);
    return ((toDead + s.lost) * 28) / 27;
  };

  it('spreads 28 customers over all 28 pairs of 8 workers, evenly', () => {
    const t = assign('shuffle', 8, 2, 28);
    expect(new Set(t.map((w) => w.join())).size).toBe(28);
    for (const n of [8, 9, 10, 11, 12]) {
      const load = Array.from({ length: n }, (_, w) => assign('shuffle', n, 2, 28).filter((ws) => ws.includes(w)).length);
      expect(Math.max(...load) - Math.min(...load), `${n} workers`).toBeLessThanOrEqual(1);
    }
  });

  it('matches the four losses the level is about', () => {
    expect(loss('none', true)).toBeCloseTo(1);
    expect(loss('fixed', true)).toBeCloseTo(6 / 27);
    expect(loss('shuffle', false)).toBeCloseTo(6 / 27);
    expect(loss('shuffle', true)).toBe(0);
  });

  it('conserves traffic, and a remainder joins the last fixed group', () => {
    const down = [true, false, false, true, false, false, false, false, false];
    for (const mode of ['none', 'fixed', 'shuffle']) for (const failover of [true, false]) {
      const s = shares(assign(mode, 9, 2, 28), down, failover);
      expect([...s.direct, ...s.moved].reduce((a, x) => a + x, 0) + s.lost).toBeCloseTo(1);
    }
    expect(assign('fixed', 9, 2, 28)[3]).toEqual([6, 7, 8]);
  });

  it('workers crash one after another, stay down while the bad requests last, then recover', () => {
    const base = levelOf('8-4');
    const sim = new Sim({ ...base, waves: [base.waves[1]!] }, content, 1);
    sim.state.budget = 1e9;
    sim.command({ kind: 'start-wave' });
    const down: number[] = [];
    while (phaseOf(sim) === 'wave') {
      sim.step();
      down.push(sim.state.nodes.filter((n) => n.down).length);
    }
    const at = (sec: number) => down[Math.round(sec * 10)]!;
    expect(at(14)).toBe(0);
    expect(at(18)).toBeGreaterThan(1);
    expect(at(18)).toBeLessThan(5);
    expect(at(24.5)).toBe(8);
    expect(at(30)).toBe(0);
  });

  it('a second customer sharing one worker is served by its other one', () => {
    const sim = wave('8-4', 2, [['assigner', 'isolation', 'shuffle'], ['assigner', 'shardFailover', true]]);
    expect(lost(sim, 'shard-down')).toBe(0);
    expect(lost(sim, 'poison-self')).toBeGreaterThan(0);
    const r = sim.state.reports[0]!;
    expect(r.good + r.bad).toBeCloseTo(r.total, 0);
  });
});

describe('chapter 8 mechanics report nothing in earlier levels', () => {
  const own = new Set([...CH8_BEFORE_SHED, ...CH8_MECHANICS].flatMap((m) => m.causes ?? []));
  const earlier = levels.filter((l) => Number(l.id.split('-')[0]) < 7);
  it('covers chapters 1 to 6', () => expect(earlier.length).toBeGreaterThan(25));
  it.each(earlier.map((l) => [l.id, l] as const))('%s', (id, level) => {
    const plan = references[id]!.find((p) => p.expect === 'pass')!;
    const { reports } = runPlan(level, content, plan, 1).state;
    expect(reports.flatMap((r) => r.badBy).filter((x) => own.has(x.cause))).toEqual([]);
  });
});

describe('advice after a loss', () => {
  const lose = (id: string, plan: string) => {
    const level = levelOf(id);
    const { before } = references[id]!.find((p) => p.name.includes(plan))!;
    const { state } = runPlan(level, content, { name: '', expect: 'fail', before }, 7);
    return state;
  };
  it('names zero trust as the fix when nothing is verified', () => {
    const level = levelOf('8-1');
    const a = advise(level, content, references['8-1']!, new Sim(level, content, 7).state);
    expect(a.holds).toBe(true);
    expect(JSON.stringify(a.steps)).toContain('verifyMode');
  });
  it('tells a player who shares fairly but never set the limit to set it', () => {
    const level = levelOf('8-3');
    const config = { quotaMode: 'fair-share' };
    const own: LevelDef = {
      ...level,
      waves: level.waves.slice(1, 2),
      prebuilt: [...level.prebuilt!, { id: 'gate', component: 'quota-gate', x: 3, y: 3, config }],
      prelinks: [['internet', 'gate'], ['gate', 'app'], ['app', 'db']],
    };
    const a = advise(own, content, references['8-3']!, new Sim(own, content, 7).state);
    expect(a.holds).toBe(true);
    expect(a.steps[0]).toMatchObject({ kind: 'configure', node: 'gate', key: 'limitQps', value: 600 });
  });
  it('reaches the lost wave with the intended cause on top', () => {
    const top: Array<[string, string, string[]]> = [
      ['8-1', 'gateway only', ['unauthorized-access']],
      ['8-1', 'at every service', ['auth-slow', 'auth-unavailable']],
      ['8-2', 'loose', ['scalped']],
      ['8-2', 'low risk score', ['false-positive']],
      ['8-3', 'total limit', ['tenant-starved']],
      ['8-3', 'bigger database', ['noisy-slow', 'tenant-starved']],
      ['8-4', 'fixed', ['shard-down']],
      ['8-4', 'without failover', ['worker-poisoned']],
      ['8-4', 'no isolation', ['shard-down', 'worker-poisoned']],
      ['8-5', 'scale out', ['ingress-saturated']],
      ['8-5', 'scrubbing only', ['attack-overload', 'attack-slow']],
      ['8-5', 'facing the Internet', ['ingress-saturated']],
    ];
    for (const [id, plan, causes] of top) {
      const state = lose(id, plan);
      const cost: Record<string, number> = {};
      for (const b of state.reports.at(-1)!.badBy) cost[b.cause] = (cost[b.cause] ?? 0) + b.cost;
      const worst = Object.entries(cost).sort((a, b) => b[1] - a[1])[0]![0];
      expect(causes, `${id} ${plan}`).toContain(worst);
    }
  });
});
