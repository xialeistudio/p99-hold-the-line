import type { IconDraw } from './icons';
import { arcAt } from './draw';

type G = Parameters<IconDraw>[0];
const stroke = (color: number, alpha = 0.85, width = 1.5) => ({ width, color, alpha });

/** Two globe meridians: marks a component as geographic. */
const globe = (g: G, x: number, y: number, r: number, color: number, alpha = 0.85): void => {
  g.circle(x, y, r).stroke(stroke(color, alpha));
  g.ellipse(x, y, r * 0.42, r).stroke(stroke(color, alpha * 0.6, 1));
  g.moveTo(x - r, y).lineTo(x + r, y).stroke(stroke(color, alpha * 0.6, 1));
};

const proxy: IconDraw = (g, x, y, s, color) => {
  const k = s * 0.2;
  globe(g, x - k * 0.7, y - 3, k * 0.55, color);
  for (const dy of [-1, 1]) {
    g.moveTo(x - k * 0.1, y - 3).lineTo(x + k * 1.1, y - 3 + dy * k * 0.75).stroke(stroke(color));
    g.circle(x + k * 1.1, y - 3 + dy * k * 0.75, 2.2).fill({ color, alpha: dy < 0 ? 1 : 0.5 });
  }
};

/** A database cylinder with a globe on its side. */
const database: IconDraw = (g, x, y, s, color) => {
  const k = s * 0.22;
  g.ellipse(x, y - k * 0.75, k, k * 0.32).stroke(stroke(color));
  g.moveTo(x - k, y - k * 0.75).lineTo(x - k, y + k * 0.65).stroke(stroke(color));
  g.moveTo(x + k, y - k * 0.75).lineTo(x + k, y + k * 0.65).stroke(stroke(color));
  arcAt(g, x, y + k * 0.65, k, 0, Math.PI).stroke(stroke(color));
  globe(g, x, y + k * 0.3, k * 0.5, color, 0.7);
};

/** A walled box with an app (square) and its data (disc). */
const cell = (g: G, x: number, y: number, k: number, color: number): void => {
  g.roundRect(x - k, y - k * 0.8, k * 2, k * 1.6, 4).stroke(stroke(color));
  g.rect(x - k * 0.65, y - k * 0.3, k * 0.5, k * 0.6).fill({ color, alpha: 0.9 });
  g.ellipse(x + k * 0.4, y - k * 0.2, k * 0.28, k * 0.12).stroke(stroke(color, 0.9, 1.2));
  g.moveTo(x + k * 0.12, y - k * 0.2).lineTo(x + k * 0.12, y + k * 0.25).moveTo(x + k * 0.68, y - k * 0.2).lineTo(x + k * 0.68, y + k * 0.25).stroke(stroke(color, 0.9, 1.2));
  arcAt(g, x + k * 0.4, y + k * 0.25, k * 0.28, 0, Math.PI).stroke(stroke(color, 0.9, 1.2));
};

/** Icons for the chapter 9 components (spread into ICONS in icons.ts). */
export const CH9_ICONS: Record<string, IconDraw> = {
  // A mast close to the users.
  'geo-pop': (g, x, y, s, color) => {
    const k = s * 0.2;
    g.moveTo(x, y - k * 0.5).lineTo(x - k * 0.6, y + k).moveTo(x, y - k * 0.5).lineTo(x + k * 0.6, y + k).stroke(stroke(color));
    g.circle(x, y - k * 0.6, 2.2).fill({ color });
    for (const r of [0.7, 1.15]) {
      arcAt(g, x, y - k * 0.6, k * r, -Math.PI * 0.25, Math.PI * 0.25).stroke(stroke(color, 0.7));
      arcAt(g, x, y - k * 0.6, k * r, Math.PI * 0.75, Math.PI * 1.25).stroke(stroke(color, 0.7));
    }
  },
  'geo-proxy': proxy,
  'geo-proxy-basic': proxy,
  // The proxy with a gap in one of its lines.
  'geo-proxy-cap': (g, x, y, s, color) => {
    const k = s * 0.2;
    globe(g, x - k * 0.7, y - 3, k * 0.55, color);
    g.moveTo(x - k * 0.1, y - 3).lineTo(x + k * 1.1, y - 3 - k * 0.75).stroke(stroke(color));
    g.circle(x + k * 1.1, y - 3 - k * 0.75, 2.2).fill({ color });
    g.moveTo(x - k * 0.1, y - 3).lineTo(x + k * 0.3, y - 3 + k * 0.25).moveTo(x + k * 0.75, y - 3 + k * 0.53).lineTo(x + k * 1.1, y - 3 + k * 0.75).stroke(stroke(color));
    g.circle(x + k * 1.1, y - 3 + k * 0.75, 2.2).stroke(stroke(color));
  },
  // Queued slips under a clock.
  'geo-pending': (g, x, y, s, color) => {
    const k = s * 0.2;
    for (let i = 0; i < 3; i++) g.roundRect(x - k * 1.15 + i * k * 0.8, y + k * 0.05, k * 0.6, k * 0.8, 2).stroke(stroke(color, 0.9 - i * 0.2));
    g.circle(x, y - k * 0.65, k * 0.48).stroke(stroke(color));
    g.moveTo(x, y - k * 0.95).lineTo(x, y - k * 0.65).lineTo(x + k * 0.25, y - k * 0.55).stroke(stroke(color, 1, 1.2));
  },
  'geo-db': database,
  'geo-db-l': database,
  // Three copies voting: two filled, one open.
  'geo-group': (g, x, y, s, color) => {
    const k = s * 0.19;
    const at = [[0, -1], [-0.95, 0.65], [0.95, 0.65]] as const;
    g.moveTo(x, y - 3 - k).lineTo(x - k * 0.95, y - 3 + k * 0.65).lineTo(x + k * 0.95, y - 3 + k * 0.65).closePath().stroke(stroke(color, 0.4, 1));
    at.forEach(([dx, dy], i) => {
      const c = g.circle(x + dx * k, y - 3 + dy * k, 4);
      if (i < 2) c.fill({ color });
      else c.stroke(stroke(color));
    });
  },
  // An eye that votes: a ballot tick, no cylinder.
  'geo-witness': (g, x, y, s, color) => {
    const k = s * 0.2;
    g.moveTo(x - k * 1.1, y - 3).quadraticCurveTo(x, y - 3 - k * 1.1, x + k * 1.1, y - 3).quadraticCurveTo(x, y - 3 + k * 1.1, x - k * 1.1, y - 3).stroke(stroke(color));
    g.moveTo(x - k * 0.3, y - 3).lineTo(x - k * 0.05, y - 3 + k * 0.25).lineTo(x + k * 0.35, y - 3 - k * 0.25).stroke(stroke(color, 1, 2));
  },
  // Two seats, one crown between them.
  'geo-group-ha': (g, x, y, s, color) => {
    const k = s * 0.19;
    for (const dx of [-1, 1]) g.circle(x + dx * k * 0.9, y + k * 0.55, 4.5).stroke(stroke(color, dx < 0 ? 1 : 0.5));
    g.moveTo(x - k * 0.55, y - k * 0.2).lineTo(x - k * 0.6, y - k).lineTo(x - k * 0.25, y - k * 0.6).lineTo(x, y - k * 1.1).lineTo(x + k * 0.25, y - k * 0.6).lineTo(x + k * 0.6, y - k).lineTo(x + k * 0.55, y - k * 0.2).closePath().fill({ color, alpha: 0.85 });
    g.moveTo(x - k * 0.45, y + k * 0.55).lineTo(x + k * 0.45, y + k * 0.55).stroke(stroke(color, 0.5, 1));
  },
  // One line in, three cells out.
  'geo-cell-router': (g, x, y, s, color) => {
    const k = s * 0.2;
    g.moveTo(x - k * 1.2, y - 3).lineTo(x - k * 0.2, y - 3).stroke(stroke(color));
    for (const dy of [-0.85, 0, 0.85]) {
      g.moveTo(x - k * 0.2, y - 3).lineTo(x + k * 0.6, y - 3 + dy * k).stroke(stroke(color, dy === 0 ? 1 : 0.5));
      g.rect(x + k * 0.6, y - 3 + dy * k - 3, 6, 6).stroke(stroke(color, dy === 0 ? 1 : 0.5));
    }
  },
  'geo-cell': (g, x, y, s, color) => cell(g, x, y - 2, s * 0.21, color),
  'geo-monolith': (g, x, y, s, color) => {
    cell(g, x, y - 2, s * 0.21, color);
    g.roundRect(x - s * 0.26, y - 2 - s * 0.22, s * 0.52, s * 0.44, 5).stroke(stroke(color, 0.5, 1));
  },
  // A globe with a compass needle.
  'geo-dns': (g, x, y, s, color) => {
    const k = s * 0.21;
    globe(g, x, y - 2, k, color, 0.6);
    g.moveTo(x - k * 0.4, y - 2 + k * 0.45).lineTo(x - k * 0.05, y - 2 - k * 0.25).lineTo(x + k * 0.5, y - 2 - k * 0.55).lineTo(x + k * 0.1, y - 2 + k * 0.15).closePath().fill({ color });
  },
  // Running instances, and the outline of one that is not there yet.
  'geo-asg': (g, x, y, s, color) => {
    const k = s * 0.2;
    for (let i = 0; i < 3; i++) {
      const r = g.roundRect(x - k * 1.15 + i * k * 0.85, y - k * 0.6, k * 0.6, k * 1.2, 2);
      if (i < 2) r.fill({ color, alpha: 0.8 });
      else r.stroke(stroke(color, 0.6));
    }
  },
};
