import { Application, Container, Graphics, Text } from 'pixi.js';
import { autoscaleState, HOP_TICKS, isHostile, isStandalone, type NodeState, type Sim } from '../sim';
import { genericIcon, ICONS } from './icons';
import { t } from '../i18n';
import { COLORS, latencyColor, lerpColor } from './colors';

/** What the player is doing right now; owned by the game controller, read by the renderer. */
export interface ViewState {
  selectedNode: string | null;
  selectedLink: string | null;
  placing: string | null;
}

export interface RendererEvents {
  onCellClick(x: number, y: number): void;
  onNodeClick(id: string): void;
  onLinkClick(id: string): void;
  onConnect(from: string, to: string): void;
  /** A node was dragged onto an empty cell. */
  onMove(id: string, x: number, y: number): void;
  onEmptyClick(): void;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: number;
}

// Same stack as src/ui/style.css: Titillium Web for Latin, system fonts for CJK.
const CJK = '"PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei"';
/** Icon size and upward shift, as fractions of a grid cell. */
const NODE_SIZE = 0.46;
/** Background-coloured outline that keeps labels readable where links run behind them. */
const LABEL_OUTLINE = { color: COLORS.bg, width: 3, join: 'round' } as const;
const NODE_OFFSET = 0.14;
/** Region outlines, in the order the level lists its regions. */
const REGION_COLORS = [COLORS.cyan, COLORS.amber, COLORS.hostile];
const FONT_SANS = `"Titillium Web", -apple-system, "Segoe UI", ${CJK}, sans-serif`;
/** Screen space reserved for the HTML overlay (top HUD, bottom bar). */
const MARGIN = { top: 124, bottom: 116, left: 24, right: 24 };
/** Room for the component panel (left) and the inspector (right), on screens wide enough to spare it. */
const SIDE_PANELS = { minWidth: 1200, left: 240, right: 280 };

export class Renderer {
  readonly app = new Application();
  private gridG = new Graphics();
  private linkG = new Graphics();
  private packetG = new Graphics();
  private nodeG = new Graphics();
  private fxG = new Graphics();
  private labels = new Container();
  private labelTexts = new Map<string, { name: Text; info: Text }>();
  /** Texts on links and region names, by key; reused between frames. */
  private noteTexts = new Map<string, Text>();
  private noteSeen = new Set<string>();
  /** Space kept free below the board, see reserveBottom(). */
  private bottom = MARGIN.bottom;
  private sparks: Spark[] = [];
  private lastTick = -1;
  private cell = 64;
  private ox = 0;
  private oy = 0;
  private pointer = { x: 0, y: 0, inside: false };
  private drag: { from: string; moved: boolean; sx: number; sy: number } | null = null;
  private sim: Sim | null = null;
  private time = 0;

  constructor(
    private view: ViewState,
    private events: RendererEvents,
  ) {}

  async init(el: HTMLElement): Promise<void> {
    await this.app.init({
      background: COLORS.bg,
      resizeTo: el,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
    });
    el.appendChild(this.app.canvas);
    const glow = new Container();
    glow.blendMode = 'add';
    glow.addChild(this.linkG, this.packetG, this.fxG);
    this.app.stage.addChild(this.gridG, glow, this.nodeG, this.labels);
    this.app.stage.eventMode = 'static';
    this.app.stage.hitArea = this.app.screen;
    this.app.stage.on('pointermove', (e) => {
      this.pointer = { x: e.global.x, y: e.global.y, inside: true };
      if (this.drag && Math.hypot(e.global.x - this.drag.sx, e.global.y - this.drag.sy) > 6) this.drag.moved = true;
    });
    this.app.stage.on('pointerleave', () => (this.pointer.inside = false));
    this.app.stage.on('pointerdown', (e) => this.pointerDown(e.global.x, e.global.y));
    this.app.stage.on('pointerup', (e) => this.pointerUp(e.global.x, e.global.y));
    this.app.stage.on('pointerupoutside', () => (this.drag = null));
  }

  setSim(sim: Sim): void {
    if (sim.level !== this.sim?.level) this.bottom = MARGIN.bottom;
    this.sim = sim;
    for (const { name, info } of this.labelTexts.values()) {
      name.destroy();
      info.destroy();
    }
    this.labelTexts.clear();
    for (const text of this.noteTexts.values()) text.destroy();
    this.noteTexts.clear();
    this.sparks = [];
    this.lastTick = -1;
  }

  /** Keep the board clear of a bottom bar this tall. Only grows during a level, so the board does not jump every phase. */
  reserveBottom(px: number): void {
    this.bottom = Math.max(this.bottom, px);
  }

  /** Re-create text labels (e.g. after a language switch). */
  refreshLabels(): void {
    if (this.sim) this.setSim(this.sim);
  }

  // ------------------------------------------------------------ input

  private inGrid(x: number, y: number): boolean {
    const { w, h } = this.sim!.level.grid;
    return x >= 0 && y >= 0 && x < w && y < h;
  }

  private toCell(px: number, py: number): { x: number; y: number } {
    return { x: Math.floor((px - this.ox) / this.cell), y: Math.floor((py - this.oy) / this.cell) };
  }

  /**
   * Center of a node's icon. The icon sits in the upper part of its cell so the two label lines
   * below it stay inside the same cell and never overlap a neighbour directly underneath.
   */
  private center(n: { x: number; y: number }): { x: number; y: number } {
    return { x: this.ox + (n.x + 0.5) * this.cell, y: this.oy + (n.y + 0.5 - NODE_OFFSET) * this.cell };
  }

  private pointerDown(px: number, py: number): void {
    const sim = this.sim;
    if (!sim) return;
    const c = this.toCell(px, py);
    const node = sim.nodeAt(c.x, c.y);
    // Also while placing: right after a build the next gesture is usually to link the new node.
    if (node) this.drag = { from: node.id, moved: false, sx: px, sy: py };
  }

  private pointerUp(px: number, py: number): void {
    const sim = this.sim;
    if (!sim) return;
    const c = this.toCell(px, py);
    const node = sim.nodeAt(c.x, c.y);
    const drag = this.drag;
    this.drag = null;
    if (drag?.moved) {
      this.view.placing = null;
      // drop on another node: connect; drop on an empty cell: move
      if (node && node.id !== drag.from) this.events.onConnect(drag.from, node.id);
      else if (!node && this.inGrid(c.x, c.y)) this.events.onMove(drag.from, c.x, c.y);
      return;
    }
    if (node) return this.events.onNodeClick(node.id);
    // Placing wins over links: a component often goes into the cell a link passes through.
    if (this.view.placing && this.inGrid(c.x, c.y)) return this.events.onCellClick(c.x, c.y);
    const link = this.linkAt(px, py);
    if (link) return this.events.onLinkClick(link);
    this.events.onEmptyClick();
  }

  private linkAt(px: number, py: number): string | null {
    const sim = this.sim!;
    let best: string | null = null;
    let bestD = 8;
    for (const l of sim.state.links) {
      const a = sim.node(l.from);
      const b = sim.node(l.to);
      if (!a || !b) continue;
      const d = distToSegment(px, py, this.center(a), this.center(b));
      if (d < bestD) {
        bestD = d;
        best = l.id;
      }
    }
    return best;
  }

  // ------------------------------------------------------------ drawing

  private layout(): void {
    const sim = this.sim!;
    const { w, h } = sim.level.grid;
    const { left, right } = this.app.screen.width >= SIDE_PANELS.minWidth ? SIDE_PANELS : MARGIN;
    const sw = this.app.screen.width - left - right;
    const sh = this.app.screen.height - MARGIN.top - this.bottom;
    this.cell = Math.max(28, Math.floor(Math.min(sw / w, sh / h, 96)));
    this.ox = Math.round(left + (sw - this.cell * w) / 2);
    this.oy = Math.round(MARGIN.top + (sh - this.cell * h) / 2);
  }

  /** Draw a frame. `alpha` is the fraction of the current sim tick elapsed (for interpolation). */
  render(alpha: number, dtSec: number): void {
    const sim = this.sim;
    if (!sim) return;
    this.time += dtSec;
    this.layout();
    this.noteSeen.clear();
    this.drawGrid();
    this.drawLinks();
    this.drawPackets(alpha);
    this.drawNodes();
    this.dropUnusedNotes();
    this.updateSparks(dtSec);
    this.lastTick = sim.state.tick;
  }

  private drawGrid(): void {
    const sim = this.sim!;
    const g = this.gridG.clear();
    const { w, h } = sim.level.grid;
    const c = this.cell;
    g.roundRect(this.ox - 8, this.oy - 8, w * c + 16, h * c + 16, 12).stroke({ width: 1, color: COLORS.gridLine, alpha: 0.6 });
    sim.level.regions?.forEach((r, i) => {
      const x = this.ox + r.x * c + 3;
      const y = this.oy + r.y * c + 3;
      const color = REGION_COLORS[i % REGION_COLORS.length]!;
      g.roundRect(x, y, r.w * c - 6, r.h * c - 6, 10).fill({ color, alpha: 0.06 }).stroke({ width: 1, color, alpha: 0.35 });
      this.note(`region:${r.id}`, t(r.nameKey), x + 8, y + 4, color, [0, 0]);
    });
    for (let x = 0; x <= w; x++) for (let y = 0; y <= h; y++) g.circle(this.ox + x * c, this.oy + y * c, 1.2).fill({ color: COLORS.gridDot });
    // placement ghost
    if (this.view.placing && this.pointer.inside) {
      const p = this.toCell(this.pointer.x, this.pointer.y);
      if (p.x >= 0 && p.y >= 0 && p.x < w && p.y < h) {
        const free = !sim.nodeAt(p.x, p.y);
        g.roundRect(this.ox + p.x * c + 6, this.oy + p.y * c + 6, c - 12, c - 12, 8).stroke({
          width: 2,
          color: free ? COLORS.cyan : COLORS.red,
          alpha: 0.7,
        });
      }
    }
  }

  private drawLinks(): void {
    const sim = this.sim!;
    const g = this.linkG.clear();
    const r = this.cell * (NODE_SIZE / 2 + 0.03);
    // Link labels must not cover each other or the nodes and their text.
    const taken: Rect[] = sim.state.nodes.map((n) => {
      const c = this.center(n);
      const half = this.cell * (NODE_SIZE / 2);
      return { x0: c.x - this.cell * 0.4, x1: c.x + this.cell * 0.4, y0: c.y - half, y1: c.y + half + this.cell * 0.32 };
    });
    for (const l of sim.state.links) {
      const a = sim.node(l.from);
      const b = sim.node(l.to);
      if (!a || !b) continue;
      const p = this.center(a);
      const q = this.center(b);
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const x0 = p.x + ux * r;
      const y0 = p.y + uy * r;
      const x1 = q.x - ux * (r + 4);
      const y1 = q.y - uy * (r + 4);
      const selected = this.view.selectedLink === l.id;
      const info = sim.linkInfo(l);
      const color = b.down || info?.broken ? COLORS.red : selected ? COLORS.white : COLORS.cyan;
      const width = 1.5 + Math.min(4, Math.log10(1 + l.flow));
      g.moveTo(x0, y0).lineTo(x1, y1).stroke({ width: width + 6, color, alpha: 0.08 });
      g.moveTo(x0, y0).lineTo(x1, y1).stroke({ width, color, alpha: selected ? 0.9 : 0.45 });
      let mx = (x0 + x1) / 2;
      let my = (y0 + y1) / 2;
      const lift = info?.broken ? 10 : 4;
      if (info?.label) {
        const text = this.note(`link:${l.id}`, t(info.label.key, info.label.params), mx, my - lift, info.broken ? COLORS.red : COLORS.textDim);
        const spot = freeSpot(x0, y0, x1, y1, lift, text.width, text.height, taken);
        mx = spot.x;
        my = spot.y;
        text.position.set(mx, my - lift);
      }
      if (info?.broken) {
        const k = 7;
        g.moveTo(mx - k, my - k).lineTo(mx + k, my + k).moveTo(mx + k, my - k).lineTo(mx - k, my + k).stroke({ width: 3, color: COLORS.red });
      }
      // arrow head
      const ah = 7;
      g.moveTo(x1, y1)
        .lineTo(x1 - ux * ah - uy * ah * 0.6, y1 - uy * ah + ux * ah * 0.6)
        .lineTo(x1 - ux * ah + uy * ah * 0.6, y1 - uy * ah - ux * ah * 0.6)
        .closePath()
        .fill({ color, alpha: 0.7 });
    }
    this.drawVirtualLinks(g, r);
    // connection preview while dragging
    if (this.drag?.moved) {
      const from = sim.node(this.drag.from);
      if (from) {
        const c = this.toCell(this.pointer.x, this.pointer.y);
        const target = sim.nodeAt(c.x, c.y);
        if (!target && this.inGrid(c.x, c.y)) {
          // empty cell: show where the node would move
          const q = this.center(c);
          const sz = this.cell * NODE_SIZE;
          g.roundRect(q.x - sz / 2, q.y - sz / 2, sz, sz, 10).stroke({ width: 2, color: COLORS.white, alpha: 0.45 });
        } else {
          const p = this.center(from);
          g.moveTo(p.x, p.y).lineTo(this.pointer.x, this.pointer.y).stroke({ width: 2, color: COLORS.white, alpha: 0.5 });
        }
      }
    }
  }

  /** Calls that do not use a player link (webhooks, ...): dashed, with dots while requests flow. */
  private drawVirtualLinks(g: Graphics, r: number): void {
    const sim = this.sim!;
    for (const l of sim.virtualLinks()) {
      const a = sim.node(l.from);
      const b = sim.node(l.to);
      if (!a || !b) continue;
      const p = this.center(a);
      const q = this.center(b);
      const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      const ux = (q.x - p.x) / len;
      const uy = (q.y - p.y) / len;
      const at = (d: number) => ({ x: p.x + ux * d, y: p.y + uy * d });
      const end = len - r - 4;
      const dash = { width: 1.5, color: COLORS.amber, alpha: 0.6 };
      for (let d = r; d < end; d += 11) {
        const s = at(d);
        const e = at(Math.min(d + 6, end));
        g.moveTo(s.x, s.y).lineTo(e.x, e.y).stroke(dash);
      }
      const tip = at(end);
      const ah = 7;
      g.moveTo(tip.x, tip.y)
        .lineTo(tip.x - ux * ah - uy * ah * 0.6, tip.y - uy * ah + ux * ah * 0.6)
        .lineTo(tip.x - ux * ah + uy * ah * 0.6, tip.y - uy * ah - ux * ah * 0.6)
        .closePath()
        .fill({ color: COLORS.amber, alpha: 0.7 });
      if (l.flow > 0.5) {
        const dots = Math.max(1, Math.min(5, Math.round(Math.log2(1 + l.flow))));
        for (let i = 0; i < dots; i++) {
          const o = at(r + (((sim.state.tick * 0.05 + i / dots) % 1) * (end - r)));
          g.circle(o.x, o.y, 2.2).fill({ color: COLORS.amber, alpha: 0.95 });
        }
      }
      const mid = at((r + end) / 2);
      this.note(`call:${l.from}>${l.to}:${l.labelKey}`, t(l.labelKey), mid.x, mid.y - 4, COLORS.amber);
    }
  }

  /** Show a small text this frame. Texts not requested again in the next frame are removed. */
  private note(key: string, value: string, x: number, y: number, color: number, anchor: [number, number] = [0.5, 1]): Text {
    let text = this.noteTexts.get(key);
    if (!text) {
      text = new Text({ text: value, style: { fontFamily: FONT_SANS, fontSize: 11, fill: color, stroke: LABEL_OUTLINE } });
      text.anchor.set(...anchor);
      this.labels.addChild(text);
      this.noteTexts.set(key, text);
    }
    if (text.text !== value) text.text = value;
    if (text.style.fill !== color) text.style.fill = color;
    text.position.set(x, y);
    this.noteSeen.add(key);
    return text;
  }

  private dropUnusedNotes(): void {
    for (const [key, text] of this.noteTexts) {
      if (this.noteSeen.has(key)) continue;
      text.destroy();
      this.noteTexts.delete(key);
    }
  }

  private drawPackets(alpha: number): void {
    const sim = this.sim!;
    const g = this.packetG.clear();
    const slo = sim.level.slo.latencyMs;
    for (const b of sim.state.transit) {
      const a = sim.node(b.from);
      const z = sim.node(b.to);
      if (!a || !z) continue;
      const p = this.center(a);
      const q = this.center(z);
      const f = Math.min(1, (b.progress + alpha) / HOP_TICKS);
      // A batch is drawn as a few dots; more requests, more dots.
      const dots = Math.max(1, Math.min(5, Math.round(Math.log2(1 + b.count))));
      const color = isHostile(sim.content, b.type) ? COLORS.hostile : latencyColor(b.latencyMs + b.jitterMs, slo);
      const nx = -(q.y - p.y);
      const ny = q.x - p.x;
      const nl = Math.hypot(nx, ny) || 1;
      for (let i = 0; i < dots; i++) {
        const ff = Math.max(0, Math.min(1, f - i * 0.04));
        const off = (((i * 37) % 7) - 3) * 1.6;
        const x = p.x + (q.x - p.x) * ff + (nx / nl) * off;
        const y = p.y + (q.y - p.y) * ff + (ny / nl) * off;
        g.circle(x, y, 4.5).fill({ color, alpha: 0.18 });
        g.circle(x, y, 1.8).fill({ color, alpha: 0.95 });
      }
    }
  }

  private drawNodes(): void {
    const sim = this.sim!;
    const g = this.nodeG.clear();
    const c = this.cell;
    const slo = sim.level.slo.latencyMs;
    const seen = new Set<string>();
    const newTick = sim.state.tick !== this.lastTick;
    for (const n of sim.state.nodes) {
      seen.add(n.id);
      const def = sim.comp(n);
      const { x, y } = this.center(n);
      const s = c * NODE_SIZE;
      const selected = this.view.selectedNode === n.id;
      const seenByPlayer = sim.observed(n);
      const latency = sim.serviceMs(n) + n.waitMs;
      const color = n.down ? COLORS.dim : def.source ? COLORS.cyan : !seenByPlayer ? COLORS.dim : latencyColor(latency, slo);
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 4 + n.x);
      // glow halo grows with queueing pressure (hidden without telemetry)
      const pressure = def.source || !seenByPlayer ? 0 : Math.min(1, n.waitMs / slo);
      g.roundRect(x - s / 2 - 6, y - s / 2 - 6, s + 12, s + 12, 14).fill({ color, alpha: 0.05 + 0.12 * pressure * (0.6 + 0.4 * pulse) });
      if (def.source) {
        g.circle(x, y, s * 0.5).fill({ color: COLORS.panel }).stroke({ width: 2, color, alpha: 0.9 });
        g.ellipse(x, y, s * 0.5, s * 0.19).stroke({ width: 1, color, alpha: 0.5 });
        g.ellipse(x, y, s * 0.19, s * 0.5).stroke({ width: 1, color, alpha: 0.5 });
      } else {
        g.roundRect(x - s / 2, y - s / 2, s, s, 10).fill({ color: COLORS.panel }).stroke({
          width: selected ? 3 : 2,
          color: selected ? COLORS.white : color,
          alpha: 0.95,
        });
        // utilization bar
        const load = seenByPlayer ? Math.min(1, n.load) : 0;
        const bw = s - 14;
        g.roundRect(x - bw / 2, y + s / 2 - 11, bw, 4, 2).fill({ color: COLORS.gridLine });
        if (load > 0) g.roundRect(x - bw / 2, y + s / 2 - 11, bw * load, 4, 2).fill({ color: lerpColor(COLORS.cyan, COLORS.red, load ** 3) });
        // queue fill rising from the bottom
        const qcap = Math.max(1, sim.queueLimit(n));
        const qf = seenByPlayer ? Math.min(1, n.queued / qcap) : 0;
        if (qf > 0.001) g.roundRect(x - s / 2 + 3, y + s / 2 - 3 - (s - 6) * qf, s - 6, (s - 6) * qf, 6).fill({ color: COLORS.red, alpha: 0.18 });
        // tier pips, or one pip per instance (dim while warming up) for autoscaling groups
        const as = autoscaleState(n);
        if (def.autoscale && as) {
          const total = as.instances + as.pending.length;
          for (let i = 0; i < total; i++) {
            g.rect(x - s / 2 + 5 + (i % 5) * 6, y - s / 2 + 5 + Math.floor(i / 5) * 5, 4, 3).fill({ color, alpha: i < as.instances ? 1 : 0.3 });
          }
        } else if (def.tiers.length > 1) {
          for (let i = 0; i < def.tiers.length; i++) {
            g.circle(x - (def.tiers.length - 1) * 4 + i * 8, y - s / 2 + 8, 2.2).fill({ color: i <= n.tier ? color : COLORS.gridLine });
          }
        }
        (ICONS[def.id] ?? genericIcon)(g, x, y, s, color);
        if (n.down) {
          const k = s * 0.3;
          g.moveTo(x - k, y - k).lineTo(x + k, y + k).moveTo(x + k, y - k).lineTo(x - k, y + k).stroke({ width: 3, color: COLORS.red });
        }
      }
      if (newTick && n.failedTick > 0) this.spawnSparks(x, y, n.failedTick);
      this.updateLabel(n, x, y + s / 2 + 2, color);
    }
    for (const [id, l] of this.labelTexts) {
      if (seen.has(id)) continue;
      l.name.destroy();
      l.info.destroy();
      this.labelTexts.delete(id);
    }
  }

  private updateLabel(n: NodeState, x: number, y: number, color: number): void {
    const sim = this.sim!;
    let l = this.labelTexts.get(n.id);
    if (!l) {
      const name = new Text({ text: t(sim.comp(n).nameKey), style: { fontFamily: FONT_SANS, fontSize: 13, fontWeight: '600', fill: COLORS.text, stroke: LABEL_OUTLINE } });
      const info = new Text({ text: '', style: { fontFamily: FONT_SANS, fontSize: 11, fill: COLORS.textDim, stroke: LABEL_OUTLINE } });
      name.anchor.set(0.5, 0);
      info.anchor.set(0.5, 0);
      this.labels.addChild(name, info);
      l = { name, info };
      this.labelTexts.set(n.id, l);
    }
    // Two lines that must fit in the rest of the cell: scale with the cell size.
    const nameSize = Math.max(9, Math.min(13, Math.round(this.cell * 0.15)));
    const infoSize = Math.max(8, Math.min(11, Math.round(this.cell * 0.13)));
    if (l.name.style.fontSize !== nameSize) l.name.style.fontSize = nameSize;
    if (l.info.style.fontSize !== infoSize) l.info.style.fontSize = infoSize;
    l.name.position.set(x, y);
    const def = sim.comp(n);
    let info = '';
    const wave = sim.state.phase === 'wave';
    const hit = def.tiers[n.tier]!.hitRatio;
    const custom = sim.nodeInfo(n);
    const as = autoscaleState(n);
    if (n.down) info = t('ui.down');
    else if (def.source) info = '';
    else if (wave && !sim.observed(n)) info = t('ui.unobserved');
    else if (custom) info = t(custom.key, custom.params);
    else if (isStandalone(def)) info = '';
    else if (hit !== undefined) info = t('ui.hitRatio', { v: `${Math.round(hit * 100)}%` });
    else if (def.autoscale && !wave) info = `${String(n.config.minInstances ?? def.autoscale.defaultMin)}–${def.autoscale.maxInstances} × ${def.autoscale.unitCapacity} QPS`;
    else if (wave) {
      const util = Math.round((n.arrivalRate / Math.max(1e-9, sim.capacity(n))) * 100);
      info = `${Math.round(sim.serviceMs(n) + n.waitMs)} ms · ${util}%` + (as ? ` · ×${as.instances}${as.pending.length ? `+${as.pending.length}` : ''}` : '');
    } else info = `${def.tiers[n.tier]!.capacity} QPS`;
    if (l.info.text !== info) l.info.text = info;
    l.info.style.fill = n.down ? COLORS.red : sim.state.phase === 'wave' ? color : COLORS.textDim;
    l.info.position.set(x, y + nameSize * 1.25);
  }

  private spawnSparks(x: number, y: number, count: number): void {
    const k = Math.min(6, Math.ceil(Math.log2(1 + count)));
    for (let i = 0; i < k; i++) {
      // Visual-only randomness: allowed outside the sim.
      const a = Math.random() * Math.PI * 2;
      const v = 30 + Math.random() * 60;
      this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.6, color: COLORS.red });
    }
  }

  private updateSparks(dt: number): void {
    const g = this.fxG.clear();
    this.sparks = this.sparks.filter((s) => (s.life -= dt) > 0);
    for (const s of this.sparks) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      g.circle(s.x, s.y, 2).fill({ color: s.color, alpha: Math.min(1, s.life * 2) });
    }
  }
}

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Point on a link where a w x h label sitting `lift` above it covers the least, trying the middle first. */
function freeSpot(x0: number, y0: number, x1: number, y1: number, lift: number, w: number, h: number, taken: Rect[]): { x: number; y: number } {
  let best = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  let least = Infinity;
  let rect: Rect | undefined;
  for (const f of [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82]) {
    const x = x0 + (x1 - x0) * f;
    const y = y0 + (y1 - y0) * f;
    const c = { x0: x - w / 2, x1: x + w / 2, y0: y - lift - h, y1: y - lift };
    let covered = 0;
    for (const o of taken) covered += Math.max(0, Math.min(c.x1, o.x1) - Math.max(c.x0, o.x0)) * Math.max(0, Math.min(c.y1, o.y1) - Math.max(c.y0, o.y0));
    if (covered >= least) continue;
    least = covered;
    best = { x, y };
    rect = c;
    if (covered === 0) break;
  }
  if (rect) taken.push(rect);
  return best;
}

function distToSegment(px: number, py: number, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy || 1;
  const f = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / l2));
  return Math.hypot(px - (a.x + f * dx), py - (a.y + f * dy));
}
