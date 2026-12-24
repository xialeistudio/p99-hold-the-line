import { useEffect, useState } from 'preact/hooks';
import type { Game } from '../app/game';
import { onLocaleChange } from '../i18n';

/** Re-render whenever the game or the locale changes. */
export function useGame(game: Game): void {
  const [, setTick] = useState(0);
  useEffect(() => {
    const force = () => setTick((x) => x + 1);
    const a = game.subscribe(force);
    const b = onLocaleChange(force);
    return () => {
      a();
      b();
    };
  }, [game]);
}

export function fmt(n: number, digits = 0): string {
  return n.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

export function pct(x: number, digits = 1): string {
  return `${(x * 100).toFixed(digits)}%`;
}

export function ms(x: number | null): string {
  if (x === null || !Number.isFinite(x)) return '—';
  return x >= 1000 ? `${(x / 1000).toFixed(2)} s` : `${Math.round(x)} ms`;
}
