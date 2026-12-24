export const COLORS = {
  bg: 0x060a12,
  panel: 0x0c1422,
  gridDot: 0x1c2a44,
  gridLine: 0x1a2438,
  cyan: 0x3ee8ff,
  amber: 0xffb547,
  red: 0xff4d6d,
  /** Attack traffic. */
  hostile: 0xc77dff,
  white: 0xeaf6ff,
  dim: 0x4a5570,
  text: 0xc8d6ec,
  textDim: 0x6f7f9c,
} as const;

export function lerpColor(a: number, b: number, f: number): number {
  const t = Math.max(0, Math.min(1, f));
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
}

/** Cyan while comfortably under the SLO, amber approaching it, red beyond. */
export function latencyColor(ms: number, sloMs: number): number {
  const r = ms / sloMs;
  if (r < 0.25) return COLORS.cyan;
  if (r < 0.75) return lerpColor(COLORS.cyan, COLORS.amber, (r - 0.25) / 0.5);
  if (r < 1) return lerpColor(COLORS.amber, COLORS.red, (r - 0.75) / 0.25);
  return COLORS.red;
}
