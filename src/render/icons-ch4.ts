import type { IconDraw } from './icons';
import { arcAt } from './draw';

const stroke = (color: number, alpha = 0.85, width = 1.5) => ({ width, color, alpha });

/** Icons for chapter 4 components. */
export const CH4_ICONS: Record<string, IconDraw> = {
  // Service with a release pipeline: a box and a small arrow forking to a new version.
  app(g, x, y, s, color) {
    const k = s * 0.22;
    g.roundRect(x - k, y - 4 - k * 0.6, k * 1.4, k * 1.2, 2).stroke(stroke(color));
    g.moveTo(x + k * 0.4, y - 4).lineTo(x + k * 1.2, y - 4 - k * 0.5).stroke(stroke(color));
    g.moveTo(x + k * 0.4, y - 4).lineTo(x + k * 1.2, y - 4 + k * 0.5).stroke(stroke(color, 0.5));
    g.circle(x + k * 1.2, y - 4 - k * 0.5, 2).fill({ color });
  },
  // Blue/green: two boxes with a switch arrow.
  'app-bg'(g, x, y, s, color) {
    const k = s * 0.22;
    g.roundRect(x - k * 1.1, y - 4 - k * 0.5, k * 0.9, k, 2).stroke(stroke(color, 0.5));
    g.roundRect(x + k * 0.2, y - 4 - k * 0.5, k * 0.9, k, 2).stroke(stroke(color));
    g.moveTo(x - k * 0.6, y - 4 + k * 0.8).lineTo(x + k * 0.6, y - 4 + k * 0.8).stroke(stroke(color, 0.9));
    g.moveTo(x + k * 0.3, y - 4 + k * 0.55).lineTo(x + k * 0.6, y - 4 + k * 0.8).lineTo(x + k * 0.3, y - 4 + k * 1.05).stroke(stroke(color, 0.9));
  },
  // Big table: a database cylinder with row lines.
  bigdb(g, x, y, s, color) {
    const k = s * 0.22;
    g.ellipse(x, y - k * 0.7, k, k * 0.35).stroke(stroke(color));
    g.moveTo(x - k, y - k * 0.7).lineTo(x - k, y + k * 0.7).stroke(stroke(color));
    g.moveTo(x + k, y - k * 0.7).lineTo(x + k, y + k * 0.7).stroke(stroke(color));
    arcAt(g, x, y + k * 0.7, k, 0, Math.PI).stroke(stroke(color));
    g.moveTo(x - k * 0.6, y).lineTo(x + k * 0.6, y).stroke(stroke(color, 0.5, 1));
  },
  // Cell: a rounded square with an inner square.
  cell(g, x, y, s, color) {
    const k = s * 0.22;
    g.roundRect(x - k, y - 4 - k, k * 2, k * 2, 5).stroke(stroke(color));
    g.roundRect(x - k * 0.45, y - 4 - k * 0.45, k * 0.9, k * 0.9, 2).stroke(stroke(color, 0.5, 1.2));
  },
  // Config service: a document with lines and an outgoing arrow.
  cfgsvc(g, x, y, s, color) {
    const k = s * 0.22;
    g.roundRect(x - k * 0.9, y - 4 - k, k * 1.4, k * 2, 2).stroke(stroke(color));
    for (const dy of [-0.5, 0, 0.5]) g.moveTo(x - k * 0.6, y - 4 + k * dy).lineTo(x + k * 0.2, y - 4 + k * dy).stroke(stroke(color, 0.5, 1));
    g.moveTo(x + k * 0.7, y - 4).lineTo(x + k * 1.3, y - 4).stroke(stroke(color, 1));
    g.moveTo(x + k * 1.05, y - 4 - k * 0.25).lineTo(x + k * 1.3, y - 4).lineTo(x + k * 1.05, y - 4 + k * 0.25).stroke(stroke(color, 1));
  },
};
