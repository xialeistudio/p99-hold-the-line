import type { TrafficTypeDef } from '../../../sim';

export const traffic: Record<string, TrafficTypeDef> = {
  txn: {
    id: 'txn',
    nameKey: 'traffic.txn.name',
    stages: ['compute', 'data'],
    price: 0.08,
    timeoutMs: 1000,
    // A write: blocked by a table lock (src/sim/mechanics/schema.ts).
    params: { write: 1 },
  },
};
