import type { Graphics } from 'pixi.js';
import { arcAt } from './draw';
import { CH2_ICONS } from './icons-ch2';
import { CH3_ICONS } from './icons-ch3';
import { CH4_ICONS } from './icons-ch4';
import { CH5_ICONS } from './icons-ch5';
import { CH6_ICONS } from './icons-ch6';
import { CH7_ICONS } from './icons-ch7';
import { CH8_ICONS } from './icons-ch8';
import { CH9_ICONS } from './icons-ch9';
import { CH10_ICONS } from './icons-ch10';

/** Draws a component icon centred at (x, y) inside a node box of size s. */
export type IconDraw = (g: Graphics, x: number, y: number, s: number, color: number) => void;

const stroke = (color: number, alpha = 0.85, width = 1.5) => ({ width, color, alpha });

/**
 * Icon per component id. Chapters add their components' icons in their own file
 * (src/render/icons-chN.ts) and spread them into ICONS below.
 * Components without an icon get the generic hexagon.
 */
export const BASE_ICONS: Record<string, IconDraw> = {
  server(g, x, y, s, color) {
    const k = s * 0.22;
    for (let i = -1; i <= 1; i++) {
      g.roundRect(x - k, y - 4 + i * k * 0.7 - k * 0.25, k * 2, k * 0.5, 2).stroke(stroke(color));
      g.circle(x + k * 0.65, y - 4 + i * k * 0.7, 1.3).fill({ color });
    }
  },
  db(g, x, y, s, color) {
    const k = s * 0.22;
    g.ellipse(x, y - k * 0.7, k, k * 0.35).stroke(stroke(color));
    g.moveTo(x - k, y - k * 0.7).lineTo(x - k, y + k * 0.7).stroke(stroke(color));
    g.moveTo(x + k, y - k * 0.7).lineTo(x + k, y + k * 0.7).stroke(stroke(color));
    arcAt(g, x, y + k * 0.7, k, 0, Math.PI).stroke(stroke(color));
  },
  cache(g, x, y, s, color) {
    const k = s * 0.22;
    g.moveTo(x + k * 0.2, y - k)
      .lineTo(x - k * 0.5, y + k * 0.1)
      .lineTo(x, y + k * 0.1)
      .lineTo(x - k * 0.2, y + k)
      .lineTo(x + k * 0.5, y - k * 0.1)
      .lineTo(x, y - k * 0.1)
      .closePath()
      .stroke(stroke(color, 0.9));
  },
  asg(g, x, y, s, color) {
    const k = s * 0.22;
    for (let i = 0; i < 3; i++) g.roundRect(x - k + i * 3, y - k * 0.2 - i * 4, k * 1.3, k * 0.9, 2).stroke(stroke(color, 0.5 + i * 0.2, 1.2));
    g.moveTo(x + k * 0.9, y + k * 0.8).lineTo(x + k * 0.9, y - k * 0.2).stroke(stroke(color, 1));
    g.moveTo(x + k * 0.6, y + k * 0.1).lineTo(x + k * 0.9, y - k * 0.2).lineTo(x + k * 1.2, y + k * 0.1).stroke(stroke(color, 1));
  },
  lb(g, x, y, s, color) {
    const k = s * 0.22;
    g.circle(x - k, y - 3, 2.5).fill({ color });
    for (const dy of [-k, 0, k]) {
      g.moveTo(x - k, y - 3).lineTo(x + k, y - 3 + dy).stroke(stroke(color));
      g.circle(x + k, y - 3 + dy, 2).fill({ color });
    }
  },
};

/** Fallback for components without a dedicated icon. */
export const genericIcon: IconDraw = (g, x, y, s, color) => {
  const k = s * 0.22;
  const pts: number[] = [];
  for (let i = 0; i < 6; i++) pts.push(x + k * Math.cos((Math.PI / 3) * i), y - 3 + k * Math.sin((Math.PI / 3) * i));
  g.poly(pts).stroke(stroke(color));
};

/** All icons. Chapters: `...CH2_ICONS` etc. */
export const ICONS: Record<string, IconDraw> = { ...BASE_ICONS, ...CH2_ICONS, ...CH3_ICONS, ...CH4_ICONS, ...CH5_ICONS, ...CH6_ICONS, ...CH7_ICONS, ...CH8_ICONS, ...CH9_ICONS, ...CH10_ICONS };
