import type { IconDraw } from './icons';

const stroke = (color: number, alpha = 0.85, width = 1.5) => ({ width, color, alpha });

/** Chip with pins and `cores` x `cores` compute cells: a GPU. */
const chip = (g: Parameters<IconDraw>[0], x: number, y: number, k: number, cores: number, color: number, alpha = 0.85): void => {
  g.roundRect(x - k, y - k, k * 2, k * 2, 2).stroke(stroke(color, alpha));
  for (const d of [-0.5, 0, 0.5]) {
    g.moveTo(x + d * k, y - k).lineTo(x + d * k, y - k * 1.35).stroke(stroke(color, alpha, 1));
    g.moveTo(x + d * k, y + k).lineTo(x + d * k, y + k * 1.35).stroke(stroke(color, alpha, 1));
  }
  const step = (k * 1.4) / cores;
  for (let i = 0; i < cores; i++) for (let j = 0; j < cores; j++) g.rect(x - k * 0.7 + i * step + 0.8, y - k * 0.7 + j * step + 0.8, step - 1.6, step - 1.6).fill({ color, alpha: alpha * 0.7 });
};

const large: IconDraw = (g, x, y, s, color) => chip(g, x, y - 3, s * 0.18, 3, color);

/** Icons for the chapter 10 components (spread into ICONS in icons.ts). */
export const CH10_ICONS: Record<string, IconDraw> = {
  'gpu-fixed': large,
  'gpu-node': large,
  'gpu-serve': large,
  'gpu-asg': (g, x, y, s, color) => {
    chip(g, x + s * 0.09, y - 7, s * 0.12, 2, color, 0.45);
    chip(g, x - s * 0.07, y + 1, s * 0.12, 2, color);
  },
  'gpu-small': (g, x, y, s, color) => chip(g, x, y - 3, s * 0.12, 2, color),
  // Speech bubble with tokens streaming out.
  'ai-gateway': (g, x, y, s, color) => {
    const k = s * 0.21;
    g.roundRect(x - k, y - k, k * 2, k * 1.4, 4).stroke(stroke(color));
    g.moveTo(x - k * 0.5, y + k * 0.4).lineTo(x - k * 0.6, y + k * 0.9).lineTo(x, y + k * 0.4).stroke(stroke(color));
    for (const [i, a] of [[-0.5, 1], [0, 0.7], [0.5, 0.4]] as const) g.circle(x + i * k, y - k * 0.3, 1.8).fill({ color, alpha: a });
  },
  // One question, two sizes of model.
  'model-router': (g, x, y, s, color) => {
    const k = s * 0.2;
    g.circle(x - k, y - 3, 2.5).fill({ color });
    g.moveTo(x - k, y - 3).lineTo(x + k * 0.4, y - 3 - k * 0.7).stroke(stroke(color));
    g.moveTo(x - k, y - 3).lineTo(x + k * 0.5, y - 3 + k * 0.8).stroke(stroke(color));
    g.rect(x + k * 0.4, y - 3 - k * 1.15, k * 0.9, k * 0.9).stroke(stroke(color));
    g.rect(x + k * 0.5, y - 3 + k * 0.55, k * 0.5, k * 0.5).stroke(stroke(color));
  },
  // Two identical lines of text.
  'exact-cache': (g, x, y, s, color) => {
    const k = s * 0.2;
    for (const d of [-0.35, 0.35]) g.moveTo(x - k, y - 3 + d * k).lineTo(x + k, y - 3 + d * k).stroke(stroke(color, 0.9, 2));
    g.roundRect(x - k * 1.3, y - 3 - k * 0.9, k * 2.6, k * 1.8, 3).stroke(stroke(color, 0.6));
  },
  // Overlapping circles: close in meaning, not identical.
  'sem-cache': (g, x, y, s, color) => {
    const k = s * 0.15;
    g.circle(x - k * 0.55, y - 3, k).stroke(stroke(color));
    g.circle(x + k * 0.55, y - 3, k).stroke(stroke(color, 0.6));
    g.circle(x, y - 3, 1.8).fill({ color });
  },
};
