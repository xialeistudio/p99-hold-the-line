import type { ComponentDef, ConfigField } from '../../../sim';

/** Per-node telemetry toggle: costs `params.metricsUpkeep` per second, live because agents can be installed mid-incident. */
const metrics: ConfigField = { key: 'telemetry', kind: 'toggle', default: false, live: true };

/**
 * Chapter 5 components. Instrumented variants (`obs-*`) have the same numbers as their base
 * counterparts; the difference is the `metrics` toggle that fog-of-war levels hide telemetry behind.
 */
export const components: Record<string, ComponentDef> = {
  'obs-app': {
    id: 'obs-app',
    nameKey: 'component.obs-app.name',
    descKey: 'component.obs-app.desc',
    provides: ['compute'],
    tiers: [
      { capacity: 100, queue: 100, cost: 100, upkeep: 1 },
      { capacity: 200, queue: 200, cost: 120, upkeep: 2 },
      { capacity: 400, queue: 400, cost: 260, upkeep: 4 },
    ],
    serviceMs: 20,
    queueFactor: 0.5,
    maxIn: 4,
    maxOut: 2,
    config: [metrics],
    params: { metricsUpkeep: 0.8 },
  },
  'obs-db': {
    id: 'obs-db',
    nameKey: 'component.obs-db.name',
    descKey: 'component.obs-db.desc',
    provides: ['data'],
    tiers: [
      { capacity: 300, queue: 300, cost: 250, upkeep: 3 },
      { capacity: 450, queue: 450, cost: 350, upkeep: 6 },
    ],
    serviceMs: 5,
    queueFactor: 0.8,
    maxIn: 8,
    maxOut: 0,
    config: [metrics],
    params: { metricsUpkeep: 0.8 },
  },
  // 5-2: one box standing for N shards that every request must visit (scatter-gather).
  'shard-pool': {
    id: 'shard-pool',
    nameKey: 'component.shard-pool.name',
    descKey: 'component.shard-pool.desc',
    provides: ['data'],
    // Capacity is per shard: every shard sees the full request rate.
    tiers: [
      { capacity: 300, queue: 300, cost: 250, upkeep: 3 },
      { capacity: 500, queue: 500, cost: 250, upkeep: 4.5 },
    ],
    serviceMs: 5,
    queueFactor: 0.8,
    maxIn: 4,
    maxOut: 0,
    config: [
      { key: 'shardCount', kind: 'select', options: ['40', '20', '10'], default: '40' },
      { key: 'hedgedRequests', kind: 'toggle', default: false, live: true },
    ],
    params: { fanout: 40, tailProb: 0.003, tailMs: 100, hedgeAfterMs: 10, hedgeLoad: 0.05 },
  },
  // 5-2: tracing collector (Dapper-style). Placed anywhere; it needs no links.
  tracer: {
    id: 'tracer',
    nameKey: 'component.tracer.name',
    descKey: 'component.tracer.desc',
    provides: [],
    tiers: [{ capacity: 1, queue: 1, cost: 100, upkeep: 1.5 }],
    serviceMs: 0,
    queueFactor: 0,
    maxIn: 0,
    maxOut: 0,
    params: { tracer: true },
  },
  // 5-3 / 5-4: alert manager. Placed anywhere; evaluates rules over the whole system.
  alertmgr: {
    id: 'alertmgr',
    nameKey: 'component.alertmgr.name',
    descKey: 'component.alertmgr.desc',
    provides: [],
    tiers: [{ capacity: 1, queue: 1, cost: 80, upkeep: 1 }],
    serviceMs: 0,
    queueFactor: 0,
    maxIn: 0,
    maxOut: 0,
    config: [
      { key: 'alertRule', kind: 'select', options: ['none', 'cpu', 'burn', 'both'], default: 'cpu', live: true },
      { key: 'alertCpuPercent', kind: 'number', min: 50, max: 95, step: 5, default: 70, unit: '%', live: true },
      { key: 'alertBurnRate', kind: 'number', min: 1, max: 20, step: 1, default: 5, unit: '×', live: true },
    ],
    params: { alerting: true },
  },
  // 5-4: external black-box prober.
  probe: {
    id: 'probe',
    nameKey: 'component.probe.name',
    descKey: 'component.probe.desc',
    provides: [],
    tiers: [{ capacity: 1, queue: 1, cost: 100, upkeep: 0.5 }],
    serviceMs: 0,
    queueFactor: 0,
    maxIn: 0,
    maxOut: 0,
    config: [{ key: 'probeIntervalSec', kind: 'number', min: 2, max: 30, step: 2, default: 10, unit: 's' }],
    params: { probe: true },
  },
  // 5-4: TLS / CDN edge in front of the load balancer. Not instrumented by the team.
  edge: {
    id: 'edge',
    nameKey: 'component.edge.name',
    descKey: 'component.edge.desc',
    provides: [],
    tiers: [{ capacity: 3000, queue: 3000, cost: 0, upkeep: 1 }],
    serviceMs: 2,
    queueFactor: 0.1,
    maxIn: 2,
    maxOut: 2,
  },
};
