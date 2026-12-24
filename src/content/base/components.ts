import type { ComponentDef } from '../../sim';

const INF = 1e9;

export const components: Record<string, ComponentDef> = {
  internet: {
    id: 'internet',
    nameKey: 'component.internet.name',
    descKey: 'component.internet.desc',
    source: true,
    provides: [],
    tiers: [{ capacity: INF, queue: INF, cost: 0, upkeep: 0 }],
    serviceMs: 0,
    queueFactor: 0,
    maxIn: 0,
    // One public address: fanning out needs a load balancer.
    maxOut: 1,
  },
  server: {
    id: 'server',
    nameKey: 'component.server.name',
    descKey: 'component.server.desc',
    provides: ['compute'],
    // Cloud pricing is roughly linear in size; the lesson is the ceiling, not the price.
    tiers: [
      { capacity: 100, queue: 100, cost: 100, upkeep: 1 },
      { capacity: 200, queue: 200, cost: 120, upkeep: 2 },
      { capacity: 400, queue: 400, cost: 260, upkeep: 4 },
    ],
    serviceMs: 20,
    queueFactor: 0.5,
    maxIn: 4,
    maxOut: 2,
  },
  db: {
    id: 'db',
    nameKey: 'component.db.name',
    descKey: 'component.db.desc',
    provides: ['data'],
    // A single primary scales up only so far, and each step costs more (bigger hardware, licences).
    tiers: [
      { capacity: 300, queue: 300, cost: 250, upkeep: 3 },
      { capacity: 450, queue: 450, cost: 350, upkeep: 6 },
    ],
    serviceMs: 5,
    queueFactor: 0.8,
    maxIn: 8,
    maxOut: 0,
  },
  cache: {
    id: 'cache',
    nameKey: 'component.cache.name',
    descKey: 'component.cache.desc',
    provides: [],
    cacheFor: 'data',
    // More memory holds more of the working set, so the hit ratio rises with size.
    tiers: [
      { capacity: 5000, queue: 5000, cost: 120, upkeep: 1, hitRatio: 0.8 },
      { capacity: 5000, queue: 5000, cost: 100, upkeep: 1.6, hitRatio: 0.9 },
      { capacity: 5000, queue: 5000, cost: 150, upkeep: 2.4, hitRatio: 0.95 },
    ],
    serviceMs: 0.5,
    queueFactor: 0.1,
    maxIn: 8,
    maxOut: 1,
  },
  asg: {
    id: 'asg',
    nameKey: 'component.asg.name',
    descKey: 'component.asg.desc',
    provides: ['compute'],
    tiers: [{ capacity: 0, queue: 0, cost: 150, upkeep: 0 }],
    // On-demand instances: same size as a small server, but billed higher per unit than reserved servers.
    autoscale: {
      unitCapacity: 100,
      unitQueue: 100,
      unitUpkeep: 1.2,
      maxInstances: 10,
      defaultMin: 2,
      targetUtil: 0.5,
      warmupSec: 5,
      scaleInSec: 8,
    },
    config: [{ key: 'minInstances', kind: 'number', min: 1, max: 10, step: 1, default: 2, live: true }],
    serviceMs: 20,
    queueFactor: 0.5,
    maxIn: 4,
    maxOut: 2,
  },
  lb: {
    id: 'lb',
    nameKey: 'component.lb.name',
    descKey: 'component.lb.desc',
    provides: [],
    tiers: [{ capacity: 2000, queue: 2000, cost: 150, upkeep: 1.5 }],
    serviceMs: 1,
    queueFactor: 0.1,
    maxIn: 2,
    maxOut: 8,
    healthCheckSec: 1,
    config: [{ key: 'policy', kind: 'select', options: ['round-robin', 'weighted'], default: 'round-robin', live: true }],
  },
};
