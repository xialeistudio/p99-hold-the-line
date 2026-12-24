import type { Scalar, TrafficTypeDef } from '../../../sim';

function type(id: string, stages: string[], price: number, params?: Record<string, Scalar>): TrafficTypeDef {
  return { id, nameKey: `traffic.${id}.name`, stages, price, timeoutMs: 1000, ...(params ? { params } : {}) };
}

/** Share of a type the risk gate flags at thresholds 10 / 30 / 50 / 70 / 90 (invented numbers, see docs/chapters/ch8.md). */
const risk = (r10: number, r30: number, r50: number, r70: number, r90: number) => ({ risk10: r10, risk30: r30, risk50: r50, risk70: r70, risk90: r90 });
/** People, most of whom look like people. */
const PERSON = { ...risk(0.4, 0.15, 0.05, 0.01, 0.001), ipLoose: 0, ipStrict: 0.04 };
const BOT = risk(1, 0.97, 0.9, 0.75, 0.4);

export const traffic: Record<string, TrafficTypeDef> = {
  // 8-1. `identity` marks calls without a valid caller.
  'user-call': type('user-call', ['compute', 'ledger'], 0.06),
  'anon-call': type('anon-call', ['compute'], 0, { hostile: true, identity: 'none' }),
  'rogue-call': type('rogue-call', ['compute', 'ledger'], 0, { hostile: true, identity: 'none' }),
  'revoked-call': type('revoked-call', ['compute', 'ledger'], 0, { hostile: true, identity: 'revoked' }),
  'token-check': type('token-check', ['auth'], 0),

  // 8-2. shopper-nat: people behind a shared address (offices, campuses).
  shopper: type('shopper', ['compute', 'stock'], 0.1, PERSON),
  'shopper-nat': type('shopper-nat', ['compute', 'stock'], 0.1, { ...PERSON, ipStrict: 0.4 }),
  scalper: type('scalper', ['compute', 'stock'], 0, { hostile: true, scalper: true, ...BOT, ipLoose: 0.1, ipStrict: 0.6, limited: 0.55 }),
  'scalper-mimic': type('scalper-mimic', ['compute', 'stock'], 0, { hostile: true, scalper: true, ...risk(0.98, 0.88, 0.75, 0.55, 0.25), ipLoose: 0.1, ipStrict: 0.6, limited: 0.55 }),

  // 8-3
  'tenant-a': type('tenant-a', ['compute', 'data'], 0.05, { tenant: 'A', contractQps: 100 }),
  'tenant-b': type('tenant-b', ['compute', 'data'], 0.05, { tenant: 'B', contractQps: 100 }),
  'tenant-c': type('tenant-c', ['compute', 'data'], 0.05, { tenant: 'C', contractQps: 100 }),
  'tenant-d': type('tenant-d', ['compute', 'data'], 0.05, { tenant: 'D', contractQps: 250 }),

  // 8-4
  'client-call': type('client-call', ['compute'], 0.05),

  // 8-5
  'shop-order': type('shop-order', ['compute', 'data'], 0.1, PERSON),
  'shop-page': type('shop-page', ['compute'], 0.04, { ...PERSON, low: true }),
  'shop-search': type('shop-search', ['compute', 'search'], 0.05, { ...PERSON, low: true }),
  'l4-flood': type('l4-flood', ['compute'], 0, { hostile: true, volumetric: true }),
  'search-flood': type('search-flood', ['compute', 'search'], 0, { hostile: true, low: true, ...BOT }),
  'search-flood-mimic': type('search-flood-mimic', ['compute', 'search'], 0, { hostile: true, low: true, ...risk(0.8, 0.6, 0.4, 0.25, 0.1) }),
};
