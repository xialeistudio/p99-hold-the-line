import type { ComponentDef } from '../../../sim';

/** Defaults shared by every service with a release pipeline (see src/sim/mechanics/release.ts). */
const releaseParams = {
  release: 1,
  // Canary: seconds each step (5% -> 25% -> 50% -> 100%) bakes before the next one.
  bakeSec: 8,
  // Rollback time by strategy. In place = build and redeploy the previous version (minutes in
  // production, compressed here); canary = drain the canary instances; blue/green = flip the router.
  redeploySec: 25,
  canaryDrainSec: 2,
  switchSec: 1,
  flagSec: 0.3,
  // Automated analysis: needs enough new-version samples, and some time, before it trusts the signal.
  detectSec: 3,
  minSamples: 50,
  errThreshold: 0.05,
  bgBakeSec: 20,
};

export const components: Record<string, ComponentDef> = {
  app: {
    id: 'app',
    nameKey: 'component.app.name',
    descKey: 'component.app.desc',
    provides: ['compute'],
    tiers: [
      { capacity: 300, queue: 300, cost: 150, upkeep: 3 },
      { capacity: 600, queue: 600, cost: 200, upkeep: 6 },
    ],
    serviceMs: 20,
    queueFactor: 0.5,
    maxIn: 4,
    maxOut: 2,
    config: [
      { key: 'rollout', kind: 'select', options: ['all-at-once', 'canary'], default: 'all-at-once' },
      { key: 'canaryPct', kind: 'number', min: 5, max: 25, step: 5, default: 5, unit: '%' },
      { key: 'autoRollback', kind: 'toggle', default: false, live: true },
      { key: 'rollback', kind: 'toggle', default: false, live: true },
    ],
    params: releaseParams,
  },
  'app-bg': {
    id: 'app-bg',
    nameKey: 'component.app-bg.name',
    descKey: 'component.app-bg.desc',
    provides: ['compute'],
    tiers: [
      { capacity: 300, queue: 300, cost: 150, upkeep: 3 },
      { capacity: 600, queue: 600, cost: 200, upkeep: 6 },
    ],
    serviceMs: 20,
    queueFactor: 0.5,
    maxIn: 4,
    maxOut: 2,
    config: [
      { key: 'rollout', kind: 'select', options: ['all-at-once', 'blue-green'], default: 'all-at-once' },
      { key: 'featureFlag', kind: 'toggle', default: false, live: true },
      { key: 'autoRollback', kind: 'toggle', default: false, live: true },
      { key: 'rollback', kind: 'toggle', default: false, live: true },
    ],
    params: { ...releaseParams, detectSec: 2 },
  },
  bigdb: {
    id: 'bigdb',
    nameKey: 'component.bigdb.name',
    descKey: 'component.bigdb.desc',
    provides: ['data'],
    tiers: [
      { capacity: 300, queue: 300, cost: 250, upkeep: 3 },
      { capacity: 450, queue: 450, cost: 350, upkeep: 6 },
    ],
    serviceMs: 5,
    queueFactor: 0.8,
    maxIn: 8,
    maxOut: 0,
    config: [
      { key: 'migration', kind: 'select', options: ['alter-table', 'shadow-table', 'expand-contract'], default: 'alter-table' },
      { key: 'backfillPct', kind: 'number', min: 10, max: 60, step: 5, default: 30, unit: '%', live: true },
    ],
    params: { schema: 1 },
  },
  cell: {
    id: 'cell',
    nameKey: 'component.cell.name',
    descKey: 'component.cell.desc',
    provides: ['compute'],
    tiers: [
      { capacity: 250, queue: 250, cost: 120, upkeep: 2 },
      { capacity: 400, queue: 400, cost: 100, upkeep: 4 },
    ],
    serviceMs: 20,
    queueFactor: 0.5,
    maxIn: 2,
    maxOut: 0,
    params: { cell: 1 },
  },
  cfgsvc: {
    id: 'cfgsvc',
    nameKey: 'component.cfgsvc.name',
    descKey: 'component.cfgsvc.desc',
    provides: [],
    // Control plane: not in the request path.
    tiers: [{ capacity: 0, queue: 0, cost: 0, upkeep: 1 }],
    serviceMs: 0,
    queueFactor: 0,
    maxIn: 0,
    maxOut: 0,
    config: [
      { key: 'pushPolicy', kind: 'select', options: ['global', 'staged'], default: 'global' },
      { key: 'autoRollback', kind: 'toggle', default: false, live: true },
      { key: 'rollback', kind: 'toggle', default: false, live: true },
    ],
    params: { configService: 1, stageSec: 8, detectSec: 1, minSamples: 50, errThreshold: 0.05, rollbackSec: 3 },
  },
};
