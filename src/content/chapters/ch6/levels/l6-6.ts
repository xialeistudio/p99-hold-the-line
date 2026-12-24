import type { LevelDef } from '../../../../sim';

/**
 * 6-6 FAN-OUT (chapter boss): a social feed. Fan-out on write (push) makes reads cheap but a post
 * by an account with millions of followers becomes millions of inbox writes; fan-out on read (pull)
 * makes posts cheap but every feed read merges dozens of timelines. The usual answer is hybrid:
 * push for ordinary accounts, pull for celebrities, with a cache in front of the pulls.
 * Second lesson: once the store is relieved, the bottleneck moves to the feed services.
 */
export const level66: LevelDef = {
  id: '6-6',
  codeKey: 'level.6-6.code',
  subtitleKey: 'level.6-6.subtitle',
  briefKey: 'level.6-6.brief',
  hintKey: 'level.6-6.hint',
  grid: { w: 12, h: 7 },
  startMoney: 600,
  incomeScale: 0.65,
  slo: { target: 0.99, latencyMs: 300 },
  stars: [0.6, 0.9],
  requirements: [
    { kind: 'latency', key: 'level.6-6.req.latency' },
    { kind: 'hard', key: 'level.6-6.req.delivery' },
    { kind: 'soft', key: 'level.6-6.req.order' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'lb', component: 'lb', x: 2, y: 3 },
    { id: 'svc-a', component: 'feed-service', x: 5, y: 2 },
    { id: 'svc-b', component: 'feed-service', x: 5, y: 4 },
    { id: 'store', component: 'feed-store', x: 10, y: 3, tier: 1 },
  ],
  prelinks: [
    ['internet', 'lb'],
    ['lb', 'svc-a'],
    ['lb', 'svc-b'],
    ['svc-a', 'store'],
    ['svc-b', 'store'],
  ],
  unlocked: ['feed-service', 'read-cache'],
  cards: ['fan-out'],
  waves: [
    {
      duration: 30,
      introKey: 'level.6-6.wave1',
      noise: 0.1,
      traffic: [
        { type: 'feed-read', from: 'internet', rate: [[0, 380], [30, 400]] },
        { type: 'post', from: 'internet', rate: [[0, 55], [30, 60]] },
      ],
    },
    {
      duration: 40,
      introKey: 'level.6-6.wave2',
      noise: 0.1,
      traffic: [
        { type: 'feed-read', from: 'internet', rate: [[0, 420], [40, 470]] },
        { type: 'post', from: 'internet', rate: [[0, 65], [40, 75]] },
      ],
    },
    {
      duration: 45,
      boss: true,
      introKey: 'level.6-6.wave3',
      noise: 0.1,
      traffic: [
        { type: 'feed-read', from: 'internet', rate: [[0, 470], [10, 570], [45, 570]] },
        { type: 'post', from: 'internet', rate: [[0, 75], [10, 110], [45, 110]] },
        // A celebrity with millions of followers posts at the peak: a few posts per second for ~20 s.
        { type: 'celeb-post', from: 'internet', rate: [[0, 0], [14, 0], [15, 6], [33, 6], [34, 0]] },
      ],
    },
  ],
};
