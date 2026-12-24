import type { Mechanic } from '../mechanic';
import { isHostile, TICK_SEC } from '../sim';
import { autoscaleState } from './autoscale';

/**
 * Wave event 'node-down': the busiest worker goes down for `duration` seconds, dropping its
 * queue. In an autoscaling group only one instance dies (the group replaces it).
 */
export const outage: Mechanic = {
  id: 'outage',
  eventKinds: ['node-down'],
  preTick(sim) {
    for (const n of sim.state.nodes) {
      if (n.down && sim.state.tick >= n.downUntilTick) {
        n.down = false;
        sim.timeline('node-up', n.id);
      }
    }
  },
  onEvent(sim, ev) {
    if (ev.kind !== 'node-down') return false;
    const target = sim.busiestWorker();
    if (!target) return true;
    const as = autoscaleState(target);
    if (sim.comp(target).autoscale && as && as.instances > 1) {
      const share = 1 / as.instances;
      for (const q of target.queue) {
        if (!isHostile(sim.content, q.type)) sim.bad(target.id, q.count * share, 'node-down');
        q.count *= 1 - share;
      }
      target.queued *= 1 - share;
      as.instances--;
      sim.timeline('node-down', target.id);
      return true;
    }
    target.down = true;
    target.downSinceTick = sim.state.tick;
    target.downUntilTick = sim.state.tick + Math.round((ev.duration ?? 0) / TICK_SEC);
    sim.timeline('node-down', target.id);
    sim.dropQueue(target, 'node-down');
    return true;
  },
};
