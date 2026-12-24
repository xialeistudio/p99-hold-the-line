import type { LevelDef } from '../../../../sim';

/**
 * 10-3 TTFT: a chat assistant. Generating an answer takes seconds, and a gateway that waits for the
 * whole answer makes every user wait that long however many GPUs there are. Streaming cuts the wait
 * to the first token; from then on the time per token (batch size) and the number of open
 * connections are what limit the service.
 */
export const level103: LevelDef = {
  id: '10-3',
  codeKey: 'level.10-3.code',
  subtitleKey: 'level.10-3.subtitle',
  briefKey: 'level.10-3.brief',
  hintKey: 'level.10-3.hint',
  grid: { w: 12, h: 7 },
  startMoney: 950,
  slo: { target: 0.95, latencyMs: 1500 },
  stars: [0.35, 0.9],
  latencyLabelKey: 'signal.ttft',
  params: { tpotSloMs: 32 },
  requirements: [
    { kind: 'latency', key: 'level.10-3.req.ttft' },
    { kind: 'latency', key: 'level.10-3.req.tpot' },
  ],
  sources: [{ id: 'internet', component: 'internet', x: 0, y: 3 }],
  prebuilt: [
    { id: 'gateway', component: 'ai-gateway', x: 3, y: 3 },
    { id: 'gpu-a', component: 'gpu-serve', x: 7, y: 2 },
    { id: 'gpu-b', component: 'gpu-serve', x: 7, y: 4 },
  ],
  prelinks: [
    ['internet', 'gateway'],
    ['gateway', 'gpu-a'],
    ['gateway', 'gpu-b'],
  ],
  unlocked: ['ai-gateway', 'gpu-serve'],
  quota: { 'gpu-serve': 4 },
  cards: ['ttft-tpot'],
  waves: [
    {
      duration: 45,
      introKey: 'level.10-3.wave1',
      noise: 0.1,
      traffic: [
        { type: 'ai-chat', from: 'internet', rate: [[0, 10], [45, 18]] },
      ],
    },
    {
      duration: 60,
      introKey: 'level.10-3.wave2',
      noise: 0.1,
      traffic: [
        { type: 'ai-chat', from: 'internet', rate: [[0, 18], [30, 45], [60, 28]] },
      ],
    },
    {
      duration: 60,
      boss: true,
      introKey: 'level.10-3.wave3',
      noise: 0.1,
      traffic: [
        { type: 'ai-chat', from: 'internet', rate: [[0, 28], [10, 28], [15, 79], [45, 79], [50, 28], [60, 28]] },
      ],
    },
  ],
};
