import type { ReferencePlan, ScriptStep } from '../../../../sim';

const verify = (node: string, value: string): ScriptStep => ({ configure: node, key: 'verifyMode', value });
const ttl = (value: number): ScriptStep => ({ configure: 'auth', key: 'tokenTtlSec', value });

export const refs81: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  // Perimeter defence: the compromised service is already inside.
  { name: 'intuitive: verify at the gateway only', expect: 'fail', before: { 0: [verify('gateway', 'signed'), ttl(5)] } },
  // Safe, but the authentication service has to answer every request twice.
  { name: 'intuitive: introspect every request at every service', expect: 'fail', before: { 0: [verify('order', 'introspect'), verify('ledger', 'introspect')] } },
  // The bigger service only postpones it: the slowdown takes away the headroom.
  {
    name: 'intuitive: introspect everywhere, largest auth service',
    expect: 'fail',
    before: { 0: [verify('order', 'introspect'), verify('ledger', 'introspect')], 1: [{ upgrade: 'auth' }], 3: [{ upgrade: 'auth' }] },
  },
  { name: 'viable: signed tokens at order and ledger, 5 s lifetime', expect: 'pass', before: { 0: [verify('order', 'signed'), verify('ledger', 'signed'), ttl(5)] } },
  // Revoked credentials keep working for 20 s in each wave.
  { name: 'viable: signed tokens, 20 s lifetime', expect: 'pass', before: { 0: [verify('order', 'signed'), verify('ledger', 'signed')] } },
  {
    name: 'viable: cached introspection, 5 s lifetime, larger auth service',
    expect: 'pass',
    before: { 0: [verify('order', 'introspect-cached'), verify('ledger', 'introspect-cached'), ttl(5)], 3: [{ upgrade: 'auth' }] },
  },
  {
    name: 'viable: signed at order, introspection at the ledger, largest auth service',
    expect: 'pass',
    before: { 0: [verify('order', 'signed'), verify('ledger', 'introspect'), ttl(5)], 3: [{ upgrade: 'auth' }, { upgrade: 'auth' }] },
  },
];
