import type { ReferencePlan, ScriptStep } from '../../../../sim';

const REGIONS = ['us', 'eu', 'asia'];
/** Routers reach every cell: travellers have to get back to theirs. */
const cell = (as: string, x: number, y: number): ScriptStep[] => [{ build: 'geo-cell', at: [x, y], as }, ...REGIONS.map((r): ScriptStep => ({ connect: [`router-${r}`, as] }))];
const byHome: ScriptStep[] = REGIONS.map((r) => ({ configure: `router-${r}`, key: 'cellRouting', value: 'home' }));

const grow: ScriptStep[] = [{ upgrade: 'asia1' }, { upgrade: 'eu1' }];

export const refs96: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // Fast for everybody except the users who are travelling: the cell next to them has never heard of them.
    name: 'intuitive: a cell per region, route to the nearest',
    expect: 'fail',
    before: { 0: [...cell('eu1', 8, 4), ...cell('asia1', 8, 7)], 1: grow },
  },
  {
    name: 'viable: one cell in Asia, Europe stays with the US',
    expect: 'pass',
    before: { 0: [...byHome, ...cell('asia1', 8, 7)], 1: [{ upgrade: 'asia1' }] },
  },
  {
    name: 'viable: one big cell each in Europe and Asia',
    expect: 'pass',
    before: { 0: [...byHome, ...cell('asia1', 8, 7), ...cell('eu1', 8, 4)], 1: grow },
  },
  {
    // The old site goes: what is left are six cells with a sixth of the users each.
    name: 'viable: two small cells per region instead of the old site',
    expect: 'pass',
    before: {
      0: [...byHome, ...cell('asia1', 8, 7), ...cell('eu1', 8, 4)],
      1: [...cell('asia2', 10, 7), ...cell('eu2', 10, 4)],
      2: [...cell('us1', 8, 0), ...cell('us2', 10, 0), { remove: 'monolith' }],
    },
  },
];
