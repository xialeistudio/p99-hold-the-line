import { LATENCY_EDGES } from '../sim';
import { t } from '../i18n';
import { ms } from './useGame';

/**
 * Small trend line for a golden signal. `threshold` draws a dashed line (SLO / danger level);
 * the line turns red while the latest value is above it.
 */
export function Sparkline({
  values,
  threshold,
  max,
  width = 96,
  height = 26,
}: {
  values: Array<number | null>;
  threshold?: number;
  max?: number;
  width?: number;
  height?: number;
}) {
  const nums = values.filter((v): v is number => v !== null && Number.isFinite(v));
  const top = max ?? Math.max(threshold ? threshold * 1.6 : 0, ...nums, 1e-9);
  const n = Math.max(values.length, 60);
  const y = (v: number) => height - 2 - (Math.min(v, top) / top) * (height - 4);
  let d = '';
  values.forEach((v, i) => {
    if (v === null || !Number.isFinite(v)) return;
    const x = (i / (n - 1)) * width;
    d += `${d ? 'L' : 'M'}${x.toFixed(1)},${y(v).toFixed(1)}`;
  });
  const last = nums[nums.length - 1];
  const over = threshold !== undefined && last !== undefined && last > threshold;
  return (
    <svg class="spark" width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      {threshold !== undefined && <line x1="0" x2={width} y1={y(threshold)} y2={y(threshold)} class="threshold" />}
      {d && <path d={d} class={over ? 'trend over' : 'trend'} />}
    </svg>
  );
}

/** Latency histogram of a wave (log-spaced buckets), with SLO and P99 markers. */
export function Histogram({ hist, slo, p99, label }: { hist: number[]; slo: number; p99: number; label: string }) {
  const width = 520;
  const height = 96;
  let lastIdx = hist.length - 1;
  while (lastIdx > 0 && hist[lastIdx] === 0) lastIdx--;
  const maxEdge = Math.max(slo * 2.5, LATENCY_EDGES[Math.min(lastIdx + 1, LATENCY_EDGES.length - 1)]!);
  const lx = (v: number) => (Math.log(Math.max(v, 1)) / Math.log(maxEdge)) * width;
  const peak = Math.max(...hist, 1e-9);
  return (
    <svg class="histogram" width="100%" viewBox={`0 -4 ${width} ${height + 20}`}>
      {hist.map((h, i) => {
        if (h <= 0) return null;
        const lo = i === 0 ? 1 : Math.max(1, LATENCY_EDGES[i - 1]!);
        const hi = LATENCY_EDGES[i]!;
        if (lo > maxEdge) return null;
        const x0 = lx(lo);
        const x1 = Math.min(width, lx(hi));
        // sqrt scale keeps the thin tail visible next to the body of the distribution
        const bh = Math.max(1, (Math.sqrt(h) / Math.sqrt(peak)) * height);
        return <rect x={x0} y={height - bh} width={Math.max(1, x1 - x0 - 1)} height={bh} class={hi > slo ? 'bar over' : 'bar'} />;
      })}
      <line x1={lx(slo)} x2={lx(slo)} y1={0} y2={height} class="threshold" />
      <text x={lx(slo) - 4} y={10} class="axis-label" text-anchor="end">
        SLO {slo} ms
      </text>
      {p99 > 0 && <line x1={lx(p99)} x2={lx(p99)} y1={0} y2={height} class="p99-marker" />}
      {p99 > 0 && (
        <text x={lx(p99) + 4} y={24} class="p99-label">
          {label} {ms(p99)}
        </text>
      )}
      {[1, 10, 100, 1000].filter((v) => v <= maxEdge).map((v) => (
        <text x={lx(v)} y={height + 15} class="axis-label">
          {ms(v)}
        </text>
      ))}
    </svg>
  );
}
