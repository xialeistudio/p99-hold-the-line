import type { Graphics } from 'pixi.js';

/**
 * Start a new sub-path at the arc's first point, then draw the arc. Pixi continues the current
 * path into `arc()`, so an arc that begins a shape without a moveTo gets a stray segment from
 * the previous point (often the canvas origin).
 */
export function arcAt(g: Graphics, cx: number, cy: number, r: number, start: number, end: number): Graphics {
  return g.moveTo(cx + r * Math.cos(start), cy + r * Math.sin(start)).arc(cx, cy, r, start, end);
}
