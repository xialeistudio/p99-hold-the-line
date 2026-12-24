import type { Mechanic } from '../mechanic';
import { LINK_MS, TICK_SEC, type Sim } from '../sim';
import type { Batch, NodeState } from '../types';
import { localDelay } from './stay';

/**
 * Per-call identity checks (zero trust). A component with config `verifyMode` checks the caller
 * of every request and drops the ones it cannot accept:
 * - off: trust whatever arrives.
 * - introspect: ask the authentication service (`params.authSvc`) about every token.
 * - introspect-cached: ask only when this node's cached answer is older than the TTL.
 * - signed: check the token's signature locally. Tokens are renewed once per TTL; the first
 *   verifying node of a request pays for the renewal, later ones do not repeat it.
 * The TTL is config `tokenTtlSec` of the authentication service. With one request per session
 * per second (a simplification), a TTL of T seconds sends 1/T of the requests to it.
 *
 * Checks reach the authentication service as background batches of type `token-check` over the
 * player's real links, so its load, queueing and failures are the ordinary ones. A request waits
 * as long as the service currently takes to answer (`auth-slow`), and is refused when its check
 * cannot be answered (`auth-unavailable`).
 *
 * Callers are described by traffic `params.identity`: 'none' (no token) or 'revoked' (a stolen
 * token). Those that get through do damage: `unauthorized-access`, or `stale-credential` when a
 * check passed only because the revocation had not reached it yet.
 *
 * Events: 'workload-compromised' (target node id, params.qps, params.type) makes that node call
 * its downstream services without an identity until the wave ends; 'credential-revoked' starts the
 * revocation clock.
 */
export type VerifyMode = 'off' | 'introspect' | 'introspect-cached' | 'signed';

interface AuthState {
  /** Checks sent to and lost at this authentication service this tick, and smoothed. */
  askTick: number;
  lostTick: number;
  ask: number;
  lost: number;
}

interface IdentityState {
  rogues: Array<{ node: string; type: string; qps: number }>;
  /** Tick of the revocation, -1 before it. */
  revokedAt: number;
}

const CHECK = 'token-check';
/** Verifying a signature on the node itself. */
const LOCAL_MS = 0.2;
const DEFAULT_TTL = 20;
const ALPHA = 0.3;

const isAuth = (sim: Sim, n: NodeState | undefined) => n !== undefined && sim.comp(n).params?.authSvc === true;

function level(sim: Sim): IdentityState {
  return (sim.state.ext.identity ??= { rogues: [], revokedAt: -1 }) as IdentityState;
}

function auth(n: NodeState): AuthState {
  return (n.ext.identity ??= { askTick: 0, lostTick: 0, ask: 0, lost: 0 }) as AuthState;
}

/** The authentication service this node is linked to. */
function authOf(sim: Sim, node: NodeState): NodeState | undefined {
  return sim.outLinks(node.id).map((l) => sim.node(l.to)).find((t) => isAuth(sim, t));
}

export function verifyMode(node: NodeState): VerifyMode {
  return (node.config.verifyMode as VerifyMode | undefined) ?? 'off';
}

function ttlOf(authNode: NodeState | undefined): number {
  const t = authNode?.config.tokenTtlSec;
  return typeof t === 'number' && t > 0 ? t : DEFAULT_TTL;
}

/** Share of checks that currently get no answer. */
function lostShare(n: NodeState | undefined): number {
  if (!n || n.down) return 1;
  const st = auth(n);
  return st.ask > 1e-6 ? Math.min(1, st.lost / st.ask) : 0;
}

/** Requests refused at a node, for its label. */
interface Refused {
  tick: number;
  rate: number;
}
function refuse(node: NodeState, count: number): void {
  const st = (node.ext.refused ??= { tick: 0, rate: 0 }) as Refused;
  st.tick += count;
}

export const identity: Mechanic = {
  id: 'identity',
  causes: ['unauthorized-access', 'stale-credential', 'auth-unavailable', 'auth-slow'],
  causeWeights: { 'unauthorized-access': 5, 'stale-credential': 5 },
  slowCauses: ['auth-slow'],
  nonErrorCauses: ['unauthorized-access', 'stale-credential'],
  timelineKinds: ['rogue-call', 'credential-revoked', 'auth-saturated'],
  eventKinds: ['workload-compromised', 'credential-revoked'],
  onWaveStart(sim) {
    sim.state.ext.identity = { rogues: [], revokedAt: -1 } satisfies IdentityState;
    for (const n of sim.state.nodes) {
      delete n.ext.identity;
      delete n.ext.refused;
    }
  },
  onEvent(sim, ev) {
    if (ev.kind === 'workload-compromised') {
      const r = { node: ev.target ?? '', type: String(ev.params?.type ?? 'rogue-call'), qps: Number(ev.params?.qps ?? 1) };
      level(sim).rogues.push(r);
      sim.timeline('rogue-call', r.node, undefined, r.qps);
      return true;
    }
    if (ev.kind === 'credential-revoked') {
      level(sim).revokedAt = sim.state.tick;
      const a = sim.state.nodes.find((n) => isAuth(sim, n));
      if (a) sim.timeline('credential-revoked', a.id);
      return true;
    }
    return false;
  },
  preTick(sim) {
    const wave = sim.waveDef();
    const st = level(sim);
    if (!wave || sim.state.waveTick * TICK_SEC > wave.duration + 1e-9) return;
    for (const r of st.rogues) {
      const node = sim.node(r.node);
      const stages = sim.content.traffic[r.type]?.stages;
      if (!node || node.down || !stages) continue;
      // The compromised service calls what it normally calls: the stage after its own.
      const stage = stages.findIndex((s) => sim.comp(node).provides.includes(s)) + 1;
      sim.route(node, { type: r.type, count: r.qps * TICK_SEC, stage, latencyMs: 0, jitterMs: 0, hot: null, hotMs: 0 });
    }
  },
  beforeServe(sim, node) {
    const ref = node.ext.refused as Refused | undefined;
    if (ref) {
      ref.rate = ref.rate * (1 - ALPHA) + (ref.tick / TICK_SEC) * ALPHA;
      ref.tick = 0;
    }
    if (!isAuth(sim, node)) return;
    const st = auth(node);
    st.ask = st.ask * (1 - ALPHA) + st.askTick * ALPHA;
    st.lost = st.lost * (1 - ALPHA) + st.lostTick * ALPHA;
    st.askTick = 0;
    st.lostTick = 0;
  },
  /** A slower authentication service also answers proportionally fewer checks. */
  capacity(sim, node) {
    if (!isAuth(sim, node)) return undefined;
    const def = sim.comp(node);
    return (def.tiers[node.tier]!.capacity * def.serviceMs) / Math.max(1e-9, sim.serviceMs(node));
  },
  onServed(sim, node, b) {
    const tr = sim.content.traffic[b.type]!;
    const mode = verifyMode(node);
    if (mode === 'off' || b.meta?.background === true) return undefined;
    const id = tr.params?.identity;
    if (id === 'none') {
      refuse(node, b.count);
      return [];
    }
    const a = authOf(sim, node);
    const ttl = ttlOf(a);
    const renewed = mode === 'signed' && b.meta?.tok === 1;
    const asks = mode === 'introspect' ? 1 : renewed ? 0 : 1 / ttl;
    const base: Batch = { ...b, latencyMs: b.latencyMs + (mode === 'introspect' ? 0 : LOCAL_MS), ...(mode === 'signed' ? { meta: { ...b.meta, tok: 1 } } : {}) };
    if (id === 'revoked') {
      const at = level(sim).revokedAt;
      const fresh = at < 0 || (sim.state.tick - at) * TICK_SEC < ttl;
      if (mode === 'introspect' ? at >= 0 : !fresh) {
        refuse(node, b.count);
        return [];
      }
      return [{ ...base, meta: { ...base.meta, stale: 1 } }];
    }
    if (asks <= 0) return [base];
    const asking = b.count * asks;
    const lost = asking * lostShare(a);
    if (a) {
      auth(a).askTick += asking;
      sim.route(node, { type: CHECK, count: asking, stage: 0, latencyMs: 0, jitterMs: 0, hot: null, hotMs: 0, meta: { background: true } });
    }
    if (lost > 0) sim.bad(a?.id ?? node.id, lost, 'auth-unavailable', { ...b, count: lost });
    const waiting = asking - lost;
    const free = b.count - asking;
    const out: Batch[] = free > 1e-12 ? [{ ...base, count: free }] : [];
    if (waiting <= 1e-12) return out;
    const d = localDelay(sim, a!);
    const wait = d.det + d.rnd + LINK_MS;
    const slower = wait > sim.comp(a!).serviceMs * 3 && wait > b.hotMs;
    out.push({
      ...base,
      count: waiting,
      latencyMs: base.latencyMs + d.det + LINK_MS,
      jitterMs: base.jitterMs + d.rnd,
      ...(slower ? { hot: a!.id, hotMs: wait, slowCause: 'auth-slow' } : {}),
    });
    return out;
  },
  onComplete(sim, node, b) {
    const id = sim.content.traffic[b.type]?.params?.identity;
    if (id === undefined) return;
    // No batch: the call itself is attack traffic, the damage is real.
    sim.bad(node.id, b.count, id === 'revoked' && b.meta?.stale === 1 ? 'stale-credential' : 'unauthorized-access');
  },
  interceptBad(sim, nodeId, count, _cause, b) {
    if (b.type !== CHECK) return 0;
    const n = sim.node(nodeId);
    if (n && isAuth(sim, n)) {
      const st = auth(n);
      st.lostTick += count;
      if (st.lost > 1 && sim.state.stats.seen['auth-saturated'] === undefined) {
        sim.state.stats.seen['auth-saturated'] = true;
        sim.timeline('auth-saturated', nodeId, undefined, Math.round(sim.capacity(n)));
      }
    }
    return count;
  },
  nodeInfo(sim, node) {
    if (sim.state.phase !== 'wave') return undefined;
    const r = node.ext.refused as Refused | undefined;
    return r && r.rate >= 0.5 ? { key: 'info.blocked', params: { v: Math.round(r.rate) } } : undefined;
  },
  inspect(sim, node) {
    if (isAuth(sim, node)) return [{ key: 'inspect.token-window', params: { v: ttlOf(node) } }];
    if (node.config.verifyMode === undefined) return undefined;
    return authOf(sim, node) || verifyMode(node) === 'off' ? undefined : [{ key: 'inspect.no-auth-link' }];
  },
};
