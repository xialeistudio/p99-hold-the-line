// Runs the advisor off the main thread, so the result dialog stays responsive.
import { content, levels, references } from '../content';
import { advise, gapToThreeStars, type Advice, type GapPart, type SimState } from '../sim';

export interface AdvisorRequest {
  levelId: string;
  /** Player's state right before the wave in question. */
  attempt: SimState;
  /** 'search': find a fix for a lost wave; 'compare': only compare with a reference; 'three-stars': after a win. */
  mode: 'search' | 'compare' | 'three-stars';
}
export type AdvisorReply = { advice: Advice } | { gap: GapPart[] };

/** Upper bound on the search. Most levels finish well under this. */
const LIMIT_MS = 8000;

self.onmessage = (e: MessageEvent<AdvisorRequest>) => {
  const { levelId, attempt, mode } = e.data;
  const level = levels.find((l) => l.id === levelId);
  if (!level) throw new Error(`unknown level ${levelId}`);
  const plans = references[levelId] ?? [];
  const t0 = performance.now();
  const reply: AdvisorReply =
    mode === 'three-stars'
      ? { gap: gapToThreeStars(level, content, plans, attempt) }
      : { advice: advise(level, content, plans, attempt, () => mode === 'compare' || performance.now() - t0 > LIMIT_MS) };
  self.postMessage(reply);
};
