import type { ReferencePlan, ScriptStep } from '../../../../sim';

const funnel = (limit: number): ScriptStep[] => [
  { disconnect: ['app', 'stock'] },
  { build: 'funnel', at: [6, 5], as: 'fun' },
  { connect: ['app', 'fun'] },
  { connect: ['fun', 'stock'] },
  { configure: 'fun', key: 'limitQps', value: limit },
];
const cacheCfg = (opts: { jitter?: boolean; flight?: boolean; negative?: boolean }): ScriptStep[] => [
  { configure: 'cache', key: 'ttlJitter', value: !!opts.jitter },
  { configure: 'cache', key: 'singleFlight', value: !!opts.flight },
  { configure: 'cache', key: 'negativeCache', value: !!opts.negative },
];

export const refs26: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  // Funnel only: the hot row is protected, but the cache failures still hit the database.
  { name: 'intuitive: funnel in front of the stock row only', expect: 'fail', before: { 0: funnel(100) } },
  // Cache hardening only: the sale then overruns the stock row.
  { name: 'intuitive: cache hardening only', expect: 'fail', before: { 0: cacheCfg({ jitter: true, flight: true, negative: true }) } },
  // Waves come one at a time, so a player can fix each failure as it shows up.
  {
    name: 'viable: single-flight, TTL jitter, negative caching and a funnel',
    expect: 'pass',
    before: { 0: [...cacheCfg({ jitter: true, flight: true, negative: true }), ...funnel(100)] },
  },
  {
    name: 'viable: single-flight + negative caching + funnel (no jitter)',
    expect: 'pass',
    before: { 0: [...cacheCfg({ flight: true, negative: true }), ...funnel(100)] },
  },
];
