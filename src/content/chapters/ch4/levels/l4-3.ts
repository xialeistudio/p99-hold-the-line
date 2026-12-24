import type { LevelDef } from '../../../../sim';

/**
 * 4-3 EXPAND / CONTRACT: add a column to a billion-row table. A direct ALTER locks writes for
 * the whole rebuild; a shadow-table copy or expand-contract migration backfills in the background,
 * throttled so it does not starve production traffic.
 */
export const level43: LevelDef = {
  id: '4-3',
  codeKey: 'level.4-3.code',
  subtitleKey: 'level.4-3.subtitle',
  briefKey: 'level.4-3.brief',
  hintKey: 'level.4-3.hint',
  grid: { w: 12, h: 7 },
  startMoney: 300,
  slo: { target: 0.99, latencyMs: 200 },
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'lb', component: 'lb', x: 2, y: 3 },
    { id: 'app-a', component: 'server', x: 5, y: 2, tier: 2 },
    { id: 'app-b', component: 'server', x: 5, y: 4, tier: 2 },
    { id: 'orders', component: 'bigdb', x: 9, y: 3, tier: 1 },
  ],
  prelinks: [
    ['internet', 'lb'],
    ['lb', 'app-a'],
    ['lb', 'app-b'],
    ['app-a', 'orders'],
    ['app-b', 'orders'],
  ],
  unlocked: ['server'],
  cards: ['online-schema-change'],
  waves: [
    {
      duration: 50,
      introKey: 'level.4-3.wave1',
      noise: 0.05,
      traffic: [
        { type: 'read', from: 'internet', rate: [[0, 140], [50, 150]] },
        { type: 'txn', from: 'internet', rate: [[0, 50], [50, 55]] },
      ],
    },
    {
      duration: 50,
      introKey: 'level.4-3.wave2',
      noise: 0.05,
      traffic: [
        { type: 'read', from: 'internet', rate: [[0, 150], [50, 160]] },
        { type: 'txn', from: 'internet', rate: [[0, 60], [50, 65]] },
      ],
      events: [{ kind: 'schema-change', at: 5, params: { work: 3000, lockSec: 25, cutLockSec: 1.5, cutoverAt: 42 } }],
    },
    {
      duration: 50,
      boss: true,
      introKey: 'level.4-3.wave3',
      noise: 0.05,
      traffic: [
        { type: 'read', from: 'internet', rate: [[0, 170], [50, 190]] },
        { type: 'txn', from: 'internet', rate: [[0, 70], [50, 80]] },
      ],
      events: [{ kind: 'schema-change', at: 5, params: { work: 3000, lockSec: 25, cutLockSec: 1.5, cutoverAt: 42 } }],
    },
  ],
};
