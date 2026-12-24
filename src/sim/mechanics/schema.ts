import type { Mechanic } from '../mechanic';
import type { Sim } from '../sim';
import { TICK_SEC } from '../sim';
import type { Batch, NodeState } from '../types';

/** Online schema change progress of a table (node.ext.schema). */
interface SchemaState {
  strategy: string;
  phase: 'locked' | 'copying' | 'cutover-lock' | 'done';
  /** Fraction of rows backfilled / copied. */
  progress: number;
  work: number;
  lockUntil: number;
  cutLockSec: number;
  /** Second of the wave when the application starts reading the new column. */
  cutoverAt: number;
}

const st = (n: NodeState) => n.ext.schema as SchemaState | undefined;
const isWrite = (sim: Sim, b: Batch) => sim.content.traffic[b.type]?.params?.write === 1;
const pct = (n: NodeState) => (typeof n.config.backfillPct === 'number' ? n.config.backfillPct : 30) / 100;
const baseCap = (sim: Sim, n: NodeState) => sim.comp(n).tiers[n.tier]!.capacity;

/**
 * Online schema change on a large table (components with params.schema): wave event
 * 'schema-change' (params work, lockSec, cutLockSec, cutoverAt) starts a migration chosen by
 * config `migration`:
 * - alter-table: the DDL holds a lock that blocks writes for lockSec seconds.
 * - shadow-table: copy rows into a new table in the background (throttled by `backfillPct` of DB
 *   capacity), then a short lock while the tables are swapped.
 * - expand-contract: add the column, dual-write, backfill in the background, then switch reads;
 *   no lock at all.
 * If the backfill is not finished by `cutoverAt`, reads of rows not yet migrated fail
 * ('schema-mismatch') until it is.
 */
export const schema: Mechanic = {
  id: 'schema',
  causes: ['schema-lock', 'schema-mismatch'],
  eventKinds: ['schema-change'],
  timelineKinds: ['schema-start', 'schema-done'],
  onWaveStart(sim) {
    for (const n of sim.state.nodes) delete n.ext.schema;
  },
  onEvent(sim, ev) {
    if (ev.kind !== 'schema-change') return false;
    for (const n of sim.state.nodes) {
      if (sim.comp(n).params?.schema !== 1) continue;
      const strategy = String(n.config.migration ?? 'alter-table');
      const p = ev.params ?? {};
      const lockSec = typeof p.lockSec === 'number' ? p.lockSec : 30;
      n.ext.schema = {
        strategy,
        phase: strategy === 'alter-table' ? 'locked' : 'copying',
        progress: 0,
        work: typeof p.work === 'number' ? p.work : 3000,
        lockUntil: strategy === 'alter-table' ? sim.state.tick + Math.round(lockSec / TICK_SEC) : -1,
        cutLockSec: typeof p.cutLockSec === 'number' ? p.cutLockSec : 2,
        cutoverAt: typeof p.cutoverAt === 'number' ? p.cutoverAt : 40,
      } satisfies SchemaState;
      sim.timeline('schema-start', n.id);
    }
    return true;
  },
  capacity(sim, node) {
    const s = st(node);
    return s && s.phase === 'copying' ? baseCap(sim, node) * (1 - pct(node)) : undefined;
  },
  onArrive(sim, node, b) {
    const s = st(node);
    if (!s) return undefined;
    if (isWrite(sim, b)) {
      if (s.phase === 'locked' || s.phase === 'cutover-lock') {
        sim.bad(node.id, b.count, 'schema-lock', b);
        return null;
      }
      return undefined;
    }
    const late = s.strategy !== 'alter-table' && s.progress < 1 && sim.state.waveTick * TICK_SEC >= s.cutoverAt;
    if (!late) return undefined;
    const fail = b.count * (1 - s.progress);
    sim.bad(node.id, fail, 'schema-mismatch', { ...b, count: fail });
    return { ...b, count: b.count - fail };
  },
  postTick(sim) {
    const tick = sim.state.tick;
    for (const n of sim.state.nodes) {
      const s = st(n);
      if (!s || s.phase === 'done') continue;
      if (s.phase === 'locked' || s.phase === 'cutover-lock') {
        if (tick >= s.lockUntil) {
          s.phase = 'done';
          s.progress = 1;
          sim.timeline('schema-done', n.id);
        }
      } else if (!n.down) {
        s.progress = Math.min(1, s.progress + (pct(n) * baseCap(sim, n) * TICK_SEC) / s.work);
        if (s.progress >= 1) {
          if (s.strategy === 'shadow-table') {
            s.phase = 'cutover-lock';
            s.lockUntil = tick + Math.max(1, Math.round(s.cutLockSec / TICK_SEC));
          } else {
            s.phase = 'done';
            sim.timeline('schema-done', n.id);
          }
        }
      }
    }
  },
  nodeInfo(_sim, node) {
    const s = st(node);
    if (!s) return undefined;
    if (s.phase === 'locked' || s.phase === 'cutover-lock') return { key: 'schema.info.locked' };
    if (s.phase === 'copying') return { key: 'schema.info.copying', params: { pct: Math.round(s.progress * 100) } };
    return { key: 'schema.info.done' };
  },
};
