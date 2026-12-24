import type { TrafficTypeDef } from '../../../sim';

const n = (id: string) => ({ id, nameKey: `traffic.${id}.name` });

/**
 * Chapter 7 traffic. `class: board` = goes to the result store when one is connected. `scan` = without
 * one it aggregates raw rows (scancost.ts). `board` = a reader of windowed results (stale-board).
 */
export const traffic: Record<string, TrafficTypeDef> = {
  'board-query': {
    ...n('board-query'),
    stages: ['compute', 'data'],
    price: 0.02,
    timeoutMs: 1000,
    params: { op: 'read', class: 'board', scan: 1, board: 1 },
  },
  // An event has no user waiting: its latency is the freshness of the result it ends up in.
  'trade-event': { ...n('trade-event'), stages: ['agg'], price: 0.04, timeoutMs: 60000 },
  'agg-write': { ...n('agg-write'), stages: ['data'], price: 0, timeoutMs: 60000, params: { class: 'board' } },
  'risk-pay': { ...n('risk-pay'), stages: ['compute', 'risk', 'data'], price: 0.12, timeoutMs: 1000, params: { op: 'write' } },
  'stolen-pay': { ...n('stolen-pay'), stages: ['compute', 'risk', 'data'], price: 0, timeoutMs: 1000, params: { op: 'write', stolen: 1 } },
  // Load behind a payment: reading precomputed features, or computing them from raw rows.
  'feature-read': { ...n('feature-read'), stages: ['data'], price: 0, timeoutMs: 60000, params: { op: 'read', class: 'board' } },
  'feature-scan': { ...n('feature-scan'), stages: ['data'], price: 0, timeoutMs: 60000, params: { op: 'read' } },
};
