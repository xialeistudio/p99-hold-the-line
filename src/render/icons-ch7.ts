import type { IconDraw } from './icons';
import { arcAt } from './draw';

type G = Parameters<IconDraw>[0];
const stroke = (color: number, alpha = 0.85, width = 1.5) => ({ width, color, alpha });

/** Stream job: a flow passing through consecutive windows. */
const windows: IconDraw = (g, x, y, s, color) => {
  const k = s * 0.24;
  const cy = y - 4;
  for (let i = 0; i < 3; i++) g.roundRect(x - k + (i * k * 2) / 3 + 1, cy - k * 0.6, (k * 2) / 3 - 2, k * 1.2, 2).stroke(stroke(color, 0.45 + i * 0.2));
  g.moveTo(x - k * 1.3, cy).lineTo(x + k * 1.3, cy).stroke(stroke(color, 0.9, 1.2));
  g.moveTo(x + k * 1.05, cy - 3).lineTo(x + k * 1.3, cy).lineTo(x + k * 1.05, cy + 3).stroke(stroke(color, 0.9, 1.2));
};

const ellipseTop = (g: G, x: number, y: number, k: number, color: number) => {
  g.ellipse(x, y - k * 0.7, k, k * 0.35).stroke(stroke(color));
  g.moveTo(x - k, y - k * 0.7).lineTo(x - k, y + k * 0.7).stroke(stroke(color));
  g.moveTo(x + k, y - k * 0.7).lineTo(x + k, y + k * 0.7).stroke(stroke(color));
  arcAt(g, x, y + k * 0.7, k, 0, Math.PI).stroke(stroke(color));
};

/** Icons for the chapter 7 components (spread into ICONS in icons.ts). */
export const CH7_ICONS: Record<string, IconDraw> = {
  // An append-only sequence of records.
  'event-log': (g, x, y, s, color) => {
    const k = s * 0.24;
    for (let i = 0; i < 4; i++) g.rect(x - k + (i * k) / 2, y - 4 - k * 0.45, k / 2, k * 0.9).stroke(stroke(color, 0.4 + i * 0.15));
    g.moveTo(x + k, y - 4 + k * 0.75).lineTo(x - k, y - 4 + k * 0.75).stroke(stroke(color, 0.5, 1));
    g.circle(x + k * 0.75, y - 4, 1.8).fill({ color });
  },
  // A small store holding bars: finished aggregates.
  'result-store': (g, x, y, s, color) => {
    const k = s * 0.22;
    ellipseTop(g, x, y - 1, k, color);
    for (const [dx, h] of [[-0.45, 0.35], [0, 0.6], [0.45, 0.9]] as const) g.moveTo(x + dx * k, y + k * 0.55).lineTo(x + dx * k, y + k * (0.55 - h)).stroke(stroke(color, 1, 2));
  },
  'stream-window': windows,
  'stream-event': windows,
  'stream-ckpt': windows,
  // A phone sending events.
  'event-source': (g, x, y, s, color) => {
    const k = s * 0.2;
    g.roundRect(x - k * 0.9, y - 4 - k, k * 1.1, k * 2, 3).stroke(stroke(color));
    g.circle(x - k * 0.35, y - 4 + k * 0.7, 1.2).fill({ color });
    for (const [r, a] of [[0.55, 0.9], [0.95, 0.55]] as const) arcAt(g, x + k * 0.35, y - 4, k * r, -Math.PI / 3, Math.PI / 3).stroke(stroke(color, a, 1.2));
  },
  // One cluster, two kinds of work: outlined machines are online, filled ones batch.
  'shared-pool': (g, x, y, s, color) => {
    const k = s * 0.13;
    for (let i = 0; i < 6; i++) {
      const cx = x + ((i % 3) - 1) * k * 1.5;
      const cy = y - 4 + (i < 3 ? -0.75 : 0.75) * k;
      const box = g.rect(cx - k * 0.55, cy - k * 0.55, k * 1.1, k * 1.1);
      if (i === 2 || i === 5) box.fill({ color, alpha: 0.6 });
      else box.stroke(stroke(color));
    }
  },
  'batch-pool': (g, x, y, s, color) => {
    const k = s * 0.13;
    for (let i = 0; i < 6; i++) g.rect(x + ((i % 3) - 1) * k * 1.5 - k * 0.55, y - 4 + (i < 3 ? -0.75 : 0.75) * k - k * 0.55, k * 1.1, k * 1.1).fill({ color, alpha: 0.6 });
  },
  // A clock above a list of jobs.
  'batch-scheduler': (g, x, y, s, color) => {
    const k = s * 0.17;
    g.circle(x - k * 0.5, y - 4, k).stroke(stroke(color));
    g.moveTo(x - k * 0.5, y - 4 - k * 0.6).lineTo(x - k * 0.5, y - 4).lineTo(x - k * 0.05, y - 4 + k * 0.25).stroke(stroke(color, 1, 1.2));
    for (const dy of [-0.6, 0, 0.6]) g.moveTo(x + k * 0.8, y - 4 + dy * k).lineTo(x + k * 1.6, y - 4 + dy * k).stroke(stroke(color, 0.6));
  },
  'stream-risk': windows,
  // Shield with a check mark.
  'risk-engine': (g, x, y, s, color) => {
    const k = s * 0.23;
    const cy = y - 4;
    g.moveTo(x, cy - k).lineTo(x + k * 0.85, cy - k * 0.6).lineTo(x + k * 0.75, cy + k * 0.35).lineTo(x, cy + k).lineTo(x - k * 0.75, cy + k * 0.35).lineTo(x - k * 0.85, cy - k * 0.6).closePath().stroke(stroke(color));
    g.moveTo(x - k * 0.35, cy).lineTo(x - k * 0.05, cy + k * 0.3).lineTo(x + k * 0.4, cy - k * 0.3).stroke(stroke(color, 1, 1.8));
  },
};
