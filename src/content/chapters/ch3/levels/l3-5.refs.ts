import type { ReferencePlan, ScriptStep } from '../../../../sim';

/** Orchestrator and webhook handler: compensates declined payments and writes callbacks to the order database. */
const orchestrator: ScriptStep[] = [
  { build: 'saga', at: [9, 5], as: 'saga' },
  { connect: ['saga', 'odb'] },
];

/** Duplicate webhooks are recognised by their event id and dropped before they reach the order database. */
const idempotentCallbacks: ScriptStep[] = [
  { disconnect: ['saga', 'odb'] },
  { build: 'dedup', at: [8, 6], as: 'dedup' },
  { connect: ['saga', 'dedup'] },
  { connect: ['dedup', 'odb'] },
];

const reconciliation = (intervalSec: number): ScriptStep[] => [
  { build: 'recon', at: [7, 1], as: 'recon' },
  { connect: ['recon', 'odb'] },
  { configure: 'recon', key: 'reconIntervalSec', value: intervalSec },
];

export const refs35: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // Compensation and a webhook handler, but duplicate and lost callbacks are not handled.
    name: 'intuitive: saga compensation only',
    expect: 'fail',
    before: { 0: orchestrator },
  },
  {
    // Idempotent callbacks as well; a lost webhook still leaves a paid order pending forever.
    name: 'intuitive: saga + idempotent callbacks, no reconciliation',
    expect: 'fail',
    before: { 0: [...orchestrator, ...idempotentCallbacks] },
  },
  {
    // Reconciliation that runs too rarely: the inconsistency window is longer than the business allows.
    name: 'intuitive: saga + idempotent callbacks + reconciliation every 30 s',
    expect: 'fail',
    before: { 0: [...orchestrator, ...idempotentCallbacks, ...reconciliation(30)] },
  },
  {
    name: 'viable: saga + idempotent callbacks + reconciliation every 8 s',
    expect: 'pass',
    before: { 0: [...orchestrator, ...idempotentCallbacks, ...reconciliation(8)] },
  },
  {
    // Tighter reconciliation and a bigger gateway contract: more expensive, more slack in the latency budget.
    name: 'viable: saga + idempotent callbacks + reconciliation every 4 s + larger gateway tier',
    expect: 'pass',
    before: { 0: [...orchestrator, ...idempotentCallbacks, ...reconciliation(4), { upgrade: 'gw' }] },
  },
];
