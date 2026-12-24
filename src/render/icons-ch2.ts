import type { IconDraw } from './icons';
import { arcAt } from './draw';

// Chapter 2 component icons (spread into ICONS in icons.ts).
const stroke = (color: number, alpha = 0.85, width = 1.5) => ({ width, color, alpha });

/** A stack of worker slots: filled dots are busy workers. */
const pool: IconDraw = (g, x, y, s, color) => {
  const k = s * 0.22;
  g.roundRect(x - k, y - 4 - k, k * 2, k * 1.7, 3).stroke(stroke(color));
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) g.circle(x - k * 0.5 + i * k * 0.5, y - 4 - k * 0.6 + j * k * 0.7, 1.6).fill({ color, alpha: j === 0 || i < 2 ? 1 : 0.35 });
};

const service: IconDraw = (g, x, y, s, color) => {
  pool(g, x, y, s, color);
};

/** Retry arrow looping back. */
const retryService: IconDraw = (g, x, y, s, color) => {
  const k = s * 0.22;
  arcAt(g, x, y - 3, k, Math.PI * 0.2, Math.PI * 1.6).stroke(stroke(color));
  g.moveTo(x + k * 0.2, y - 3 - k).lineTo(x + k * 0.9, y - 3 - k * 0.8).lineTo(x + k * 0.5, y - 3 - k * 0.1).stroke(stroke(color, 1));
};

/** A switch with an open gap: circuit breaker. */
const breakerService: IconDraw = (g, x, y, s, color) => {
  const k = s * 0.22;
  g.moveTo(x - k, y - 3).lineTo(x - k * 0.3, y - 3).stroke(stroke(color));
  g.moveTo(x - k * 0.3, y - 3).lineTo(x + k * 0.3, y - 3 - k * 0.8).stroke(stroke(color, 1));
  g.moveTo(x + k * 0.6, y - 3).lineTo(x + k, y - 3).stroke(stroke(color));
  g.circle(x - k * 0.3, y - 3, 1.8).fill({ color });
  g.circle(x + k * 0.6, y - 3, 1.8).fill({ color });
};

/** Two compartments: bulkhead. */
const poolService: IconDraw = (g, x, y, s, color) => {
  const k = s * 0.22;
  g.roundRect(x - k, y - 3 - k * 0.8, k * 2, k * 1.6, 3).stroke(stroke(color));
  g.moveTo(x + k * 0.3, y - 3 - k * 0.8).lineTo(x + k * 0.3, y - 3 + k * 0.8).stroke(stroke(color, 1, 2));
};

/** A stair-stepped gauge: degraded service. */
const shedService: IconDraw = (g, x, y, s, color) => {
  const k = s * 0.22;
  for (let i = 0; i < 3; i++) g.rect(x - k + i * k * 0.7, y - 3 + k * 0.7 - (i + 1) * k * 0.5, k * 0.5, (i + 1) * k * 0.5).fill({ color, alpha: i < 2 ? 0.9 : 0.3 });
};

/** A funnel: limiter. */
const funnelIcon: IconDraw = (g, x, y, s, color) => {
  const k = s * 0.22;
  g.poly([x - k, y - 3 - k, x + k, y - 3 - k, x + k * 0.2, y - 3 + k * 0.2, x + k * 0.2, y - 3 + k, x - k * 0.2, y - 3 + k, x - k * 0.2, y - 3 + k * 0.2]).stroke(stroke(color));
};

/** Bolt in a box: cache with failure modes. */
const kv: IconDraw = (g, x, y, s, color) => {
  const k = s * 0.22;
  g.roundRect(x - k, y - 3 - k, k * 2, k * 2, 3).stroke(stroke(color, 0.6));
  g.moveTo(x + k * 0.2, y - 3 - k * 0.8).lineTo(x - k * 0.5, y - 3 + k * 0.1).lineTo(x, y - 3 + k * 0.1).lineTo(x - k * 0.2, y - 3 + k * 0.8).lineTo(x + k * 0.5, y - 3 - k * 0.1).lineTo(x, y - 3 - k * 0.1).closePath().stroke(stroke(color, 0.9));
};

/** A star: recommendations. */
const recs: IconDraw = (g, x, y, s, color) => {
  const k = s * 0.24;
  const pts: number[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? k : k * 0.45;
    const a = -Math.PI / 2 + (Math.PI / 5) * i;
    pts.push(x + r * Math.cos(a), y - 3 + r * Math.sin(a));
  }
  g.poly(pts).stroke(stroke(color));
};

/** A box with a tick: inventory. */
const inventory: IconDraw = (g, x, y, s, color) => {
  const k = s * 0.22;
  g.roundRect(x - k, y - 3 - k, k * 2, k * 2, 2).stroke(stroke(color));
  g.moveTo(x - k * 0.5, y - 3).lineTo(x - k * 0.1, y - 3 + k * 0.4).lineTo(x + k * 0.6, y - 3 - k * 0.4).stroke(stroke(color, 1));
};

/** A lock: the hot row. */
const stock: IconDraw = (g, x, y, s, color) => {
  const k = s * 0.2;
  g.roundRect(x - k, y - 3 - k * 0.2, k * 2, k * 1.3, 2).stroke(stroke(color));
  arcAt(g, x, y - 3 - k * 0.2, k * 0.6, Math.PI, 0).stroke(stroke(color));
};

/** A database with bars: reports. */
const reportDb: IconDraw = (g, x, y, s, color) => {
  const k = s * 0.22;
  g.ellipse(x, y - k * 0.8 - 3, k, k * 0.35).stroke(stroke(color));
  g.moveTo(x - k, y - k * 0.8 - 3).lineTo(x - k, y + k * 0.7 - 3).stroke(stroke(color));
  g.moveTo(x + k, y - k * 0.8 - 3).lineTo(x + k, y + k * 0.7 - 3).stroke(stroke(color));
  arcAt(g, x, y + k * 0.7 - 3, k, 0, Math.PI).stroke(stroke(color));
  for (let i = 0; i < 3; i++) g.rect(x - k * 0.6 + i * k * 0.45, y + k * 0.3 - 3 - (i + 1) * k * 0.3, k * 0.3, (i + 1) * k * 0.3).fill({ color, alpha: 0.7 });
};

export const CH2_ICONS: Record<string, IconDraw> = {
  svc: service,
  'svc-retry': retryService,
  'svc-cb': breakerService,
  'svc-pool': poolService,
  'svc-shed': shedService,
  limiter: funnelIcon,
  funnel: funnelIcon,
  'kv-cache': kv,
  'recs-svc': recs,
  'recs-cluster': recs,
  'inventory-svc': inventory,
  'stock-svc': stock,
  'report-db': reportDb,
};
