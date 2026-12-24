import type { ReferencePlan, ScriptStep } from '../../../../sim';

const trim: ScriptStep = { configure: 'db', key: 'retention', value: 'recent' };
const archive: ScriptStep[] = [{ build: 'object-archive', at: [9, 5], as: 'archive' }, { connect: ['app-a', 'archive'] }, { connect: ['app-b', 'archive'] }];

export const refs65: ReferencePlan[] = [
  // Everything stays on the big online database: it is paid for every second and the money runs out.
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // Delete old data from the online tier with nowhere else to read it from.
    name: 'intuitive: trim old data, no archive',
    expect: 'fail',
    before: { 0: [trim] },
  },
  {
    // A bigger database does not make ten years of data cheaper.
    name: 'intuitive: upgrade the online database',
    expect: 'fail',
    before: { 0: [{ upgrade: 'db' }] },
  },
  {
    name: 'viable: recent data online, archive for the rest',
    expect: 'pass',
    before: { 0: [trim, ...archive], 2: [{ upgrade: 'archive' }] },
  },
  {
    // Provision the archive for the audit spike from the start.
    name: 'viable: archive upgraded up front',
    expect: 'pass',
    before: { 0: [trim, ...archive, { upgrade: 'archive' }] },
  },
  {
    // Cheapest: the archive is never resized, so audit queries queue behind each other.
    name: 'viable: small archive for the audit too',
    expect: 'pass',
    before: { 0: [trim, ...archive] },
  },
];
