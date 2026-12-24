import type { ReferencePlan, ScriptStep } from '../../../../sim';

/** Add `n` more cells next to cell-a (rows alternate around the load balancer). */
const addCells = (n: number): ScriptStep[] => {
  const rows = [1, 5, 0, 6];
  const steps: ScriptStep[] = [];
  for (let i = 0; i < n; i++) {
    const as = `cell-${i + 2}`;
    steps.push({ build: 'cell', at: [7, rows[i]!], as }, { connect: ['lb', as] });
  }
  return steps;
};
const policy = (value: string): ScriptStep => ({ configure: 'cfg', key: 'pushPolicy', value });
const auto: ScriptStep = { configure: 'cfg', key: 'autoRollback', value: true };

export const refs44: ReferencePlan[] = [
  {
    // One cell cannot carry the load at all.
    name: 'do-nothing',
    expect: 'fail',
    before: {},
  },
  {
    // Four isolated cells, but the config reaches all of them at once: sharding does not shrink the blast radius.
    name: 'intuitive: 4 cells, global push + auto-rollback',
    expect: 'fail',
    before: { 0: [...addCells(3), auto] },
  },
  {
    // Staged on a timer, nobody evaluating the updated cells: the bad config is promoted anyway.
    name: 'intuitive: 4 cells, staged push, no analysis',
    expect: 'fail',
    before: { 0: [...addCells(3), policy('staged')] },
  },
  {
    name: 'viable: 4 cells, staged push + auto-rollback',
    expect: 'pass',
    before: { 0: [...addCells(3), policy('staged'), auto] },
  },
  {
    name: 'viable: 5 cells, staged push + auto-rollback',
    expect: 'pass',
    before: { 0: [...addCells(4), policy('staged'), auto] },
  },
  {
    // The operator reverts the push by hand (live) 3 s after it starts.
    name: 'viable: 4 cells, staged push, manual rollback',
    expect: 'pass',
    before: { 0: [...addCells(3), policy('staged')] },
    during: {
      1: [{ at: 13, steps: [{ configure: 'cfg', key: 'rollback', value: true }] }],
      2: [{ at: 15, steps: [{ configure: 'cfg', key: 'rollback', value: true }] }],
    },
  },
];
