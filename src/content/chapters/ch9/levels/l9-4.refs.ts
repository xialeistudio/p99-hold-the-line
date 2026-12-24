import type { ReferencePlan, ScriptStep } from '../../../../sim';

const cart = (value: string): ScriptStep => ({ configure: 'far-proxy', key: 'partitionCart', value });
const checkout = (value: string): ScriptStep => ({ configure: 'far-proxy', key: 'partitionCheckout', value });
const queue: ScriptStep[] = [
  { build: 'geo-pending', at: [6, 3], as: 'pending' },
  { connect: ['far-proxy', 'pending'] },
];

export const refs94: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // All green for 43 seconds, then the network heals.
    name: 'intuitive: accept every write overseas',
    expect: 'fail',
    before: { 0: [cart('accept'), checkout('accept')] },
  },
  {
    name: 'viable: accept carts, refuse checkouts',
    expect: 'pass',
    before: { 0: [cart('accept')] },
  },
  {
    name: 'viable: accept carts, checkouts to be confirmed',
    expect: 'pass',
    before: { 0: [cart('accept')], 1: [...queue, checkout('pending')] },
  },
  {
    name: 'viable: carts and checkouts to be confirmed',
    expect: 'pass',
    before: { 1: [...queue, cart('pending'), checkout('pending')] },
  },
];
