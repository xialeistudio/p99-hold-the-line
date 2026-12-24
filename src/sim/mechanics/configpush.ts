import type { Mechanic } from '../mechanic';
import type { Sim } from '../sim';
import { TICK_SEC } from '../sim';
import type { NodeState } from '../types';
import { failShare } from './release';

/** Per-cell state of the latest configuration push (node.ext.configpush). */
interface CellCfg {
  bad: boolean;
  err: number;
  samples: number;
  failed: number;
  since: number;
}

/** Level-wide state of the push in progress (sim.state.ext.configpush). */
interface PushState {
  active: boolean;
  bad: boolean;
  err: number;
  order: string[];
  next: number;
  nextTick: number;
  /** Tick when the revert completes, or -1. */
  rollTo: number;
  halted: boolean;
}

const cellCfg = (n: NodeState) => n.ext.configpush as CellCfg | undefined;
const pushState = (sim: Sim) => sim.state.ext.configpush as PushState | undefined;
const isCell = (sim: Sim, n: NodeState) => sim.comp(n).params?.cell === 1;
const cfgNode = (sim: Sim) => sim.state.nodes.find((n) => sim.comp(n).params?.configService === 1);
const num = (sim: Sim, n: NodeState, key: string, fallback: number) => {
  const v = sim.comp(n).params?.[key];
  return typeof v === 'number' ? v : fallback;
};

function applyTo(sim: Sim, cell: NodeState, p: PushState): void {
  cell.ext.configpush = { bad: p.bad, err: p.err, samples: 0, failed: 0, since: sim.state.tick } satisfies CellCfg;
  sim.timeline('config-applied', cell.id);
}

function revert(sim: Sim, cfg: NodeState | undefined, p: PushState, sec: number): void {
  if (p.rollTo >= 0) return;
  p.halted = true;
  p.rollTo = sim.state.tick + Math.max(1, Math.round(sec / TICK_SEC));
  sim.timeline('config-rollback', cfg?.id ?? 'cfg', undefined, Math.round(sec * 10) / 10);
}

/**
 * Configuration push across cells: wave event 'config-push' sends a new config version to every
 * cell (components with params.cell). The config service (params.configService) sets the policy:
 * `global` applies it everywhere at once; `staged` updates one cell at a time with a bake period
 * and halts when `autoRollback` sees errors in the updated cells. A bad config fails `err` of the
 * requests of each cell that has it (cause 'bad-config'), so the blast radius is the number of
 * cells reached before the push is halted and reverted.
 */
export const configpush: Mechanic = {
  id: 'configpush',
  causes: ['bad-config'],
  eventKinds: ['config-push'],
  timelineKinds: ['config-applied', 'config-halt', 'config-rollback', 'config-rolledback'],
  onWaveStart(sim) {
    delete sim.state.ext.configpush;
    for (const n of sim.state.nodes) {
      delete n.ext.configpush;
      if (sim.comp(n).params?.configService === 1 && 'rollback' in n.config) n.config.rollback = false;
    }
  },
  onEvent(sim, ev) {
    if (ev.kind !== 'config-push') return false;
    const cells = sim.state.nodes.filter((n) => isCell(sim, n));
    if (cells.length === 0) return true;
    const cfg = cfgNode(sim);
    const p: PushState = {
      active: true,
      bad: ev.params?.bad === 1,
      err: typeof ev.params?.err === 'number' ? ev.params.err : 0.9,
      order: cells.map((c) => c.id),
      next: 0,
      nextTick: sim.state.tick,
      rollTo: -1,
      halted: false,
    };
    sim.state.ext.configpush = p;
    const staged = cfg?.config.pushPolicy === 'staged';
    const count = staged ? 1 : cells.length;
    for (let i = 0; i < count; i++) applyTo(sim, cells[i]!, p);
    p.next = count;
    p.nextTick = sim.state.tick + Math.round((cfg ? num(sim, cfg, 'stageSec', 8) : 8) / TICK_SEC);
    return true;
  },
  onServed(sim, node, b, stageId) {
    const c = cellCfg(node);
    if (!c || !c.bad || stageId === undefined || !sim.comp(node).provides.includes(stageId)) return undefined;
    return failShare(sim, node, b, 1, c.err, 'bad-config', c);
  },
  postTick(sim) {
    const p = pushState(sim);
    if (!p || !p.active) return;
    const tick = sim.state.tick;
    const cfg = cfgNode(sim);
    if (p.rollTo >= 0) {
      if (tick >= p.rollTo) {
        for (const id of p.order) {
          const c = sim.node(id)?.ext.configpush as CellCfg | undefined;
          if (c) c.bad = false;
        }
        p.active = false;
        sim.timeline('config-rolledback', cfg?.id ?? 'cfg');
      }
      return;
    }
    if (!p.halted && p.next < p.order.length && tick >= p.nextTick) {
      const cell = sim.node(p.order[p.next]!);
      if (cell) applyTo(sim, cell, p);
      p.next++;
      p.nextTick = tick + Math.round((cfg ? num(sim, cfg, 'stageSec', 8) : 8) / TICK_SEC);
    }
    if (cfg && cfg.config.autoRollback === true) {
      for (const id of p.order) {
        const c = sim.node(id)?.ext.configpush as CellCfg | undefined;
        if (!c || !c.bad) continue;
        if (
          c.samples >= num(sim, cfg, 'minSamples', 50) &&
          c.failed / c.samples > num(sim, cfg, 'errThreshold', 0.05) &&
          (tick - c.since) * TICK_SEC >= num(sim, cfg, 'detectSec', 2)
        ) {
          sim.timeline('config-halt', id);
          revert(sim, cfg, p, num(sim, cfg, 'rollbackSec', 3));
          break;
        }
      }
    }
  },
  onConfigure(sim, node, key, value) {
    const p = pushState(sim);
    if (key === 'rollback' && value === true && p && p.active && sim.state.phase === 'wave' && sim.comp(node).params?.configService === 1) {
      revert(sim, node, p, num(sim, node, 'rollbackSec', 3));
    }
    return undefined;
  },
  nodeInfo(sim, node) {
    const c = cellCfg(node);
    if (!c) return undefined;
    const p = pushState(sim);
    return p && p.rollTo >= 0 && p.active ? { key: 'cfgpush.info.reverting' } : { key: 'cfgpush.info.applied' };
  },
  inspect(_sim, node) {
    const c = cellCfg(node);
    if (!c || c.samples < 20) return undefined;
    return [{ key: 'cfgpush.err', params: { pct: Math.round((c.failed / c.samples) * 1000) / 10 } }];
  },
};
