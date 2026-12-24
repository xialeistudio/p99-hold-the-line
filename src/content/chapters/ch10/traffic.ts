import type { TrafficTypeDef } from '../../../sim';

const ai = (id: string, price: number, inTok: number, outTok: number, params: Record<string, number | boolean> = {}, timeoutMs = 15000): TrafficTypeDef => ({
  id,
  nameKey: `traffic.${id}.name`,
  stages: ['infer'],
  price,
  timeoutMs,
  params: { inTok, outTok, ...params },
});

/**
 * Chapter 10 traffic, one stage (`infer`), sized in tokens: inTok / outTok drive the batch model.
 * offline + deadlineSec: nobody waits for it, but it must be done in time. hard: only the large model
 * answers it well. dup / near / exact: how often a cache can (or wrongly does) answer it, see semcache.ts.
 */
export const traffic: Record<string, TrafficTypeDef> = {
  'ai-summary': ai('ai-summary', 2, 500, 100),
  'ai-batch-job': ai('ai-batch-job', 1, 500, 100, { offline: true, deadlineSec: 45 }, 60000),
  'ai-short': ai('ai-short', 0.5, 300, 80),
  'ai-long': ai('ai-long', 1, 600, 300),
  'ai-chat': ai('ai-chat', 0.6, 400, 200),
  'ai-easy': ai('ai-easy', 0.4, 300, 150),
  'ai-hard': ai('ai-hard', 1, 600, 300, { hard: true }),
  'ai-faq': ai('ai-faq', 0.4, 300, 150, { dup: 0.75, near: 0.02, exact: 0.08 }),
  'ai-account': ai('ai-account', 0.6, 500, 150, { personal: true, near: 0.5, exact: 0.02 }),
};
