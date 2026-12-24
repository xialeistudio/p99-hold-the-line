import type { ReferencePlan, ScriptStep } from '../../../../sim';

const gate = (mode: string, limit: number): ScriptStep[] => [
  { disconnect: ['internet', 'app'] },
  { build: 'quota-gate', at: [3, 3], as: 'gate' },
  { connect: ['internet', 'gate'] },
  { connect: ['gate', 'app'] },
  { configure: 'gate', key: 'quotaMode', value: mode },
  { configure: 'gate', key: 'limitQps', value: limit },
];
/** The largest tenant gets an app and database of its own, behind its own limit. */
const dedicated: ScriptStep[] = [
  { disconnect: ['internet', 'app'] },
  { build: 'tenant-router', at: [2, 3], as: 'router' },
  { build: 'tenant-app', at: [6, 5], as: 'app2' },
  { build: 'tenant-db', at: [9, 5], as: 'db2' },
  { connect: ['internet', 'router'] },
  { connect: ['router', 'app'] },
  { build: 'quota-gate', at: [4, 5], as: 'gate' },
  { configure: 'gate', key: 'limitQps', value: 600 },
  { connect: ['router', 'gate'] },
  { connect: ['gate', 'app2'] },
  { connect: ['app2', 'db2'] },
];

export const refs83: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  { name: 'intuitive: bigger database', expect: 'fail', before: { 0: [{ upgrade: 'db' }] } },
  // Protects the database, refuses everyone in proportion.
  { name: 'intuitive: one total limit', expect: 'fail', before: { 0: gate('global', 600) } },
  { name: 'viable: fair share of 600 QPS', expect: 'pass', before: { 0: gate('fair-share', 600) } },
  // Refuses bursts even when the system is idle.
  { name: 'viable: hard quota per tenant', expect: 'pass', before: { 0: gate('hard', 600) } },
  { name: 'viable: dedicated stack for the largest tenant', expect: 'pass', before: { 1: dedicated } },
];
