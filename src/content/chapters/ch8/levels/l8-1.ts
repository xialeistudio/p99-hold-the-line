import type { LevelDef } from '../../../../sim';

/**
 * 8-1 ZERO TRUST: a trading platform whose services accept every call. Verifying at the gateway
 * stops strangers from outside, until a compromised internal service calls the ledger directly.
 * Asking the authentication service about every request at every hop is safe but overloads it.
 * Signed tokens verified locally by each service keep both; the token lifetime decides how long a
 * revoked credential keeps working and how much renewal traffic there is.
 */
export const level81: LevelDef = {
  id: '8-1',
  codeKey: 'level.8-1.code',
  subtitleKey: 'level.8-1.subtitle',
  briefKey: 'level.8-1.brief',
  hintKey: 'level.8-1.hint',
  grid: { w: 12, h: 7 },
  startMoney: 400,
  incomeScale: 0.85,
  slo: { target: 0.99, latencyMs: 200 },
  stars: [0.6, 0.8],
  requirements: [
    { kind: 'hard', key: 'level.8-1.req.identity' },
    { kind: 'latency', key: 'level.8-1.req.latency' },
    { kind: 'soft', key: 'level.8-1.req.revoke' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 2 }],
  prebuilt: [
    { id: 'gateway', component: 'id-gateway', x: 3, y: 2 },
    { id: 'order', component: 'id-order', x: 6, y: 2 },
    { id: 'ledger', component: 'id-ledger', x: 9, y: 2 },
    { id: 'auth', component: 'auth-svc', x: 6, y: 5 },
  ],
  prelinks: [
    ['internet', 'gateway'],
    ['gateway', 'order'],
    ['order', 'ledger'],
    ['gateway', 'auth'],
    ['order', 'auth'],
    ['ledger', 'auth'],
  ],
  unlocked: [],
  cards: ['zero-trust'],
  waves: [
    {
      duration: 40,
      introKey: 'level.8-1.wave1',
      noise: 0.05,
      traffic: [
        { type: 'user-call', from: 'internet', rate: [[0, 200]] },
        { type: 'anon-call', from: 'internet', rate: [[0, 5]] },
      ],
    },
    {
      duration: 50,
      introKey: 'level.8-1.wave2',
      noise: 0.05,
      traffic: [
        { type: 'user-call', from: 'internet', rate: [[0, 200], [10, 300]] },
        { type: 'anon-call', from: 'internet', rate: [[0, 5]] },
      ],
      events: [{ kind: 'workload-compromised', at: 10, target: 'order', params: { type: 'rogue-call', qps: 3 } }],
    },
    {
      duration: 60,
      introKey: 'level.8-1.wave3',
      noise: 0.05,
      traffic: [
        { type: 'user-call', from: 'internet', rate: [[0, 300], [10, 350]] },
        { type: 'anon-call', from: 'internet', rate: [[0, 5]] },
        { type: 'revoked-call', from: 'internet', rate: [[0, 0], [5, 0], [5, 2]] },
      ],
      events: [
        { kind: 'workload-compromised', at: 1, target: 'order', params: { type: 'rogue-call', qps: 3 } },
        { kind: 'credential-revoked', at: 5 },
      ],
    },
    {
      duration: 60,
      boss: true,
      introKey: 'level.8-1.wave4',
      noise: 0.05,
      traffic: [
        { type: 'user-call', from: 'internet', rate: [[0, 400], [20, 700]] },
        { type: 'anon-call', from: 'internet', rate: [[0, 5]] },
        { type: 'revoked-call', from: 'internet', rate: [[0, 0], [5, 0], [5, 2]] },
      ],
      events: [
        { kind: 'workload-compromised', at: 1, target: 'order', params: { type: 'rogue-call', qps: 3 } },
        { kind: 'credential-revoked', at: 5 },
        { kind: 'dependency-slow', at: 40, duration: 15, target: 'auth', params: { factor: 2.5 } },
      ],
    },
  ],
};
