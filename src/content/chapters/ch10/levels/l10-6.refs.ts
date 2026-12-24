import type { ReferencePlan, ScriptStep } from '../../../../sim';

interface Shape {
  limit?: number;
  cache?: { threshold: number; publicOnly: boolean };
  route: string;
  large: number;
  small: number;
}

/** internet -> [limiter] -> gateway -> [semantic cache] -> router -> GPU nodes. */
function build(s: Shape): ScriptStep[] {
  const out: ScriptStep[] = [];
  const chain = (component: string, as: string, x: number, prev: string) => {
    out.push({ build: component, at: [x, 3], as }, { connect: [prev, as] });
    return as;
  };
  let prev = 'internet';
  if (s.limit) {
    prev = chain('limiter', 'limiter', 1, prev);
    out.push({ configure: 'limiter', key: 'limitQps', value: s.limit });
  }
  prev = chain('ai-gateway', 'gateway', 3, prev);
  out.push({ upgrade: 'gateway' }, { configure: 'gateway', key: 'responseMode', value: 'stream' });
  if (s.cache) {
    prev = chain('sem-cache', 'cache', 5, prev);
    out.push({ configure: 'cache', key: 'simThreshold', value: s.cache.threshold });
    if (s.cache.publicOnly) out.push({ configure: 'cache', key: 'cacheScope', value: 'public' });
  }
  prev = chain('model-router', 'router', 7, prev);
  out.push({ configure: 'router', key: 'routeMode', value: s.route });
  for (let i = 1; i <= s.large; i++) out.push({ build: 'gpu-serve', at: [9, i * 2 - 1], as: `L${i}` }, { connect: ['router', `L${i}`] });
  for (let i = 1; i <= s.small; i++) out.push(...small(i));
  return out;
}
const small = (i: number): ScriptStep[] => [{ build: 'gpu-small', at: [11, i * 2 - 1], as: `S${i}` }, { connect: ['router', `S${i}`] }];
const strict = { threshold: 0.95, publicOnly: true };

export const refs106: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    name: 'intuitive: the whole quota of large models',
    expect: 'fail',
    before: {
      0: [
        { build: 'ai-gateway', at: [3, 3], as: 'gateway' },
        { connect: ['internet', 'gateway'] },
        { upgrade: 'gateway' },
        { configure: 'gateway', key: 'responseMode', value: 'stream' },
        ...[1, 2, 3].flatMap((i): ScriptStep[] => [{ build: 'gpu-serve', at: [9, i * 2 - 1], as: `L${i}` }, { connect: ['gateway', `L${i}`] }]),
      ],
    },
  },
  {
    name: 'intuitive: semantic cache with default settings',
    expect: 'fail',
    before: { 0: build({ cache: { threshold: 0.85, publicOnly: false }, route: 'balanced', large: 2, small: 2 }) },
  },
  { name: 'intuitive: balanced routing, no spare small node', expect: 'fail', before: { 0: build({ route: 'balanced', large: 2, small: 2 }) } },
  {
    name: 'intuitive: cache and routing, no spare small node',
    expect: 'fail',
    before: { 0: build({ cache: strict, route: 'balanced', large: 2, small: 2 }) },
  },
  {
    // Two layers of relief and N+1 on the small model.
    name: 'viable: cache 0.95, balanced routing, 2 large + 3 small',
    expect: 'pass',
    before: { 0: build({ cache: strict, route: 'balanced', large: 2, small: 2 }), 3: small(3) },
  },
  {
    // One large node less; more hard questions end up on the small model.
    name: 'viable: cache 0.95, aggressive routing, 1 large + 3 small',
    expect: 'pass',
    before: { 0: build({ cache: strict, route: 'aggressive', large: 1, small: 2 }), 3: small(3) },
  },
  {
    // No wrong cache hits; turns some users away at the peak to serve the rest.
    name: 'viable: rate limit 300 QPS, balanced routing, 2 large + 3 small',
    expect: 'pass',
    before: { 0: build({ limit: 300, route: 'balanced', large: 2, small: 2 }), 3: small(3) },
  },
  {
    name: 'viable: balanced routing only, 2 large + 3 small',
    expect: 'pass',
    before: { 0: build({ route: 'balanced', large: 2, small: 2 }), 3: small(3) },
  },
];
