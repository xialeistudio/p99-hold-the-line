import type { Mechanic } from '../mechanic';
import type { Sim } from '../sim';
import type { LinkState, NodeState } from '../types';
import { retag } from './regions';

const isRouter = (sim: Sim, n: NodeState) => !!sim.comp(n).params?.cellRouter;
const isCell = (sim: Sim, n: NodeState) => !!sim.comp(n).params?.geoCell;
const cellsBehind = (sim: Sim, router: NodeState) => sim.outLinks(router.id).filter((l) => isCell(sim, sim.node(l.to)!));

/** Among these links, the ones to the region with cells that is closest to `region`. */
function closestTo(sim: Sim, links: LinkState[], region: string | undefined): LinkState[] {
  const far = (l: LinkState) => sim.rttMs(region, sim.regionOf(sim.node(l.to)!));
  const best = Math.min(...links.map(far));
  const where = sim.regionOf(sim.node(links.find((l) => far(l) === best)?.to ?? '')!);
  return links.filter((l) => sim.regionOf(sim.node(l.to)!) === where);
}

/** The region that holds the data of users from `home`: the closest one with a cell, up or down. */
function dataRegion(sim: Sim, home: string): string | undefined {
  let best: string | undefined;
  for (const n of sim.state.nodes) {
    if (!isCell(sim, n) || sim.inLinks(n.id).length === 0) continue;
    const r = sim.regionOf(n)!;
    if (best === undefined || sim.rttMs(home, r) < sim.rttMs(home, best)) best = r;
  }
  return best;
}

/** Where the users behind an entry in `here` belong: most of them there, level param `awayShare` elsewhere. */
function homesOf(sim: Sim, here: string): Array<{ home: string; share: number }> {
  const others = (sim.level.regions ?? []).map((r) => r.id).filter((r) => r !== here);
  const away = others.length ? Number(sim.level.params?.awayShare ?? 0) : 0;
  return [{ home: here, share: 1 - away }, ...(away > 0 ? others.map((home) => ({ home, share: away / others.length })) : [])];
}

/**
 * Cells: complete copies of the system (component `params.geoCell`) that each own the data of their
 * users. A router (component `params.cellRouter`, config `cellRouting`) picks the cell:
 * - nearest: the closest cell to where the user is now. Level param `awayShare` of the users are in
 *   another region than the one they belong to; a cell without their data fails them (`wrong-cell`).
 * - home: the cell that owns the user (tag `meta.home`), however far.
 * Without a router in between, users end up in whatever cell they are linked to, like `nearest`.
 * The users of a region are split evenly over its cells; a region without cells belongs to the closest
 * one that has some. A dead cell is not routed around: nobody else has its data.
 */
export const geocell: Mechanic = {
  id: 'geocell',
  causes: ['wrong-cell'],
  causeWeights: { 'wrong-cell': 10 },
  onServed(sim, node, b) {
    if (!isRouter(sim, node)) return undefined;
    return homesOf(sim, sim.regionOf(node)!).map(({ home, share }) => ({ ...b, count: b.count * share, meta: { ...b.meta, home } }));
  },
  filterTargets(sim, node, _links, b) {
    if (!isRouter(sim, node)) return undefined;
    const cells = cellsBehind(sim, node);
    if (cells.length === 0) return [];
    const home = b.meta?.home as string | undefined;
    if (node.config.cellRouting !== 'home' || home === undefined) return closestTo(sim, cells, sim.regionOf(node));
    const owner = dataRegion(sim, home);
    // Not linked to the owner: the closest thing it has, which will not know the user.
    return closestTo(sim, cells, owner);
  },
  onLink(sim, _link, from, to, b) {
    if (!isCell(sim, to)) return undefined;
    if (!isRouter(sim, from)) {
      // Users linked straight to a cell: nobody looks up where they belong, same as `nearest`.
      const lost = homesOf(sim, sim.regionOf(from)!).reduce((a, { home, share }) => a + (dataRegion(sim, home) === sim.regionOf(to) ? 0 : share), 0);
      if (lost === 0) return undefined;
      sim.bad(from.id, b.count * lost, 'wrong-cell', b);
      return [{ ...b, count: b.count * (1 - lost) }];
    }
    if (b.meta?.home === undefined) return undefined;
    if (dataRegion(sim, String(b.meta.home)) !== sim.regionOf(to)) {
      sim.bad(from.id, b.count, 'wrong-cell', b);
      return [];
    }
    return [{ ...b, meta: retag(b.meta, ['home']) }];
  },
  nodeInfo(sim, node) {
    if (!isCell(sim, node)) return undefined;
    const regions = (sim.level.regions ?? []).filter((r) => dataRegion(sim, r.id) === sim.regionOf(node)).length;
    const twins = sim.state.nodes.filter((n) => isCell(sim, n) && sim.inLinks(n.id).length > 0 && sim.regionOf(n) === sim.regionOf(node)).length;
    if (sim.inLinks(node.id).length === 0) return { key: 'ch9.info.cell-unused' };
    return { key: 'ch9.info.cell', params: { share: Math.round((100 * regions) / (sim.level.regions?.length ?? 1) / twins) } };
  },
};
