import type { Advice, AdviceStep, GapPart, Scalar, Sim } from '../sim';
import { t } from '../i18n';
import type { Game } from './game';

/** Whether the advice is worth showing: it holds the wave, or would have with a fresh budget. */
export function adviceUseful(a: Advice): boolean {
  return a.steps.length > 0 && (a.holds || (a.after < 0.75 && a.after < a.before * 0.7));
}

/** The advice as a list of instructions in the player's terms. */
export function describeAdvice(game: Game, advice: Advice): string[] {
  const sim = game.sim;
  if (!sim) return [];
  const compName = (id: string, region?: string) => inRegion(sim, t(sim.content.components[id]!.nameKey), region);
  const componentOf = (node: string) => sim.node(node)?.component ?? advice.created[node]!;
  const label = (node: string) => (sim.node(node) ? game.nodeLabel(node) : compName(componentOf(node)));
  const out: string[] = [];
  const steps = advice.steps;
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i]!;
    switch (s.kind) {
      case 'configure':
        out.push(setting(sim, label(s.node), componentOf(s.node), s.key, s.value, s.from));
        break;
      case 'upgrade': {
        let n = 1;
        while (isSame(steps[i + 1], s)) n++, i++;
        const tiers = sim.content.components[componentOf(s.node)]!.tiers;
        const from = sim.node(s.node)?.tier ?? 0;
        out.push(t('advice.upgrade', { node: label(s.node), from: from + 1, to: Math.min(tiers.length, from + 1 + n) }));
        break;
      }
      case 'remove':
        out.push(t('advice.remove', { node: label(s.node) }));
        break;
      case 'beside': {
        const isMore = (x: AdviceStep | undefined): boolean => x?.kind === 'beside' && x.component === s.component && componentOf(x.ref) === s.component;
        if (isMore(s)) {
          let n = 1;
          while (isMore(steps[i + 1])) n++, i++;
          out.push(t('advice.more', { n, comp: compName(s.component, s.region), node: label(s.ref) }));
        } else out.push(t('advice.beside', { comp: compName(s.component, s.region), node: label(s.ref) }));
        break;
      }
      case 'before':
        out.push(t('advice.before', { comp: compName(s.component, s.region), node: label(s.ref) }));
        break;
      case 'insert': {
        const names = (ids: string[]) => ids.map(label).join(t('ui.listSep'));
        const comp = compName(s.component, s.region);
        if (s.from.length + s.to.length === 0) out.push(t('gap.add', { comp, n: 1 }));
        else out.push(t(s.from.length === 0 ? 'advice.insertTo' : s.to.length === 0 ? 'advice.insertFrom' : 'advice.insert', { comp, from: names(s.from), to: names(s.to) }));
        break;
      }
      case 'bypass':
        out.push(t('advice.bypass', { node: label(s.node) }));
        break;
      case 'alone':
        out.push(t('advice.alone', { comp: compName(s.component, s.region) }));
        break;
    }
    if ('set' in s && s.set) out.push(setting(sim, compName(s.component, s.region), s.component, s.set.key, s.set.value));
  }
  return out.map(spaced);
}

/** The differences from a reference architecture that passes the level, in the player's terms. */
export function describeGap(game: Game, gap: readonly GapPart[]): string[] {
  const sim = game.sim;
  if (!sim) return [];
  return gap.map((p) => {
    const comp = inRegion(sim, t(sim.content.components[p.component]!.nameKey), p.region);
    if (p.kind === 'set') return spaced(setting(sim, comp, p.component, p.key, p.value));
    if (p.kind === 'tier') return spaced(t('gap.tier', { comp, to: p.tier + 1 }));
    return spaced(t(`gap.${p.kind}`, { comp, n: p.count }));
  });
}

/** Name the region too in levels that have several. */
function inRegion(sim: Sim, comp: string, region?: string): string {
  const r = sim.level.regions?.find((x) => x.id === region);
  return r ? t('advice.inRegion', { comp, region: t(r.nameKey) }) : comp;
}

/** Names mix Chinese and Latin: put the customary space between them. */
const spaced = (s: string) => s.replace(/([\u4e00-\u9fff])([A-Za-z0-9#])/g, '$1 $2').replace(/([A-Za-z0-9])([\u4e00-\u9fff])/g, '$1 $2');

const isSame = (a: AdviceStep | undefined, b: AdviceStep) => a !== undefined && JSON.stringify(a) === JSON.stringify(b);

function setting(sim: Sim, node: string, component: string, key: string, value: Scalar, from?: Scalar): string {
  const field = t(`config.${key}.name`);
  if (typeof value === 'boolean') return t(value ? 'advice.on' : 'advice.off', { node, field });
  const f = sim.content.components[component]?.config?.find((x) => x.key === key);
  const show = (v: Scalar) => (f?.kind === 'number' ? `${v}${f.unit ? ` ${f.unit}` : ''}` : t(`config.${key}.${String(v)}`));
  return from === undefined ? t('advice.set', { node, field, to: show(value) }) : t('advice.change', { node, field, from: show(from), to: show(value) });
}
