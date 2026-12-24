import type { IconDraw } from './icons';
import { arcAt } from './draw';

const stroke = (color: number, alpha = 0.85, width = 1.5) => ({ width, color, alpha });

/** Database cylinder, optionally dashed-looking "copy" (replica) or with a marker. */
const cylinder = (g: Parameters<IconDraw>[0], x: number, y: number, k: number, color: number, alpha = 0.85): void => {
  g.ellipse(x, y - k * 0.7, k, k * 0.35).stroke(stroke(color, alpha));
  g.moveTo(x - k, y - k * 0.7).lineTo(x - k, y + k * 0.7).stroke(stroke(color, alpha));
  g.moveTo(x + k, y - k * 0.7).lineTo(x + k, y + k * 0.7).stroke(stroke(color, alpha));
  arcAt(g, x, y + k * 0.7, k, 0, Math.PI).stroke(stroke(color, alpha));
};

/** Router: one input fanning out to three outputs. */
const fan = (g: Parameters<IconDraw>[0], x: number, y: number, k: number, color: number): void => {
  g.circle(x - k, y - 3, 2.5).fill({ color });
  for (const dy of [-k, 0, k]) {
    g.moveTo(x - k, y - 3).lineTo(x + k, y - 3 + dy).stroke(stroke(color));
    g.rect(x + k - 2, y - 5 + dy, 4, 4).stroke(stroke(color));
  }
};

/** Icons for the chapter 6 components (spread into ICONS in icons.ts). */
export const CH6_ICONS: Record<string, IconDraw> = {
  'db-proxy': (g, x, y, s, color) => {
    const k = s * 0.2;
    g.moveTo(x - k * 1.2, y - 3).lineTo(x + k * 0.2, y - 3).stroke(stroke(color));
    g.moveTo(x + k * 0.2, y - 3).lineTo(x + k * 1.2, y - 3 - k * 0.8).stroke(stroke(color));
    g.moveTo(x + k * 0.2, y - 3).lineTo(x + k * 1.2, y - 3 + k * 0.8).stroke(stroke(color));
    g.circle(x + k * 1.2, y - 3 - k * 0.8, 2).fill({ color });
    g.circle(x + k * 1.2, y - 3 + k * 0.8, 2).fill({ color, alpha: 0.5 });
  },
  primary: (g, x, y, s, color) => {
    cylinder(g, x, y, s * 0.22, color);
    g.circle(x, y - s * 0.05, 2.5).fill({ color });
  },
  replica: (g, x, y, s, color) => {
    cylinder(g, x, y, s * 0.22, color, 0.5);
    g.moveTo(x - s * 0.1, y).lineTo(x + s * 0.1, y).stroke(stroke(color, 0.9, 1.2));
  },
  'shard-router': (g, x, y, s, color) => fan(g, x, y, s * 0.2, color),
  'directory-router': (g, x, y, s, color) => {
    fan(g, x, y, s * 0.2, color);
    g.circle(x, y - 3, 2).fill({ color });
  },
  shard: (g, x, y, s, color) => {
    const k = s * 0.22;
    g.roundRect(x - k, y - k * 0.9, k * 2, k * 1.6, 3).stroke(stroke(color));
    g.moveTo(x, y - k * 0.9).lineTo(x, y + k * 0.7).stroke(stroke(color, 0.5, 1));
    g.moveTo(x - k, y - k * 0.1).lineTo(x + k, y - k * 0.1).stroke(stroke(color, 0.5, 1));
  },
  'search-index': (g, x, y, s, color) => {
    const k = s * 0.18;
    g.circle(x - k * 0.2, y - 5, k).stroke(stroke(color));
    g.moveTo(x + k * 0.5, y - 5 + k * 0.7).lineTo(x + k * 1.4, y - 5 + k * 1.6).stroke(stroke(color, 1, 2));
  },
  'read-cache': (g, x, y, s, color) => {
    const k = s * 0.22;
    g.moveTo(x + k * 0.2, y - k).lineTo(x - k * 0.5, y + k * 0.1).lineTo(x, y + k * 0.1).lineTo(x - k * 0.2, y + k).lineTo(x + k * 0.5, y - k * 0.1).lineTo(x, y - k * 0.1).closePath().stroke(stroke(color, 0.9));
    g.circle(x + k * 0.9, y - k * 0.8, 1.8).fill({ color });
  },
  'order-db': (g, x, y, s, color) => {
    const k = s * 0.22;
    cylinder(g, x, y - k * 0.5, k, color);
    arcAt(g, x, y + k * 0.9, k, 0, Math.PI).stroke(stroke(color, 0.6));
  },
  'object-archive': (g, x, y, s, color) => {
    const k = s * 0.22;
    g.roundRect(x - k, y - k * 0.8, k * 2, k * 0.6, 2).stroke(stroke(color));
    g.roundRect(x - k * 0.85, y - k * 0.2, k * 1.7, k * 1.1, 2).stroke(stroke(color));
    g.moveTo(x - k * 0.3, y + k * 0.15).lineTo(x + k * 0.3, y + k * 0.15).stroke(stroke(color));
  },
  'feed-service': (g, x, y, s, color) => {
    const k = s * 0.2;
    for (let i = -1; i <= 1; i++) g.moveTo(x - k, y - 3 + i * k * 0.6).lineTo(x + k * (i === 0 ? 1 : 0.5), y - 3 + i * k * 0.6).stroke(stroke(color));
    g.circle(x - k, y - 3 - k * 0.6, 2).fill({ color });
  },
  'feed-store': (g, x, y, s, color) => {
    const k = s * 0.2;
    for (let i = 0; i < 3; i++) g.roundRect(x - k, y - 3 - k + i * k * 0.8, k * 2, k * 0.6, 2).stroke(stroke(color, 0.5 + i * 0.2));
  },
  gslb: (g, x, y, s, color) => {
    const k = s * 0.2;
    g.circle(x, y - 3, k).stroke(stroke(color));
    g.ellipse(x, y - 3, k * 0.45, k).stroke(stroke(color, 0.6, 1));
    g.moveTo(x - k, y - 3).lineTo(x + k, y - 3).stroke(stroke(color, 0.6, 1));
  },
  'dc-app': (g, x, y, s, color) => {
    const k = s * 0.22;
    for (let i = -1; i <= 1; i++) {
      g.roundRect(x - k, y - 4 + i * k * 0.7 - k * 0.25, k * 2, k * 0.5, 2).stroke(stroke(color));
      g.circle(x + k * 0.65, y - 4 + i * k * 0.7, 1.3).fill({ color });
    }
  },
  'dc-db': (g, x, y, s, color) => {
    cylinder(g, x, y, s * 0.22, color);
    g.moveTo(x - s * 0.1, y - 1).lineTo(x + s * 0.1, y - 1).stroke(stroke(color, 0.9, 1.2));
    g.moveTo(x - s * 0.1, y + 3).lineTo(x + s * 0.1, y + 3).stroke(stroke(color, 0.9, 1.2));
  },
};
