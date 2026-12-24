import type { IconDraw } from './icons';
import { arcAt } from './draw';

type G = Parameters<IconDraw>[0];
const stroke = (color: number, alpha = 0.85, width = 1.5) => ({ width, color, alpha });

const shieldShape = (g: G, x: number, y: number, k: number): G =>
  g.moveTo(x, y - k).lineTo(x + k * 0.85, y - k * 0.6).lineTo(x + k * 0.75, y + k * 0.3).lineTo(x, y + k).lineTo(x - k * 0.75, y + k * 0.3).lineTo(x - k * 0.85, y - k * 0.6).closePath();

const serverBox = (g: G, x: number, y: number, k: number, color: number): void => {
  for (const dy of [-0.55, 0.15]) {
    g.roundRect(x - k, y + dy * k, k * 2, k * 0.55, 2).stroke(stroke(color));
    g.circle(x + k * 0.65, y + (dy + 0.27) * k, 1.4).fill({ color });
  }
};

const cylinder = (g: G, x: number, y: number, k: number, color: number): void => {
  g.ellipse(x, y - k * 0.7, k, k * 0.35).stroke(stroke(color));
  g.moveTo(x - k, y - k * 0.7).lineTo(x - k, y + k * 0.7).stroke(stroke(color));
  g.moveTo(x + k, y - k * 0.7).lineTo(x + k, y + k * 0.7).stroke(stroke(color));
  arcAt(g, x, y + k * 0.7, k, 0, Math.PI).stroke(stroke(color));
};

/** A person: head and shoulders. */
const person = (g: G, x: number, y: number, k: number, color: number, alpha = 0.85): void => {
  g.circle(x, y - k * 0.45, k * 0.38).stroke(stroke(color, alpha));
  arcAt(g, x, y + k * 0.7, k * 0.7, Math.PI, Math.PI * 2).stroke(stroke(color, alpha));
};

/** Icons for the chapter 8 components (spread into ICONS in icons.ts). */
export const CH8_ICONS: Record<string, IconDraw> = {
  // A doorway.
  'id-gateway': (g, x, y, s, color) => {
    const k = s * 0.2;
    g.moveTo(x - k * 0.8, y + k).lineTo(x - k * 0.8, y - k * 0.3).stroke(stroke(color));
    arcAt(g, x, y - k * 0.3, k * 0.8, Math.PI, Math.PI * 2).stroke(stroke(color));
    g.moveTo(x + k * 0.8, y - k * 0.3).lineTo(x + k * 0.8, y + k).stroke(stroke(color));
    g.circle(x, y + k * 0.2, 2).fill({ color });
  },
  // An order slip.
  'id-order': (g, x, y, s, color) => {
    const k = s * 0.2;
    g.roundRect(x - k * 0.8, y - k, k * 1.6, k * 2, 2).stroke(stroke(color));
    for (const dy of [-0.45, 0, 0.45]) g.moveTo(x - k * 0.4, y + dy * k).lineTo(x + k * 0.4, y + dy * k).stroke(stroke(color, 0.6, 1.2));
  },
  // An account book with a spine.
  'id-ledger': (g, x, y, s, color) => {
    const k = s * 0.2;
    g.roundRect(x - k, y - k * 0.8, k * 2, k * 1.6, 2).stroke(stroke(color));
    g.moveTo(x, y - k * 0.8).lineTo(x, y + k * 0.8).stroke(stroke(color));
    for (const dy of [-0.3, 0.2]) {
      g.moveTo(x - k * 0.7, y + dy * k).lineTo(x - k * 0.3, y + dy * k).stroke(stroke(color, 0.6, 1.2));
      g.moveTo(x + k * 0.3, y + dy * k).lineTo(x + k * 0.7, y + dy * k).stroke(stroke(color, 0.6, 1.2));
    }
  },
  // A key.
  'auth-svc': (g, x, y, s, color) => {
    const k = s * 0.2;
    g.circle(x - k * 0.6, y, k * 0.5).stroke(stroke(color));
    g.moveTo(x - k * 0.1, y).lineTo(x + k * 1.1, y).stroke(stroke(color));
    g.moveTo(x + k * 1.1, y).lineTo(x + k * 1.1, y + k * 0.45).stroke(stroke(color));
    g.moveTo(x + k * 0.65, y).lineTo(x + k * 0.65, y + k * 0.35).stroke(stroke(color));
  },
  // A dial: rate per address.
  'ip-limiter': (g, x, y, s, color) => {
    const k = s * 0.22;
    arcAt(g, x, y + k * 0.4, k, Math.PI, Math.PI * 2).stroke(stroke(color));
    g.moveTo(x, y + k * 0.4).lineTo(x + k * 0.5, y - k * 0.25).stroke(stroke(color));
    g.circle(x, y + k * 0.4, 2).fill({ color });
  },
  // A person under a scanning frame.
  'risk-gate': (g, x, y, s, color) => {
    const k = s * 0.22;
    person(g, x, y, k * 0.75, color);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) g.moveTo(x + sx * k, y + sy * k * 0.5).lineTo(x + sx * k, y + sy * k).lineTo(x + sx * k * 0.5, y + sy * k).stroke(stroke(color, 0.6));
  },
  'drop-app': (g, x, y, s, color) => serverBox(g, x, y, s * 0.22, color),
  // A box with a tag.
  'drop-stock': (g, x, y, s, color) => {
    const k = s * 0.2;
    g.rect(x - k, y - k * 0.5, k * 2, k * 1.4).stroke(stroke(color));
    g.moveTo(x - k, y - k * 0.5).lineTo(x - k * 0.6, y - k).lineTo(x + k * 0.6, y - k).lineTo(x + k, y - k * 0.5).stroke(stroke(color));
    g.moveTo(x, y - k).lineTo(x, y + k * 0.1).stroke(stroke(color, 0.6));
  },
  // Bars of different height under one limit.
  'quota-gate': (g, x, y, s, color) => {
    const k = s * 0.2;
    g.moveTo(x - k * 1.2, y - k * 0.5).lineTo(x + k * 1.2, y - k * 0.5).stroke(stroke(color, 0.6, 1.2));
    [0.6, 0.9, 0.5, 1.3].forEach((h, i) => g.rect(x - k + i * k * 0.55, y + k * 0.8 - h * k, k * 0.35, h * k).fill({ color, alpha: 0.85 }));
  },
  'tenant-app': (g, x, y, s, color) => {
    serverBox(g, x, y - s * 0.02, s * 0.2, color);
    person(g, x, y - s * 0.2, s * 0.07, color, 0.6);
  },
  'tenant-db': (g, x, y, s, color) => {
    const k = s * 0.22;
    cylinder(g, x, y, k, color);
    for (const dx of [-0.5, 0, 0.5]) g.circle(x + dx * k, y + k * 0.25, 1.8).fill({ color, alpha: 0.85 });
  },
  // One tenant splits off from the others.
  'tenant-router': (g, x, y, s, color) => {
    const k = s * 0.2;
    g.circle(x - k, y, 2.5).fill({ color });
    g.moveTo(x - k, y).lineTo(x + k, y - k * 0.7).stroke(stroke(color));
    g.moveTo(x - k, y).lineTo(x + k * 0.6, y + k * 0.6).stroke(stroke(color, 0.5));
    g.circle(x + k, y - k * 0.7, 2).fill({ color });
    g.roundRect(x + k * 0.4, y + k * 0.3, k * 0.9, k * 0.7, 2).stroke(stroke(color));
  },
  // Crossing lines: overlapping subsets.
  'shard-assigner': (g, x, y, s, color) => {
    const k = s * 0.2;
    const row = [-0.8, 0, 0.8];
    for (const [a, b] of [[0, 1], [0, 0], [1, 2], [1, 0], [2, 1], [2, 2]] as const) g.moveTo(x - k, y + row[a]! * k).lineTo(x + k, y + row[b]! * k).stroke(stroke(color, 0.5, 1.2));
    for (const r of row) {
      g.circle(x - k, y + r * k, 2).fill({ color });
      g.rect(x + k - 2, y + r * k - 2, 4, 4).fill({ color });
    }
  },
  // A gear.
  'tenant-worker': (g, x, y, s, color) => {
    const k = s * 0.18;
    g.circle(x, y, k * 0.75).stroke(stroke(color));
    g.circle(x, y, 2).fill({ color });
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      g.moveTo(x + Math.cos(a) * k * 0.75, y + Math.sin(a) * k * 0.75).lineTo(x + Math.cos(a) * k * 1.15, y + Math.sin(a) * k * 1.15).stroke(stroke(color, 0.85, 2.5));
    }
  },
  'edge-shield': (g, x, y, s, color) => {
    const k = s * 0.22;
    shieldShape(g, x, y, k).stroke(stroke(color));
    for (const dy of [-0.25, 0.1, 0.45]) g.moveTo(x - k * 0.35, y + dy * k).lineTo(x + k * 0.35, y + dy * k).stroke(stroke(color, 0.5, 1.2));
  },
  'search-svc': (g, x, y, s, color) => {
    const k = s * 0.18;
    g.circle(x - k * 0.25, y - k * 0.25, k * 0.8).stroke(stroke(color));
    g.moveTo(x + k * 0.35, y + k * 0.35).lineTo(x + k * 1.1, y + k * 1.1).stroke(stroke(color, 1, 2.2));
  },
};
