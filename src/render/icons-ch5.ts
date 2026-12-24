import type { IconDraw } from './icons';
import { arcAt } from './draw';

const stroke = (color: number, alpha = 0.85, width = 1.5) => ({ width, color, alpha });

/** Chapter 5 icons: instrumented services, shard pool, tracer, alert manager, probe, edge. */
export const CH5_ICONS: Record<string, IconDraw> = {
  // server rack with a small gauge dial
  'obs-app'(g, x, y, s, color) {
    const k = s * 0.22;
    for (let i = -1; i <= 1; i += 2) g.roundRect(x - k, y - 4 + i * k * 0.7 - k * 0.25, k * 1.6, k * 0.5, 2).stroke(stroke(color));
    g.circle(x + k * 0.9, y - 4 + k * 0.1, k * 0.55).stroke(stroke(color));
    g.moveTo(x + k * 0.9, y - 4 + k * 0.1).lineTo(x + k * 1.2, y - 4 - k * 0.25).stroke(stroke(color, 1, 1.2));
  },
  // cylinder with a gauge dial
  'obs-db'(g, x, y, s, color) {
    const k = s * 0.2;
    const cx = x - k * 0.4;
    g.ellipse(cx, y - k * 0.7, k, k * 0.35).stroke(stroke(color));
    g.moveTo(cx - k, y - k * 0.7).lineTo(cx - k, y + k * 0.7).stroke(stroke(color));
    g.moveTo(cx + k, y - k * 0.7).lineTo(cx + k, y + k * 0.7).stroke(stroke(color));
    arcAt(g, cx, y + k * 0.7, k, 0, Math.PI).stroke(stroke(color));
    g.circle(x + k * 1.1, y - k * 0.1, k * 0.5).stroke(stroke(color, 1, 1.2));
  },
  // a grid of small cylinders: many shards
  'shard-pool'(g, x, y, s, color) {
    const k = s * 0.07;
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const cx = x + (i - 1) * k * 3.2;
        const cy = y - 4 + (j - 1) * k * 3.2;
        g.ellipse(cx, cy - k * 0.5, k, k * 0.45).stroke(stroke(color, 0.9, 1.1));
        g.moveTo(cx - k, cy - k * 0.5).lineTo(cx - k, cy + k * 0.6).stroke(stroke(color, 0.7, 1));
        g.moveTo(cx + k, cy - k * 0.5).lineTo(cx + k, cy + k * 0.6).stroke(stroke(color, 0.7, 1));
      }
    }
  },
  // trace waterfall: staggered spans
  tracer(g, x, y, s, color) {
    const k = s * 0.22;
    const rows: Array<[number, number]> = [[-1, 2], [-0.4, 1.4], [0.2, 1], [0.8, 0.6]];
    rows.forEach(([off, len], i) => {
      g.roundRect(x - k + off * k * 0.9, y - 4 - k * 0.9 + i * k * 0.55, len * k * 0.9, k * 0.3, 1.5).fill({ color, alpha: 0.55 + i * 0.1 });
    });
  },
  // bell
  alertmgr(g, x, y, s, color) {
    const k = s * 0.22;
    g.moveTo(x - k, y + k * 0.5)
      .lineTo(x - k, y - k * 0.1)
      .arc(x, y - k * 0.1, k, Math.PI, 0)
      .lineTo(x + k, y + k * 0.5)
      .closePath()
      .stroke(stroke(color));
    g.moveTo(x - k * 1.2, y + k * 0.5).lineTo(x + k * 1.2, y + k * 0.5).stroke(stroke(color));
    g.circle(x, y + k * 0.95, 2).fill({ color });
  },
  // radar: external viewpoint
  probe(g, x, y, s, color) {
    const k = s * 0.22;
    g.circle(x, y - 3, k).stroke(stroke(color, 0.5));
    g.circle(x, y - 3, k * 0.55).stroke(stroke(color, 0.7));
    g.moveTo(x, y - 3).lineTo(x + k * 0.9, y - 3 - k * 0.6).stroke(stroke(color, 1));
    g.circle(x + k * 0.9, y - 3 - k * 0.6, 2).fill({ color });
  },
  // shield: TLS / CDN edge
  edge(g, x, y, s, color) {
    const k = s * 0.22;
    g.moveTo(x, y - 3 - k)
      .lineTo(x + k, y - 3 - k * 0.5)
      .lineTo(x + k * 0.8, y - 3 + k * 0.5)
      .lineTo(x, y - 3 + k)
      .lineTo(x - k * 0.8, y - 3 + k * 0.5)
      .lineTo(x - k, y - 3 - k * 0.5)
      .closePath()
      .stroke(stroke(color));
    g.moveTo(x - k * 0.35, y - 3).lineTo(x - k * 0.05, y - 3 + k * 0.3).lineTo(x + k * 0.4, y - 3 - k * 0.3).stroke(stroke(color, 1, 1.3));
  },
};
