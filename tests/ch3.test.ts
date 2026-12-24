import { describe, expect, it } from 'vitest';
import { content, levels, references } from '../src/content';
import { runPlan, type SimState } from '../src/sim';
import type { QueueState } from '../src/sim/mechanics/queue';
import type { TimerState } from '../src/sim/mechanics/timers';
import type { SagaState } from '../src/sim/mechanics/saga';

// Focused tests of the chapter 3 mechanics, driven through the reference architectures.

function play(levelId: string, planName: string, seed = 1): SimState {
  const level = levels.find((l) => l.id === levelId)!;
  const plan = references[levelId]!.find((p) => p.name.includes(planName));
  if (!plan) throw new Error(`no plan ${planName}`);
  const { state, errors } = runPlan(level, content, plan, seed);
  expect(errors).toEqual([]);
  return state;
}

const badCauses = (s: SimState) => new Set(s.reports.flatMap((r) => r.badBy.map((b) => b.cause)));
const badCount = (s: SimState, cause: string) => s.reports.reduce((a, r) => a + r.badBy.filter((b) => b.cause === cause).reduce((x, b) => x + b.count, 0), 0);
const queueOf = (s: SimState) => s.ext.queue as QueueState;

describe('message queue (3-1)', () => {
  it('absorbs the burst: users keep a fast, successful response while the database is spared', () => {
    const direct = play('3-1', 'scale the database up');
    const queued = play('3-1', 'queue + two consumers');
    expect(direct.phase).toBe('lost');
    expect(queued.phase).toBe('won');
    const burst = queued.reports[2]!;
    expect(burst.sli).toBeGreaterThan(0.999);
    expect(burst.p99Ms).toBeLessThan(300);
  });

  it('consumer lag: a slow consumer lets the backlog grow until producers are refused', () => {
    const s = play('3-1', 'single small consumer');
    expect(s.phase).toBe('lost');
    expect(badCount(s, 'backlog-full')).toBeGreaterThan(100);
    expect(queueOf(s).maxLag).toBeGreaterThan(5);
  });

  it('a strong consumer drains the burst within the processing deadline', () => {
    const s = play('3-1', 'queue + two consumers');
    expect(queueOf(s).maxLag).toBeGreaterThan(1);
    expect(queueOf(s).maxLag).toBeLessThan(Number(levels.find((l) => l.id === '3-1')!.params!.maxLagSec));
    expect(badCount(s, 'processing-lag')).toBe(0);
  });
});

describe('consumer restart during the burst (3-1)', () => {
  it('does not reach the users: the backlog waits in the queue', () => {
    const s = play('3-1', 'queue + large consumer');
    expect(s.phase).toBe('won');
    expect(s.reports[2]!.sli).toBeGreaterThan(0.999);
    expect(badCount(s, 'backlog-full')).toBe(0);
  });

  it('with little retention, a second consumer is what keeps the queue from overflowing', () => {
    const one = play('3-1', '(default retention) + one large consumer');
    const two = play('3-1', '(default retention) + two consumers');
    expect(one.phase).toBe('lost');
    expect(badCauses(one).has('backlog-full')).toBe(true);
    expect(two.phase).toBe('won');
    expect(badCount(two, 'backlog-full')).toBeLessThan(badCount(one, 'backlog-full'));
  });
});

describe('at-least-once delivery (3-2)', () => {
  it('redelivery after a consumer crash charges twice without idempotency', () => {
    const s = play('3-2', 'do-nothing');
    expect(s.phase).toBe('lost');
    expect(badCauses(s).has('duplicate-charge')).toBe(true);
  });

  it('an idempotency store drops the duplicates', () => {
    const s = play('3-2', 'idempotency store before the ledger');
    expect(s.phase).toBe('won');
    expect(badCount(s, 'duplicate-charge')).toBe(0);
    expect(queueOf(s).dedupHits).toBeGreaterThan(50);
  });
});

describe('outbox and dead-letter queue (3-3)', () => {
  it('a dual write loses events while the broker is down', () => {
    const s = play('3-3', 'dual write');
    expect(badCount(s, 'lost-message')).toBeGreaterThan(0);
    expect(s.phase).toBe('lost');
  });

  it('the outbox relay keeps events until the broker is back', () => {
    const s = play('3-3', 'outbox + dead-letter queue (3 receives)');
    expect(s.phase).toBe('won');
    expect(badCount(s, 'lost-message')).toBe(0);
  });

  it('poison messages without a DLQ retry forever and block the consumer', () => {
    const s = play('3-3', 'outbox without a dead-letter queue');
    expect(s.phase).toBe('lost');
    expect(queueOf(s).poisonFails).toBeGreaterThan(500);
    expect(badCount(s, 'processing-lag')).toBeGreaterThan(0);
  });

  it('a DLQ parks the poison messages and the queue keeps flowing', () => {
    const s = play('3-3', 'outbox + dead-letter queue (3 receives)');
    expect(queueOf(s).dead).toBeGreaterThan(100);
    // Each poison message is received 3 times (maxReceives) and then parked: failures are bounded by 3 x dead.
    expect(queueOf(s).poisonFails).toBeLessThan(queueOf(s).dead * 3.2);
    // What lag remains is the burst of held-back events after the outage, not the poison messages.
    const without = play('3-3', 'outbox without a dead-letter queue');
    expect(badCount(s, 'processing-lag')).toBeLessThan(badCount(without, 'processing-lag') / 4);
  });
});

describe('too many receives (3-3)', () => {
  it('a DLQ that gives up late still lets poison messages starve the good ones', () => {
    const s = play('3-3', 'gives up after 10 receives');
    expect(s.phase).toBe('lost');
    expect(s.reports.at(-1)!.badBy[0]!.cause).toBe('processing-lag');
  });
});

describe('delayed jobs (3-4)', () => {
  it('without any scheduler the stock leaks', () => {
    const s = play('3-4', 'do-nothing');
    expect(badCauses(s).has('stock-leak')).toBe(true);
  });

  it('a delay queue fires every reservation on time', () => {
    const s = play('3-4', 'viable: delay queue');
    expect(s.phase).toBe('won');
    expect(badCount(s, 'late-release')).toBe(0);
    expect(badCount(s, 'stock-leak')).toBe(0);
    const t = s.ext.timers as TimerState;
    expect(t.fired).toBeGreaterThan(1000);
    expect(t.closed / t.fired).toBeGreaterThan(0.95);
  });

  it('a rarely scheduled scan releases late', () => {
    const s = play('3-4', 'every 30 s');
    expect(badCount(s, 'late-release')).toBeGreaterThan(0);
  });
});

describe('saga (3-5)', () => {
  it('without compensation a declined payment leaves an orphan order', () => {
    const s = play('3-5', 'do-nothing');
    expect(badCauses(s).has('orphan-order')).toBe(true);
  });

  it('duplicate callbacks are processed twice unless the handler is idempotent', () => {
    const s = play('3-5', 'saga compensation only');
    expect(badCount(s, 'duplicate-callback')).toBeGreaterThan(0);
  });

  it('lost callbacks stay inconsistent without reconciliation, and are repaired with it', () => {
    const without = play('3-5', 'no reconciliation');
    expect(badCount(without, 'money-mismatch')).toBeGreaterThan(0);
    const withRecon = play('3-5', 'reconciliation every 8 s');
    expect(withRecon.phase).toBe('won');
    expect(badCount(withRecon, 'money-mismatch')).toBe(0);
    expect((withRecon.ext.saga as SagaState).repaired).toBeGreaterThan(10);
  });
});
