import type { Mechanic } from '../mechanic';
import type { Sim } from '../sim';
import type { Batch, LinkState, NodeState } from '../types';
import { leaderOf, members } from './geogroup';
import { isCut, rttNow } from './regions';

type Policy = 'reject' | 'accept' | 'pending';

/** Writes one proxy took on during a partition, waiting to be settled (sim.state.ext.geopartition). */
interface Open {
  /** Accepted by the local replica and mergeable. */
  merge: number;
  /** Accepted by the local replica although the other side could sell the same item. */
  risky: number;
  /** Answered "to be confirmed". */
  pending: number;
}

/** Share of accepted invariant writes that clash with the other side (level param `conflictShare`). */
const DEFAULT_CONFLICT = 0.1;
/** Share of pending orders that turn out to be sold out (level param `soldOutShare`). */
const DEFAULT_SOLD_OUT = 0.1;

const openOf = (sim: Sim) => sim.state.ext.geopartition as Record<string, Open> | undefined;
const hasPolicy = (node: NodeState) => node.config.partitionCheckout !== undefined;
const paramOf = (sim: Sim, key: string, fallback: number) => Number(sim.level.params?.[key] ?? fallback);

/** The proxy cannot reach the leader's region right now. */
function isolated(sim: Sim, proxy: NodeState): boolean {
  const leader = leaderOf(sim);
  return !!leader && isCut(sim, sim.regionOf(proxy), sim.regionOf(leader));
}

/** Links to the closest live database the proxy can still reach. */
function localDbs(sim: Sim, proxy: NodeState): LinkState[] {
  const here = sim.regionOf(proxy);
  const group = new Set(members(sim).map((n) => n.id));
  const links = sim.outLinks(proxy.id).filter((l) => {
    const n = sim.node(l.to)!;
    return group.has(l.to) && !n.down && !isCut(sim, here, sim.regionOf(n));
  });
  const far = (l: LinkState) => rttNow(sim, here, sim.regionOf(sim.node(l.to)!));
  const best = Math.min(...links.map(far));
  return links.filter((l) => far(l) === best);
}

/** Links to pending queues the proxy can still reach: one on the other side of the cut is no help. */
const queues = (sim: Sim, proxy: NodeState) =>
  sim.outLinks(proxy.id).filter((l) => {
    const n = sim.node(l.to)!;
    return sim.comp(n).params?.geo === 'pending' && !n.down && !isCut(sim, sim.regionOf(proxy), sim.regionOf(n));
  });

function policyFor(sim: Sim, proxy: NodeState, b: Batch): Policy {
  const p = sim.content.traffic[b.type]?.params;
  if (p?.op !== 'write') return 'reject';
  return (p.mergeable ? proxy.config.partitionCart : proxy.config.partitionCheckout) as Policy;
}

/**
 * What a cut-off region does with writes, per kind of operation (proxy config `partitionCart` for
 * traffic flagged `mergeable`, `partitionCheckout` for the rest):
 * - reject: they go to the unreachable leader and fail (`partition-reject`).
 * - accept: the local replica takes them (tag `meta.accepted`). When the network heals, mergeable
 *   ones are merged; of the others level param `conflictShare` clash with the other side (`write-conflict`).
 * - pending: a linked queue (component `params.geo: 'pending'`, tag `meta.pending`) answers "to be
 *   confirmed". After the partition level param `soldOutShare` of the orders is cancelled
 *   (`late-cancel`). A cart the user cannot see right away is `cart-deferred`.
 * Settled on the first tick after the partition, so a wave must outlast it.
 */
export const geopartition: Mechanic = {
  id: 'geopartition',
  causes: ['write-conflict', 'late-cancel', 'cart-deferred'],
  causeWeights: { 'write-conflict': 40, 'late-cancel': 2.5, 'cart-deferred': 0.25 },
  nonErrorCauses: ['cart-deferred'],
  timelineKinds: ['writes-merged', 'orders-settled'],
  onWaveStart(sim) {
    delete sim.state.ext.geopartition;
  },
  preTick(sim) {
    const all = openOf(sim);
    if (!all) return;
    for (const [id, open] of Object.entries(all)) {
      const proxy = sim.node(id)!;
      if (isolated(sim, proxy)) continue;
      delete all[id];
      if (open.merge >= 0.5) sim.timeline('writes-merged', id, undefined, Math.round(open.merge));
      if (open.pending >= 0.5) sim.timeline('orders-settled', id, undefined, Math.round(open.pending));
      sim.bad(id, open.risky * paramOf(sim, 'conflictShare', DEFAULT_CONFLICT), 'write-conflict');
      sim.bad(id, open.pending * paramOf(sim, 'soldOutShare', DEFAULT_SOLD_OUT), 'late-cancel');
    }
  },
  onServed(sim, node, b) {
    if (b.meta?.pending && sim.comp(node).params?.geo === 'pending') {
      const tr = sim.content.traffic[b.type]!;
      if (!tr.params?.mergeable) return [{ ...b, stage: tr.stages.length }];
      sim.bad(node.id, b.count, 'cart-deferred');
      sim.earn(b.count * tr.price);
      return [];
    }
    if (!hasPolicy(node) || !isolated(sim, node)) return undefined;
    const policy = policyFor(sim, node, b);
    const usable = policy === 'accept' ? localDbs(sim, node).length : policy === 'pending' ? queues(sim, node).length : 0;
    if (!usable) return undefined;
    const all = openOf(sim) ?? ((sim.state.ext.geopartition = {}) as Record<string, Open>);
    const open = (all[node.id] ??= { merge: 0, risky: 0, pending: 0 });
    const mergeable = !!sim.content.traffic[b.type]!.params?.mergeable;
    if (mergeable) open.merge += b.count;
    else if (policy === 'accept') open.risky += b.count;
    else open.pending += b.count;
    return [{ ...b, meta: { ...b.meta, [policy === 'accept' ? 'accepted' : 'pending']: true } }];
  },
  filterTargets(sim, node, _links, b) {
    if (!hasPolicy(node)) return undefined;
    return b.meta?.accepted ? localDbs(sim, node) : b.meta?.pending ? queues(sim, node) : undefined;
  },
  nodeInfo(sim, node) {
    if (sim.comp(node).params?.geo !== 'pending') return undefined;
    const n = Object.values(openOf(sim) ?? {}).reduce((a, o) => a + o.pending, 0);
    return { key: 'ch9.info.pending', params: { n: Math.round(n) } };
  },
  inspect(sim, node) {
    if (!hasPolicy(node)) return undefined;
    const waits = node.config.partitionCart === 'pending' || node.config.partitionCheckout === 'pending';
    // A queue in another region is out of reach exactly when it is needed.
    return waits && !queues(sim, node).some((l) => sim.regionOf(sim.node(l.to)!) === sim.regionOf(node)) ? [{ key: 'ch9.inspect.no-pending' }] : undefined;
  },
};
