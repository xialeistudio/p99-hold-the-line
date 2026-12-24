import type { IconDraw } from './icons';
import { arcAt } from './draw';

const stroke = (color: number, alpha = 0.85, width = 1.5) => ({ width, color, alpha });

/** Icons for the chapter 3 components. */
export const CH3_ICONS: Record<string, IconDraw> = {
  // Stack of messages entering a pipe.
  mq(g, x, y, s, color) {
    const k = s * 0.22;
    for (let i = 0; i < 3; i++) g.roundRect(x - k + i * k * 0.7, y - 3 - k * 0.45, k * 0.5, k * 0.9, 1.5).stroke(stroke(color, 0.5 + i * 0.25));
  },
  // Gear-like worker: circle with a play arrow.
  consumer(g, x, y, s, color) {
    const k = s * 0.22;
    g.circle(x, y - 3, k).stroke(stroke(color));
    g.poly([x - k * 0.3, y - 3 - k * 0.5, x + k * 0.5, y - 3, x - k * 0.3, y - 3 + k * 0.5]).fill({ color, alpha: 0.8 });
  },
  // Key.
  dedup(g, x, y, s, color) {
    const k = s * 0.22;
    g.circle(x - k * 0.6, y - 3, k * 0.45).stroke(stroke(color));
    g.moveTo(x - k * 0.15, y - 3).lineTo(x + k, y - 3).stroke(stroke(color));
    g.moveTo(x + k * 0.6, y - 3).lineTo(x + k * 0.6, y - 3 + k * 0.4).stroke(stroke(color));
  },
  // Crossed box.
  dlq(g, x, y, s, color) {
    const k = s * 0.22;
    g.roundRect(x - k, y - 3 - k * 0.7, k * 2, k * 1.4, 2).stroke(stroke(color));
    g.moveTo(x - k * 0.5, y - 3 - k * 0.3).lineTo(x + k * 0.5, y - 3 + k * 0.3).stroke(stroke(color));
    g.moveTo(x + k * 0.5, y - 3 - k * 0.3).lineTo(x - k * 0.5, y - 3 + k * 0.3).stroke(stroke(color));
  },
  // Database with an outgoing arrow.
  odb(g, x, y, s, color) {
    const k = s * 0.2;
    g.ellipse(x - k * 0.4, y - k * 0.7, k * 0.9, k * 0.35).stroke(stroke(color));
    g.moveTo(x - k * 1.3, y - k * 0.7).lineTo(x - k * 1.3, y + k * 0.6).stroke(stroke(color));
    g.moveTo(x + k * 0.5, y - k * 0.7).lineTo(x + k * 0.5, y + k * 0.6).stroke(stroke(color));
    arcAt(g, x - k * 0.4, y + k * 0.6, k * 0.9, 0, Math.PI).stroke(stroke(color));
    g.moveTo(x + k * 0.9, y).lineTo(x + k * 1.6, y).lineTo(x + k * 1.3, y - k * 0.3).stroke(stroke(color, 1));
  },
  // Two-way arrows.
  relay(g, x, y, s, color) {
    const k = s * 0.22;
    g.moveTo(x - k, y - 6).lineTo(x + k, y - 6).lineTo(x + k * 0.6, y - 6 - k * 0.3).stroke(stroke(color));
    g.moveTo(x + k, y + 2).lineTo(x - k, y + 2).lineTo(x - k * 0.6, y + 2 + k * 0.3).stroke(stroke(color));
  },
  // Clock.
  dq(g, x, y, s, color) {
    const k = s * 0.22;
    g.circle(x, y - 3, k).stroke(stroke(color));
    g.moveTo(x, y - 3).lineTo(x, y - 3 - k * 0.7).stroke(stroke(color, 1));
    g.moveTo(x, y - 3).lineTo(x + k * 0.5, y - 3).stroke(stroke(color, 1));
  },
  // Magnifier.
  cron(g, x, y, s, color) {
    const k = s * 0.22;
    g.circle(x - k * 0.2, y - 3 - k * 0.2, k * 0.7).stroke(stroke(color));
    g.moveTo(x + k * 0.3, y - 3 + k * 0.3).lineTo(x + k, y - 3 + k).stroke(stroke(color, 1));
  },
  // Branching path with an undo arrow.
  saga(g, x, y, s, color) {
    const k = s * 0.22;
    g.moveTo(x - k, y - 3).lineTo(x, y - 3).lineTo(x + k, y - 3 - k * 0.6).stroke(stroke(color));
    g.moveTo(x, y - 3).lineTo(x + k, y - 3 + k * 0.6).stroke(stroke(color));
    arcAt(g, x + k, y - 3 + k * 0.6, k * 0.35, Math.PI * 0.5, Math.PI * 1.6).stroke(stroke(color, 1));
  },
  // Check marks on two rows.
  recon(g, x, y, s, color) {
    const k = s * 0.22;
    for (const dy of [-k * 0.6, k * 0.4]) {
      g.moveTo(x - k, y - 3 + dy).lineTo(x - k * 0.6, y - 3 + dy + k * 0.3).lineTo(x - k * 0.1, y - 3 + dy - k * 0.3).stroke(stroke(color, 1));
      g.moveTo(x + k * 0.2, y - 3 + dy).lineTo(x + k, y - 3 + dy).stroke(stroke(color));
    }
  },
  // Card.
  'pay-gw': function (g, x, y, s, color) {
    const k = s * 0.22;
    g.roundRect(x - k, y - 3 - k * 0.65, k * 2, k * 1.3, 2).stroke(stroke(color));
    g.moveTo(x - k, y - 3 - k * 0.2).lineTo(x + k, y - 3 - k * 0.2).stroke(stroke(color));
  },
};
