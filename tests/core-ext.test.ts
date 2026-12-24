import { describe, expect, it } from 'vitest';
import { advise, Sim, type ContentDB, type LevelDef, type Mechanic, type ReferencePlan } from '../src/sim';

// Opt-in core features used by chapters 7-10: regions, link hook, hostile traffic, quota, usage fees.

const node = (id: string, extra: object = {}) => ({ id, nameKey: id, descKey: id, provides: [], tiers: [{ capacity: 1000, queue: 1000, cost: 10, upkeep: 0 }], serviceMs: 1, queueFactor: 0.1, maxIn: 9, maxOut: 9, ...extra });
const content: ContentDB = {
  components: {
    net: node('net', { source: true, maxIn: 0 }),
    app: node('app', { provides: ['compute'] }),
    small: node('small', { provides: ['compute'], tiers: [{ capacity: 20, queue: 5, cost: 10, upkeep: 0 }] }),
    dns: node('dns', { params: { global: true } }),
  },
  traffic: {
    user: { id: 'user', nameKey: 'user', stages: ['compute'], price: 1, timeoutMs: 1000 },
    attack: { id: 'attack', nameKey: 'attack', stages: ['compute'], price: 1, timeoutMs: 1000, params: { hostile: true } },
  },
};
const level = (over: Partial<LevelDef> = {}): LevelDef => ({
  id: 'T', codeKey: '', subtitleKey: '', briefKey: '', grid: { w: 8, h: 4 }, startMoney: 100, slo: { target: 0.9, latencyMs: 100 },
  sources: [{ id: 'internet', component: 'net', x: 0, y: 0 }], unlocked: ['app', 'small', 'dns'],
  prebuilt: [{ id: 'app', component: 'app', x: 5, y: 0 }], prelinks: [['internet', 'app']],
  waves: [{ duration: 10, traffic: [{ type: 'user', from: 'internet', rate: [[0, 50]] }] }], ...over,
});
const regions = [{ id: 'west', nameKey: 'west', x: 0, y: 0, w: 4, h: 4 }, { id: 'east', nameKey: 'east', x: 4, y: 0, w: 4, h: 4 }];
const play = (sim: Sim) => {
  sim.command({ kind: 'start-wave' });
  while (sim.state.phase === 'wave') sim.step();
  return sim.state;
};

describe('regions', () => {
  const sim = () => new Sim(level({ regions, rtt: [['west', 'east', 150]] }), content, 1, []);
  it('a node belongs to the region of its cell; global services to none', () => {
    const s = sim();
    expect(s.regionOf(s.node('app')!)).toBe('east');
    const r = s.command({ kind: 'build', component: 'dns', x: 1, y: 1 });
    expect(s.regionOf(s.node((r as { id: string }).id)!)).toBeUndefined();
    expect([s.rttMs('west', 'east'), s.rttMs('east', 'west'), s.rttMs('east', 'east'), s.rttMs(undefined, 'east')]).toEqual([150, 150, 0, 0]);
  });
  it('nodes move freely inside a region but not across', () => {
    const s = sim();
    expect(s.command({ kind: 'move', node: 'app', x: 6, y: 2 }).ok).toBe(true);
    expect(s.command({ kind: 'move', node: 'app', x: 1, y: 2 })).toEqual({ ok: false, error: 'region-fixed' });
  });
});

describe('onLink', () => {
  it('can add latency, and an empty list consumes the batch', () => {
    const wan: Mechanic = { id: 'wan', onLink: (_s, _l, _f, _t, b) => [{ ...b, latencyMs: b.latencyMs + 150 }] };
    const slow = play(new Sim(level(), content, 1, [wan]));
    expect(slow.reports[0]!.p50Ms).toBeGreaterThan(140);
    expect(slow.phase).toBe('lost');
    const cut: Mechanic = { id: 'cut', onLink: () => [] };
    const r = play(new Sim(level(), content, 1, [cut])).reports[0]!;
    expect([r.good, r.bad, r.outcome]).toEqual([0, 0, 'cleared']);
  });
});

describe('hostile traffic', () => {
  const waves: LevelDef['waves'] = [{ duration: 10, traffic: [{ type: 'user', from: 'internet', rate: [[0, 10]] }, { type: 'attack', from: 'internet', rate: [[0, 100]] }] }];
  it('is not in the budget, the totals, the results or the income', () => {
    const both = play(new Sim(level({ waves }), content, 1, []));
    const alone = play(new Sim(level({ waves: [{ ...waves[0]!, traffic: [waves[0]!.traffic[0]!] }] }), content, 1, []));
    expect(both.budget).toBe(alone.budget);
    expect(both.reports[0]!.total).toBeCloseTo(100);
    expect(both.reports[0]!.good).toBeCloseTo(100);
    expect(both.reports[0]!.income).toBeCloseTo(100);
  });
  it('still takes capacity from user requests; only those count as bad', () => {
    const s = new Sim(level({ waves, prebuilt: [{ id: 'app', component: 'small', x: 5, y: 0 }] }), content, 1, []);
    s.state.budget = 1e9;
    const r = play(s).reports[0]!;
    expect(r.bad).toBeGreaterThan(10);
    expect(r.good + r.bad).toBeCloseTo(100, 0);
  });
});

describe('quota and usage fees', () => {
  it('limits the number of nodes, counting prebuilt ones', () => {
    const s = new Sim(level({ quota: { app: 2 } }), content, 1, []);
    expect(s.quotaLeft('app')).toBe(1);
    expect(s.command({ kind: 'build', component: 'app', x: 1, y: 1 }).ok).toBe(true);
    expect(s.command({ kind: 'build', component: 'app', x: 2, y: 1 })).toEqual({ ok: false, error: 'quota' });
    expect(s.command({ kind: 'build', component: 'small', x: 2, y: 1 }).ok).toBe(true);
  });
  it('spend() takes money and is reported as upkeep, not scaled like income', () => {
    const s = new Sim(level({ incomeScale: 0.5 }), content, 1, []);
    s.spend(30);
    expect([s.state.money, s.state.stats.upkeep, s.state.stats.income]).toEqual([70, 30, 0]);
  });
});

describe('advisor with regions', () => {
  it('places new nodes in the region the references use and names it in the gap', () => {
    const lvl = level({
      regions,
      prebuilt: [{ id: 'app', component: 'small', x: 1, y: 1 }],
      waves: [{ duration: 10, traffic: [{ type: 'user', from: 'internet', rate: [[0, 60]] }] }],
    });
    const plan: ReferencePlan = { name: 'viable', expect: 'pass', before: [[{ build: 'app', as: 'far', at: [5, 1] }, { connect: ['internet', 'far'] }, { disconnect: ['internet', 'app'] }]] };
    const attempt = new Sim(lvl, content, 1);
    const a = advise(lvl, content, [plan], structuredClone(attempt.state));
    const step = a.steps.find((x) => 'component' in x);
    if (step) expect(step).toMatchObject({ component: 'app', region: 'east' });
    else expect(a.gap).toContainEqual({ kind: 'add', component: 'app', region: 'east', count: 1 });
  });
});
