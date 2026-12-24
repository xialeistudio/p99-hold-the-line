// Player progress in localStorage. Every access is guarded: storage can be unavailable
// (private mode, blocked site data) and the game must still work without it.

const KEY = 'p99.progress.v1';

export interface Progress {
  /** Best star rating per level id (1-3). */
  stars: Record<string, number>;
}

export function loadProgress(): Progress {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<Progress>;
      if (p && typeof p.stars === 'object' && p.stars) return { stars: p.stars };
    }
  } catch {
    // ignore unreadable storage
  }
  return { stars: {} };
}

export function recordStars(levelId: string, stars: number): Progress {
  const p = loadProgress();
  if ((p.stars[levelId] ?? 0) < stars) p.stars[levelId] = stars;
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    // ignore unwritable storage
  }
  return p;
}
