import type { ReferencePlan, ScriptStep } from '../../../../sim';

interface Opts {
  window: string;
  wait: number;
  checkpoint: number;
  sink: string;
  stale?: 'challenge';
  bigStore?: boolean;
}

/** Features computed as payments happen and read by the risk engine. */
function features(o: Opts): ScriptStep[] {
  const set = (key: string, value: string | number): ScriptStep => ({ configure: 'job', key, value });
  return [
    { build: 'stream-risk', at: [11, 5], as: 'job' },
    { upgrade: 'job' },
    { build: 'result-store', at: [8, 5], as: 'store' },
    ...(o.bigStore ? [{ upgrade: 'store' }] : []),
    { connect: ['log', 'job'] },
    { connect: ['job', 'store'] },
    { connect: ['risk', 'store'] },
    set('windowSec', o.window),
    set('watermarkDelaySec', o.wait),
    set('checkpointSec', o.checkpoint),
    set('sinkMode', o.sink),
    ...(o.stale ? [{ configure: 'risk', key: 'staleFeaturePolicy', value: o.stale }] : []),
  ];
}
const exact: Opts = { window: '10', wait: 10, checkpoint: 10, sink: 'transactional' };
const fast: Opts = { window: '1', wait: 0, checkpoint: 5, sink: 'idempotent', bigStore: true };

export const refs75: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    name: 'intuitive: replicas compute the features',
    expect: 'fail',
    before: {
      0: [
        { build: 'db-proxy', at: [8, 3], as: 'proxy' },
        { disconnect: ['risk', 'pay'] },
        { connect: ['risk', 'proxy'] },
        { connect: ['proxy', 'pay'] },
        { build: 'replica', at: [9, 1], as: 'r1' },
        { build: 'replica', at: [9, 5], as: 'r2' },
        { connect: ['proxy', 'r1'] },
        { connect: ['proxy', 'r2'] },
      ],
    },
  },
  // Everything 7-2 and 7-3 taught, at full strength: exact, and far too late.
  { name: 'intuitive: complete and transactional features', expect: 'fail', before: { 0: features(exact) } },
  { name: 'intuitive: complete features, challenge when stale', expect: 'fail', before: { 0: features({ ...exact, stale: 'challenge' }) } },
  // Updates every second and the small store cannot take the writes: the results arrive late.
  { name: 'intuitive: 1 s windows on a small store', expect: 'fail', before: { 0: features({ ...fast, wait: 1, bigStore: false }) } },
  { name: 'viable: 1 s windows, challenge when stale', expect: 'pass', before: { 0: features({ ...fast, stale: 'challenge' }) } },
  // Nobody is bothered, and thieves have a free run while the job is down.
  { name: 'viable: 1 s windows, allow when stale', expect: 'pass', before: { 0: features(fast) } },
  // Half the writes fit on a small store; every attack is recognised a little later.
  { name: 'viable: 2 s windows on a small store, challenge when stale', expect: 'pass', before: { 0: features({ window: '2', wait: 1, checkpoint: 5, sink: 'idempotent', stale: 'challenge' }) } },
];
