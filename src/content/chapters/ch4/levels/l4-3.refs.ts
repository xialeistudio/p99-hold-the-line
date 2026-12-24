import type { ReferencePlan, ScriptStep } from '../../../../sim';

const migrate = (mode: string, pct: number): ScriptStep[] => [
  { configure: 'orders', key: 'migration', value: mode },
  { configure: 'orders', key: 'backfillPct', value: pct },
];

export const refs43: ReferencePlan[] = [
  {
    // Default: a plain ALTER TABLE.
    name: 'do-nothing',
    expect: 'fail',
    before: {},
  },
  {
    // Online approach, but the backfill is unthrottled: it starves production of database capacity.
    name: 'intuitive: expand-contract, backfill at full speed',
    expect: 'fail',
    before: { 0: migrate('expand-contract', 60) },
  },
  {
    // Throttled so hard that the backfill is not done when the application switches to the new column.
    name: 'intuitive: expand-contract, backfill throttled to 10%',
    expect: 'fail',
    before: { 0: migrate('expand-contract', 10) },
  },
  {
    name: 'viable: expand-contract, backfill 20%',
    expect: 'pass',
    before: { 0: migrate('expand-contract', 20) },
  },
  {
    // Shadow-table copy (gh-ost / pt-osc style): no long lock, but a brief write stall at the table swap.
    name: 'viable: shadow table, backfill 20%',
    expect: 'pass',
    before: { 0: migrate('shadow-table', 20) },
  },
]
