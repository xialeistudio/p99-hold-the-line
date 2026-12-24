import type { TrafficTypeDef } from '../../sim';

export const traffic: Record<string, TrafficTypeDef> = {
  api: {
    id: 'api',
    nameKey: 'traffic.api.name',
    stages: ['compute'],
    price: 0.05,
    timeoutMs: 1000,
  },
  read: {
    id: 'read',
    nameKey: 'traffic.read.name',
    stages: ['compute', 'data'],
    price: 0.07,
    timeoutMs: 1000,
  },
  browse: {
    id: 'browse',
    nameKey: 'traffic.browse.name',
    stages: ['compute'],
    // Same price as API calls; what matters in 1-4 is paying for idle capacity.
    price: 0.05,
    timeoutMs: 1000,
  },
};
