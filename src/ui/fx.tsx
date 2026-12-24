import { useEffect, useRef } from 'preact/hooks';

/** Full-screen particle effects for the end of a wave or level. Drawn above dialogs, never blocks input. */
export type FxKind = 'won' | 'lost' | 'cleared';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  color: string;
  gravity: number;
  drag: number;
  /** Embers and shards spin; sparks leave a streak. */
  shard: boolean;
}
interface Rocket {
  x: number;
  y: number;
  targetY: number;
  vy: number;
  at: number;
  color: string;
}

const WIN_COLORS = ['#3ee8ff', '#4dffb0', '#ffb547', '#f2f7ff', '#8fa8ff'];
const LOSS_COLORS = ['#ff4d6d', '#ff7a4d', '#7a2136', '#4b5873'];
const MAX_DPR = 2;

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)]!;

export function Fx({ kind, power = 1 }: { kind: FxKind; power?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const g = canvas?.getContext('2d');
    if (!canvas || !g || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    g.scale(dpr, dpr);

    const parts: Particle[] = [];
    const rockets: Rocket[] = [];
    const rings: Array<{ at: number; max: number }> = [];
    if (kind === 'lost') {
      rings.push({ at: 0, max: Math.hypot(w, h) * 0.6 }, { at: 0.18, max: Math.hypot(w, h) * 0.45 });
      for (let i = 0; i < 130; i++) {
        const a = rand(0, Math.PI * 2);
        const v = rand(80, 620);
        parts.push({ x: w / 2, y: h / 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 80, age: 0, life: rand(0.9, 2.4), size: rand(2, 7), color: pick(LOSS_COLORS), gravity: 420, drag: 1.1, shard: true });
      }
    } else {
      const n = kind === 'won' ? 4 + power * 4 : 2;
      for (let i = 0; i < n; i++) {
        const targetY = h * rand(0.14, 0.42);
        rockets.push({ x: w * rand(0.15, 0.85), y: h, targetY, vy: -(h - targetY) / 0.55, at: kind === 'won' ? i * 0.24 : i * 0.18, color: pick(WIN_COLORS) });
      }
    }

    const burst = (r: Rocket) => {
      const count = kind === 'won' ? 90 : 45;
      const speed = rand(220, 360);
      const second = pick(WIN_COLORS);
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + rand(-0.05, 0.05);
        const v = speed * Math.sqrt(rand(0.15, 1));
        parts.push({ x: r.x, y: r.targetY, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: rand(0.8, 1.6), size: rand(1.2, 2.4), color: i % 3 === 0 ? second : r.color, gravity: 130, drag: 1.9, shard: false });
      }
    };

    let raf = 0;
    let last = performance.now();
    let time = 0;
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      time += dt;
      g.clearRect(0, 0, w, h);
      g.globalCompositeOperation = 'lighter';
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i]!;
        if (time < r.at) continue;
        r.y += r.vy * dt;
        if (r.y <= r.targetY) {
          burst(r);
          rockets.splice(i, 1);
          continue;
        }
        g.globalAlpha = 0.9;
        g.strokeStyle = r.color;
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(r.x, r.y);
        g.lineTo(r.x, r.y + 26);
        g.stroke();
      }
      for (const ring of rings) {
        const f = (time - ring.at) / 0.9;
        if (f <= 0 || f >= 1) continue;
        g.globalAlpha = (1 - f) * 0.7;
        g.strokeStyle = LOSS_COLORS[0]!;
        g.lineWidth = 2 + 10 * (1 - f);
        g.beginPath();
        g.arc(w / 2, h / 2, ring.max * (1 - (1 - f) ** 3), 0, Math.PI * 2);
        g.stroke();
      }
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i]!;
        p.age += dt;
        if (p.age >= p.life) {
          parts.splice(i, 1);
          continue;
        }
        const k = Math.exp(-p.drag * dt);
        p.vx *= k;
        p.vy = p.vy * k + p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        g.globalAlpha = Math.min(1, 1.6 * (1 - p.age / p.life));
        if (p.shard) {
          g.fillStyle = p.color;
          g.save();
          g.translate(p.x, p.y);
          g.rotate(p.age * 6 + p.size);
          g.fillRect(-p.size, -p.size / 3, p.size * 2, p.size / 1.5);
          g.restore();
        } else {
          g.strokeStyle = p.color;
          g.lineWidth = p.size;
          g.beginPath();
          g.moveTo(p.x, p.y);
          g.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
          g.stroke();
        }
      }
      if (parts.length || rockets.length || rings.some((r) => time < r.at + 0.9)) raf = requestAnimationFrame(frame);
      else g.clearRect(0, 0, w, h);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} class="fx" aria-hidden="true" />;
}
