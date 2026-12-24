import type { ReferencePlan, ScriptStep } from '../../../../sim';

/** Size data center B to carry the whole load on its own. */
const sizeB: ScriptStep[] = [
  { upgrade: 'b-app1' },
  { upgrade: 'b-app1' },
  { upgrade: 'b-app2' },
  { upgrade: 'b-app2' },
  { upgrade: 'b-db' },
];
const route = (value: string): ScriptStep => ({ configure: 'gslb', key: 'dcRouting', value });
const sync: ScriptStep[] = [
  { configure: 'a-db', key: 'replication', value: 'sync' },
  { configure: 'b-db', key: 'replication', value: 'sync' },
];

export const refsX: ReferencePlan[] = [
  // Default: B is a small, cold, async-replicated standby behind a primary-backup traffic manager.
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // B is sized for the load, but it is still a cold standby and replication is async.
    name: 'intuitive: size B, keep primary-backup and async',
    expect: 'fail',
    before: { 0: sizeB },
  },
  {
    name: 'viable: size B, primary-backup, sync replication',
    expect: 'pass',
    before: { 0: [...sizeB, ...sync] },
  },
  {
    name: 'viable: size B, active-active, sync replication',
    expect: 'pass',
    before: { 0: [...sizeB, ...sync, route('active-active')] },
  },
];
