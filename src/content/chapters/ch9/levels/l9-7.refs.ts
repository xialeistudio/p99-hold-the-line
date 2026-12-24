import type { ReferencePlan, ScriptStep } from '../../../../sim';

const quorum: ScriptStep = { configure: 'group', key: 'commitMode', value: 'quorum' };
const fleet = (min: number, ...groups: string[]): ScriptStep[] => groups.map((g) => ({ configure: g, key: 'minInstances', value: min }));
/** The third region: app, proxy and a copy of the data. */
const south: ScriptStep[] = [
  { build: 'geo-asg', at: [7, 7], as: 'app-south' },
  { build: 'geo-proxy-basic', at: [9, 7], as: 'proxy-south' },
  { build: 'geo-db-l', at: [11, 7], as: 'db-south' },
  { connect: ['dns', 'app-south'] },
  { connect: ['app-south', 'proxy-south'] },
  { connect: ['proxy-south', 'db-east'] },
  { connect: ['proxy-south', 'db-west'] },
  { connect: ['proxy-south', 'db-south'] },
  { connect: ['proxy-east', 'db-south'] },
  { connect: ['proxy-west', 'db-south'] },
  { connect: ['db-east', 'db-south'] },
];
/** Any region can lose its neighbour: databases are sized for that too. */
const databases: Record<number, ScriptStep[]> = {
  1: [{ upgrade: 'db-east' }],
  3: [{ upgrade: 'db-west' }, { upgrade: 'db-west' }, { upgrade: 'db-south' }],
};
const all = ['app-east', 'app-west', 'app-south'];
const three = [...south, ...fleet(3, 'app-west', 'app-south')];
const spare = fleet(6, ...all);
/** A rate limiter in front of a region's app that sheds browsing before orders. */
const limiter = (region: string, x: number, y: number): ScriptStep[] => [
  { build: 'limiter', at: [x, y], as: `limit-${region}` },
  { disconnect: ['dns', `app-${region}`] },
  { connect: ['dns', `limit-${region}`] },
  { connect: [`limit-${region}`, `app-${region}`] },
  { configure: `limit-${region}`, key: 'limitQps', value: 300 },
  { configure: `limit-${region}`, key: 'priority', value: true },
];
/** Two copies in each of two regions, and a fifth vote in the third. */
const twin = (region: string, y: number): ScriptStep[] => [
  { build: 'geo-db-l', at: [13, y], as: `db-${region}2` },
  { connect: ['db-east', `db-${region}2`] },
  { connect: ['proxy-east', `db-${region}2`] },
  { connect: ['proxy-west', `db-${region}2`] },
];
const witness: ScriptStep[] = [{ build: 'geo-witness', at: [12, 7], as: 'witness' }, { connect: ['db-east', 'witness'] }];

export const refs97: ReferencePlan[] = [
  { name: 'do-nothing', expect: 'fail', before: {} },
  {
    // 70% busy, cheap, and every wave until the last one proves it right.
    name: 'intuitive: three regions, autoscaling covers the rest',
    expect: 'fail',
    before: { 0: [...three, quorum], ...databases },
  },
  {
    // Rides out the outage and loses the orders that were still on their way to the other regions.
    name: 'intuitive: three regions with spare capacity, asynchronous replication',
    expect: 'fail',
    before: { 0: three, ...databases, 3: [...databases[3]!, ...spare] },
  },
  {
    name: 'viable: three regions with spare capacity, quorum',
    expect: 'pass',
    before: { 0: [...three, quorum], ...databases, 3: [...databases[3]!, ...spare] },
  },
  {
    // One region is half of the capacity: twice the servers, and more users notice.
    name: 'viable: two regions with 100% spare capacity, witness in the third',
    expect: 'pass',
    before: {
      0: [...fleet(6, 'app-east', 'app-west'), { upgrade: 'db-west' }, ...witness, quorum],
      1: [{ upgrade: 'db-east' }, ...twin('west', 4)],
      2: twin('east', 1),
      3: [{ upgrade: 'db-west' }, { upgrade: 'db-west2' }, ...fleet(12, 'app-east', 'app-west')],
    },
  },
  {
    name: 'viable: three regions without spare capacity, shed browsing first',
    expect: 'pass',
    before: { 0: [...three, quorum], ...databases, 3: [...databases[3]!, ...fleet(4, ...all), ...limiter('west', 5, 4), ...limiter('south', 5, 7)] },
  },
];
