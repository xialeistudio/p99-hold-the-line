import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { adviceUseful, describeAdvice, describeGap } from '../app/advice';
import type { Game, SignalSample, Speed } from '../app/game';
import { cards, CHAPTERS, levels } from '../content';
import { loadProgress } from '../save/progress';
import { getLocale, setLocale, t } from '../i18n';
import { autoscaleState, isStandalone, rateAt, starThresholds, starsFor, TICK_SEC, type ConfigField, type LevelDef, type NodeState, type Sim, type WaveDef, type WaveReport, waveIncomeCap } from '../sim';
import { Histogram, Sparkline } from './charts';
import { Fx } from './fx';
import { fmt, ms, pct, useGame } from './useGame';

/** Utilization above this is shown as a warning: queueing delay climbs steeply past it. */
const SATURATION_WARN = 0.8;

export function App({ game }: { game: Game }) {
  useGame(game);
  const [screen, setScreen] = useState<'menu' | 'play'>('menu');
  const start = (i: number) => {
    game.load(levels[i]!);
    setScreen('play');
  };
  const back = () => {
    game.unload();
    setScreen('menu');
  };
  return (
    <>
      <button class="lang" onClick={() => setLocale(getLocale() === 'zh-CN' ? 'en' : 'zh-CN')}>
        {t('ui.language')}
      </button>
      {screen === 'menu' || !game.sim ? <Menu onStart={start} /> : <Play game={game} onBack={back} onStart={start} />}
    </>
  );
}

/** The level's objective in words. Levels that measure something else than request latency bring their own text. */
function sloText(level: LevelDef, form: 'slo' | 'sloValue'): string {
  const { target, latencyMs } = level.slo;
  const key = level.latencyLabelKey ? `${level.latencyLabelKey}.${form}` : form === 'slo' ? 'ui.slo' : 'brief.sloValue';
  return t(key, { target: pct(target, 1), time: latencyMs >= 1000 ? `${latencyMs / 1000} s` : `${latencyMs} ms` });
}

function Menu({ onStart }: { onStart: (i: number) => void }) {
  const progress = loadProgress();
  return (
    <div class="menu">
      <Wordmark />
      <p class="tagline">{t('game.tagline')}</p>
      <div class="level-list">
        {CHAPTERS.filter((ch) => ch.levels.length > 0).map((ch) => (
          <>
            <h2>{t(ch.titleKey)}</h2>
            {ch.levels.map((l) => {
              const i = levels.indexOf(l);
              return (
          <button class="level-card" onClick={() => onStart(i)}>
            <span class="level-id">{l.id}</span>
            <span class="level-names">
              <span class="level-code">{t(l.codeKey)}</span>
              <span class="level-subtitle">{t(l.subtitleKey)}</span>
            </span>
            <span class="level-meta">
              <span class="level-stars">{starText(progress.stars[l.id] ?? 0)}</span>
              <span class="level-slo">{sloText(l, 'slo')}</span>
            </span>
          </button>
              );
            })}
          </>
        ))}
      </div>
    </div>
  );
}

/** Title lockup: a latency line that spikes toward the SLO and is held below it. */
function Wordmark() {
  return (
    <div class="wordmark">
      <div class="wm-p99">P99</div>
      <svg class="wm-line" viewBox="0 0 360 40" preserveAspectRatio="none" aria-hidden="true">
        <line x1="0" y1="10" x2="360" y2="10" class="wm-slo" />
        <path d="M0,34 L40,33 L70,31 L95,27 L112,20 L124,13 L134,17 L150,24 L175,26 L210,25 L250,26 L300,25 L360,25" class="wm-trace" />
      </svg>
      <div class="wm-sub">{t('game.subtitle')}</div>
    </div>
  );
}

function Play({ game, onBack, onStart }: { game: Game; onBack: () => void; onStart: (i: number) => void }) {
  const sim = game.sim!;
  const s = sim.state;
  const levelIdx = levels.findIndex((l) => l.id === sim.level.id);
  const ended = s.phase === 'won' || s.phase === 'lost';
  useEffect(() => {
    // Shake the board when the line breaks.
    const stage = document.getElementById('stage');
    stage?.classList.toggle('shake', game.finale?.kind === 'lost');
  }, [game.finale]);
  return (
    <>
      <Hud game={game} />
      {s.phase === 'prep' && <Palette game={game} />}
      <Inspector game={game} />
      <AlertPanel game={game} />
      <BottomBar game={game} onBack={onBack} />
      {game.showBrief && <Briefing game={game} />}
      {ended && <Fx key={`${sim.level.id}-${s.tick}`} kind={s.phase === 'won' ? 'won' : 'lost'} power={s.stars} />}
      {!ended && game.report && <Fx key={`cleared-${s.tick}`} kind="cleared" />}
      {game.finale && (
        <div class={`finale ${game.finale.kind}`} onClick={() => game.skipFinale()}>
          <div class="finale-text">{t(game.finale.kind === 'won' ? 'ui.won' : 'ui.lost')}</div>
          <div class="finale-sub">{t('ui.pressAnyKey')}</div>
        </div>
      )}
      {game.report && <ReportModal game={game} report={game.report} />}
      {!game.report && !game.finale && ended && (
        <Modal wide>
          {s.phase === 'won' ? <WinSummary game={game} /> : <LossSummary game={game} />}
          <div class="actions">
            <Btn k="escape" class="ghost" onClick={onBack}>
              {t('ui.backToLevels')}
            </Btn>
            <button
              class="ghost"
              onClick={() => {
                game.report = s.reports[s.reports.length - 1] ?? null;
                game.notify();
              }}
            >
              {t('ui.fullReport')}
            </button>
            <button class="ghost" onClick={() => onStart(levelIdx)}>
              {t('ui.retryLevel')}
            </button>
            {s.phase === 'lost' && game.checkpoint && (
              <button class="ghost" onClick={() => game.retryWave(false)} title={t('ui.restoreWaveNote')}>
                {t('ui.restoreWave')}
              </button>
            )}
            {s.phase === 'lost' && game.attempt && (
              <Btn k="enter r" class="primary" onClick={() => game.retryWave(true)} title={t('ui.retryWaveNote')}>
                {t('ui.retryWave', { n: s.wave + 1 })}
              </Btn>
            )}
            {s.phase === 'won' && levelIdx + 1 < levels.length && (
              <Btn k="enter" class="primary" onClick={() => onStart(levelIdx + 1)}>
                {t('ui.next')} →
              </Btn>
            )}
          </div>
        </Modal>
      )}
      {game.showHelp && <Help game={game} />}
      {game.toast && <div class="toast">{game.toast.text}</div>}
    </>
  );
}

// ------------------------------------------------------------------ HUD

function Hud({ game }: { game: Game }) {
  const sim = game.sim!;
  const s = sim.state;
  const live = s.phase === 'wave';
  const slo = sim.level.slo;
  const left = sim.budgetLeft();
  const [two, three] = starThresholds(sim.level);
  const traffic = live ? sim.liveTraffic() : null;
  const errors = live ? sim.liveErrorRate() : null;
  const p99 = live ? sim.liveP99() : null;
  const sat = live ? sim.liveSaturation() : null;
  const series = (k: keyof SignalSample) => game.signals.map((x) => x[k]);
  const wave = sim.waveDef();
  return (
    <div class="hud">
      <div class="hud-block hud-level">
        <div class="hud-title">
          <span class="hud-id">{sim.level.id}</span> {t(sim.level.codeKey)}
        </div>
        <div class="hud-sub">{t(sim.level.subtitleKey)}</div>
        <div class="hud-sub">
          {t('ui.wave', { n: Math.min(s.wave + 1, sim.level.waves.length), total: sim.level.waves.length })}
          <span class="mono"> · {sloText(sim.level, 'slo')}</span>
          {wave?.boss && s.phase !== 'won' && <span class="tag boss">{t('ui.boss')}</span>}
          {sim.hasSignalView() && (
            <span class={`tag view ${sim.signalView()}`} title={t(`view.${sim.signalView()}.desc`)}>
              {t(`view.${sim.signalView()}`)}
            </span>
          )}
        </div>
      </div>

      <div class="signals">
        <Signal label={t('signal.traffic')} tip={t('signal.traffic.desc')} value={traffic === null ? '—' : fmt(traffic)} unit="QPS">
          <Sparkline values={series('traffic')} />
        </Signal>
        <Signal label={t('signal.errors')} tip={t('signal.errors.desc')} value={errors === null ? '—' : pct(errors, 2)} bad={errors !== null && errors > 1 - slo.target}>
          <Sparkline values={series('errors')} threshold={1 - slo.target} />
        </Signal>
        <Signal label={t(sim.level.latencyLabelKey ?? 'signal.latency')} tip={t(`${sim.level.latencyLabelKey ?? 'signal.latency'}.desc`)} value={ms(p99)} bad={p99 !== null && p99 > slo.latencyMs} primary>
          <Sparkline values={series('p99')} threshold={slo.latencyMs} max={slo.latencyMs * 2} width={120} />
        </Signal>
        <Signal
          label={t('signal.saturation')}
          tip={t('signal.saturation.desc')}
          value={sat === null ? '—' : pct(sat.value, 0)}
          bad={sat !== null && sat.value > SATURATION_WARN}
          sub={sat ? game.nodeLabel(sat.node) : undefined}
        >
          <Sparkline values={series('saturation')} threshold={SATURATION_WARN} max={1.2} />
        </Signal>
      </div>

      <div class="hud-block budget" title={t('ui.budget.desc')}>
        <div class="hud-label">
          {t('ui.budget')} <span class="mono">{pct(left, 0)}</span> <span class="budget-stars">{starText(left > 0 ? starsFor(left, sim.level) : 0)}</span>
        </div>
        <div class="budget-bar">
          <div class={`budget-fill ${left >= three ? '' : left >= two ? 'mid' : 'low'}`} style={{ width: `${left * 100}%` }} />
          {[two, three].map((x, i) => (
            <div class={`star-mark ${left >= x ? '' : 'missed'}`} style={{ left: `${x * 100}%` }} title={t('ui.starMark', { n: i + 2, v: pct(x, 0) })} />
          ))}
        </div>
        <div class="hud-label">
          {t('ui.money')} <span class="mono money">💰 {fmt(s.money)}</span>
        </div>
        <div class="hud-sub mono">{t('ui.upkeep', { v: fmt(sim.upkeepPerSec(), 1) })}</div>
        {game.netRate() !== null && (
          <div class={`hud-sub mono ${game.netRate()! < 0 ? 'neg' : 'pos'}`}>
            {t('ui.netRate', { v: (game.netRate()! >= 0 ? '+' : '−') + fmt(Math.abs(game.netRate()!), 1) })}
          </div>
        )}
      </div>
    </div>
  );
}

function Signal(props: {
  label: string;
  tip: string;
  value: string;
  unit?: string;
  bad?: boolean;
  primary?: boolean;
  sub?: string | undefined;
  children: ComponentChildren;
}) {
  return (
    <div class={`signal ${props.primary ? 'primary' : ''}`} title={props.tip}>
      <div class="hud-label">{props.label}</div>
      <div class={`signal-value ${props.bad ? 'bad' : ''}`}>
        {props.value}
        {props.unit && <span class="unit"> {props.unit}</span>}
      </div>
      {props.children}
      <div class="signal-sub">{props.sub ?? ' '}</div>
    </div>
  );
}

// ------------------------------------------------------------------ panels

function Palette({ game }: { game: Game }) {
  const sim = game.sim!;
  if (sim.level.unlocked.length === 0) return null;
  return (
    <div class="palette">
      <div class="panel-title">{t('ui.build')}</div>
      {sim.level.unlocked.map((id, i) => {
        const def = sim.content.components[id]!;
        const tier = def.tiers[0]!;
        const active = game.view.placing === id;
        const quota = sim.level.quota?.[id];
        const afford = sim.state.money >= tier.cost && sim.quotaLeft(id) > 0;
        return (
          <button
            data-key={i < 9 ? String(i + 1) : undefined}
            class={`palette-item ${active ? 'active' : ''} ${afford ? '' : 'disabled'}`}
            title={t(def.descKey)}
            onClick={() => {
              game.view.placing = active ? null : id;
              game.view.selectedNode = null;
              game.view.selectedLink = null;
              game.notify();
            }}
          >
            <span class="pi-name">
              {t(def.nameKey)}
              {i < 9 && <kbd>{i + 1}</kbd>}
            </span>
            {def.autoscale ? (
              <>
                <span class="pi-meta">💰{tier.cost}</span>
                <span class="pi-meta">{t('ui.perInstance', { cap: def.autoscale.unitCapacity, v: def.autoscale.unitUpkeep })}</span>
              </>
            ) : (
              <>
                <span class="pi-meta">
                  💰{tier.cost}{isStandalone(def) ? '' : ` · ${tier.hitRatio !== undefined ? t('ui.hitRatio', { v: pct(tier.hitRatio, 0) }) : `${tier.capacity} QPS`}`}
                </span>
                <span class="pi-meta">{t('ui.upkeepShort', { v: tier.upkeep })}</span>
              </>
            )}
            {quota !== undefined && <span class="pi-meta">{t('ui.quota', { n: quota - sim.quotaLeft(id), max: quota })}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Pages raised by alerting mechanics (Sim.alerts). Shown only in levels that have alerting. */
function AlertPanel({ game }: { game: Game }) {
  const sim = game.sim!;
  const alerts = sim.alerts();
  if (alerts === null || sim.state.phase === 'won' || sim.state.phase === 'lost') return null;
  return (
    <div class="alerts">
      <div class="panel-title">{t('ui.alerts')}</div>
      {alerts.length === 0 ? (
        <div class="muted">{t('ui.alerts.none')}</div>
      ) : (
        <ul>
          {alerts.slice(0, 6).map((a) => {
            const node = typeof a.label.params?.node === 'string' ? sim.node(a.label.params.node) : undefined;
            const params = node ? { ...a.label.params, node: game.nodeLabel(node.id) } : a.label.params;
            return (
              <li>
                <span class="mono dim">{formatTime(a.t)}</span> {t(a.label.key, params)}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Inspector({ game }: { game: Game }) {
  const sim = game.sim!;
  const s = sim.state;
  const prep = s.phase === 'prep';
  if (game.view.selectedLink) {
    const l = s.links.find((x) => x.id === game.view.selectedLink);
    if (!l) return null;
    return (
      <div class="inspector">
        <div class="panel-title">
          {game.nodeLabel(l.from)} → {game.nodeLabel(l.to)}
        </div>
        {prep && (
          <Btn
            k="delete"
            onClick={() => {
              game.command({ kind: 'disconnect', link: l.id });
              game.view.selectedLink = null;
              game.notify();
            }}
          >
            {t('ui.disconnect')}
          </Btn>
        )}
      </div>
    );
  }
  const n = game.view.selectedNode ? sim.node(game.view.selectedNode) : undefined;
  if (!n) return null;
  const def = sim.comp(n);
  const tier = def.tiers[n.tier]!;
  const next = def.tiers[n.tier + 1];
  return (
    <div class="inspector">
      <div class="panel-title">{game.nodeLabel(n.id)}</div>
      <p class="desc">{t(def.descKey)}</p>
      {sim.level.prebuilt?.some((p) => p.id === n.id) && !sim.isFixed(n) && <p class="muted">{t('ui.prebuiltNode')}</p>}
      {!def.source && (
        <ul class="stats">
          {def.tiers.length > 1 && <li>{t('ui.tier', { n: n.tier + 1, max: def.tiers.length })}</li>}
          {def.autoscale ? (
            <>
              <li>{t('ui.instances', { n: autoscaleState(n)?.instances ?? 0, p: autoscaleState(n)?.pending.length ?? 0 })}</li>
              <li>{t('ui.instancesRange', { min: Number(n.config.minInstances ?? def.autoscale.defaultMin), max: def.autoscale.maxInstances })}</li>
              <li>{t('ui.perInstance', { cap: def.autoscale.unitCapacity, v: def.autoscale.unitUpkeep })}</li>
            </>
          ) : tier.hitRatio !== undefined ? (
            <li>{t('ui.hitRatio', { v: pct(tier.hitRatio, 0) })}</li>
          ) : isStandalone(def) ? null : (
            <li>{t('ui.capacity', { v: def.params?.liveCapacity ? qps(sim.capacity(n)) : tier.capacity })}</li>
          )}
          {!def.autoscale && <li>{t('ui.upkeepShort', { v: tier.upkeep })}</li>}
          {s.phase === 'wave' && !def.cacheFor && !isStandalone(def) && sim.observed(n) && (
            <>
              <li>{t('ui.load', { v: pct(n.arrivalRate / Math.max(1e-9, sim.capacity(n)), 0) })}</li>
              <li>{t('ui.queue', { v: fmt(n.queued) })}</li>
              <li>{t('ui.wait', { v: fmt(n.waitMs) })}</li>
            </>
          )}
        </ul>
      )}
      {sim.observed(n) && sim.inspect(n).length > 0 && (
        <ul class="stats">
          {sim.inspect(n).map((l) => (
            <li>{t(l.key, l.params)}</li>
          ))}
        </ul>
      )}
      {(def.config ?? []).map((f) => (
        <ConfigControl game={game} node={n} field={f} editable={prep || (s.phase === 'wave' && !!f.live)} />
      ))}
      {prep && !def.source && (
        <div class="inspector-actions">
          {next ? (
            <Btn k="u" class="primary" onClick={() => game.command({ kind: 'upgrade', node: n.id })}>
              {next.hitRatio !== undefined
                ? t('ui.upgradeCache', { v: next.cost, hit: pct(next.hitRatio, 0) })
                : t('ui.upgrade', { v: next.cost, cap: next.capacity })}
            </Btn>
          ) : def.tiers.length > 1 ? (
            <span class="muted">{t('ui.maxTier')}</span>
          ) : null}
          {sim.isFixed(n) ? (
            <span class="muted">{t('error.prebuilt-fixed')}</span>
          ) : (
            <Btn
              k="delete"
              onClick={() => {
                game.command({ kind: 'remove', node: n.id });
                game.view.selectedNode = null;
                game.notify();
              }}
            >
              {n.prepSpent > 0
                ? t('ui.removeRefund', { v: n.prepSpent })
                : sim.nodeUpkeep(n) > 0
                  ? t('ui.removeSaves', { v: fmt(sim.nodeUpkeep(n), 1) })
                  : t('ui.removeNoRefund')}
            </Btn>
          )}
        </div>
      )}
    </div>
  );
}

/** Inspector control generated from a component's ConfigField (select / number / toggle). */
function ConfigControl({ game, node, field, editable }: { game: Game; node: NodeState; field: ConfigField; editable: boolean }) {
  const v = node.config[field.key] ?? field.default;
  const set = (value: string | number | boolean) => game.command({ kind: 'configure', node: node.id, key: field.key, value });
  return (
    <div class="policy" title={t(`config.${field.key}.desc`)}>
      <div class="hud-label">
        {t(`config.${field.key}.name`)}
        {field.live && <span class="tag live">{t('config.live')}</span>}
      </div>
      {field.kind === 'select' && (
        <>
          <div class="policy-options">
            {field.options.map((o) => (
              <button class={v === o ? 'active' : ''} disabled={!editable} onClick={() => set(o)}>
                {t(`config.${field.key}.${o}`)}
              </button>
            ))}
          </div>
          <p class="desc">{t(`config.${field.key}.${String(v)}.desc`)}</p>
        </>
      )}
      {field.kind === 'number' && (
        <div class="stepper">
          <button disabled={!editable || Number(v) - field.step < field.min} onClick={() => set(round(Number(v) - field.step))}>
            −
          </button>
          <input
            class="stepper-input"
            type="number"
            inputMode="numeric"
            min={field.min}
            max={field.max}
            step={field.step}
            value={String(v)}
            disabled={!editable}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
            }}
            onChange={(e) => {
              const el = e.currentTarget as HTMLInputElement;
              const raw = Number(el.value);
              // snap to the field's step and clamp, so typed values stay on the same grid as −/+
              const next = Number.isFinite(raw)
                ? Math.min(field.max, Math.max(field.min, field.min + Math.round((raw - field.min) / field.step) * field.step))
                : Number(v);
              el.value = String(round(next));
              if (round(next) !== Number(v)) set(round(next));
            }}
          />
          {field.unit && <span class="stepper-unit">{field.unit}</span>}
          <button disabled={!editable || Number(v) + field.step > field.max} onClick={() => set(round(Number(v) + field.step))}>
            +
          </button>
        </div>
      )}
      {field.kind === 'toggle' && (
        <div class="policy-options">
          <button class={v === true ? 'active' : ''} disabled={!editable} onClick={() => set(!v)}>
            {t(v ? 'ui.on' : 'ui.off')}
          </button>
        </div>
      )}
    </div>
  );
}

function round(x: number): number {
  return Math.round(x * 1000) / 1000;
}

function BottomBar({ game, onBack }: { game: Game; onBack: () => void }) {
  const sim = game.sim!;
  const s = sim.state;
  const wave = sim.waveDef();
  const bar = useRef<HTMLDivElement>(null);
  // The bar grows with the forecast text: keep the lowest row of the board above it.
  useLayoutEffect(() => {
    if (bar.current) game.renderer?.reserveBottom(window.innerHeight - bar.current.offsetTop + 16);
  });
  return (
    <div class="bottombar" ref={bar}>
      {s.phase === 'prep' && s.wave === 0 && !game.showBrief && <div class="howto">{t('ui.howto')}</div>}
      <button class="ghost" onClick={onBack}>
        ← {t('ui.backToLevels')}
      </button>
      <Btn
        k="b"
        class="ghost"
        onClick={() => {
          game.showBrief = true;
          game.notify();
        }}
      >
        {t('ui.brief')}
      </Btn>
      <Btn
        k="?"
        class="ghost"
        onClick={() => {
          game.showHelp = true;
          game.notify();
        }}
      >
        {t('ui.help')}
      </Btn>
      {s.phase === 'prep' && wave && (
        <>
          <Forecast wave={wave} sim={sim} />
          <Btn k="space" class="primary" onClick={() => game.command({ kind: 'start-wave' })}>
            ▶ {t('ui.startWave', { n: s.wave + 1 })}
          </Btn>
        </>
      )}
      {s.phase === 'wave' && wave && (
        <>
          <div class="progress" title={wave.introKey ? t(wave.introKey) : ''}>
            <div class="progress-fill" style={{ width: `${Math.min(1, (s.waveTick * TICK_SEC) / wave.duration) * 100}%` }} />
            {(wave.events ?? []).filter((e) => e.params?.hidden !== true).map((e) => (
              <div class="progress-event" style={{ left: `${(e.at / wave.duration) * 100}%`, width: `${((e.duration ?? 1) / wave.duration) * 100}%` }} />
            ))}
          </div>
          <div class="speed">
            <Btn k="space" class={game.paused ? 'primary' : ''} onClick={() => game.togglePause()}>
              {game.paused ? `▶ ${t('ui.resume')}` : `❚❚ ${t('ui.pause')}`}
            </Btn>
            {([1, 2, 4] as Speed[]).map((v, i) => (
              <button data-key={String(i + 1)} class={game.speed === v ? 'active' : ''} onClick={() => game.setSpeed(v)}>
                {v}×
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Peak total request rate of a wave, sampled once per second. */
function wavePeak(wave: WaveDef): number {
  let peak = 0;
  for (let sec = 0; sec <= wave.duration; sec++) {
    let r = 0;
    for (const st of wave.traffic) r += rateAt(st.rate, sec);
    peak = Math.max(peak, r);
  }
  return peak;
}

/** Small capacities (a GPU serves a few requests per second) need the decimal. */
const qps = (v: number) => (v < 10 ? fmt(v, 1) : fmt(v));

function Forecast({ wave, sim }: { wave: WaveDef; sim: Sim }) {
  // Cash flow if every request succeeds, with today's architecture (autoscaling may add upkeep).
  const income = waveIncomeCap(sim.level, wave, sim.content);
  const upkeep = sim.upkeepPerSec() * wave.duration;
  const net = income - upkeep;
  const money = sim.state.money;
  return (
    <div class="forecast">
      <div class="forecast-head">
        <span class="hud-label">{t('forecast.label')}</span>
        {wave.boss && <span class="tag boss">{t('ui.boss')}</span>}
        <span class="mono">{t('forecast.summary', { peak: fmt(wavePeak(wave)), sec: wave.duration })}</span>
      </div>
      {wave.introKey && <div class="forecast-text">{t(wave.introKey)}</div>}
      <div class="forecast-money" title={t('forecast.cashNote')}>
        {t('forecast.cash', { income: fmt(income), upkeep: fmt(upkeep) })}
        {sim.level.regions && ` · ${t('forecast.noTransfer')}`}
        {net < 0 && <span class="neg"> · ⚠ {net + money < 0 ? t('forecast.bankrupt', { loss: fmt(-net) }) : t('forecast.loss', { loss: fmt(-net) })}</span>}
      </div>
      {(wave.events ?? []).filter((e) => e.params?.hidden !== true).map((e) => (
        <div class="forecast-event">⚠ {t(`forecast.${e.kind}`, { at: e.at, dur: e.duration ?? 0, ...(e.params ?? {}) } as Record<string, string | number>)}</div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ modals

/** "App service ×2 · Inventory service, 3 links" for the briefing. */
function prebuiltSummary(sim: Sim): string {
  const counts = new Map<string, number>();
  for (const p of sim.level.prebuilt ?? []) counts.set(p.component, (counts.get(p.component) ?? 0) + 1);
  const parts = [...counts].map(([id, n]) => t(sim.content.components[id]!.nameKey) + (n > 1 ? ` ×${n}` : ''));
  const links = sim.level.prelinks?.length ?? 0;
  return parts.join(' · ') + (links > 0 ? t('brief.prebuiltLinks', { n: links }) : '');
}

function Briefing({ game }: { game: Game }) {
  const sim = game.sim!;
  const lvl = sim.level;
  const close = () => {
    game.showBrief = false;
    game.notify();
  };
  return (
    <Modal>
      <div class="eyebrow">
        {t('brief.label')} · {lvl.id}
      </div>
      <h2 class="code-title">{t(lvl.codeKey)}</h2>
      <div class="subtitle">{t(lvl.subtitleKey)}</div>
      <p class="lead">{t(lvl.briefKey)}</p>
      <dl class="spec">
        <dt>{t('brief.slo')}</dt>
        <dd>{sloText(lvl, 'sloValue')}</dd>
        <dt>{t('brief.budget')}</dt>
        <dd>{t('brief.budgetValue', { n: fmt(sim.state.budget) })}</dd>
        <dt>{t('ui.starsLabel')}</dt>
        <dd>
          <StarRules level={lvl} />
        </dd>
        <dt>{t('brief.money')}</dt>
        <dd>💰 {fmt(lvl.startMoney)}</dd>
        {lvl.prebuilt && lvl.prebuilt.length > 0 && (
          <>
            <dt>{t('brief.prebuilt')}</dt>
            <dd>{prebuiltSummary(sim)}</dd>
          </>
        )}
        {lvl.unlocked.length > 0 && (
          <>
            <dt>{t('brief.components')}</dt>
            <dd>{lvl.unlocked.map((id) => t(sim.content.components[id]!.nameKey)).join(' · ')}</dd>
          </>
        )}
        <dt>{t('brief.waves')}</dt>
        <dd>{t('brief.wavesValue', { n: lvl.waves.length })}</dd>
      </dl>
      {lvl.requirements && lvl.requirements.length > 0 && (
        <>
          <h3>{t('brief.requirements')}</h3>
          <ul class="requirements">
            {lvl.requirements.map((r) => (
              <li class={`req ${r.kind}`}>
                <span class="req-mark">{r.kind === 'hard' ? '✅' : r.kind === 'latency' ? '⏱' : '🟡'}</span>
                {t(r.key)}
              </li>
            ))}
          </ul>
        </>
      )}
      <div class="actions">
        <Btn k="enter escape space b" class="primary" onClick={close}>
          {t('ui.play')}
        </Btn>
      </div>
    </Modal>
  );
}

function ReportModal({ game, report }: { game: Game; report: WaveReport }) {
  const sim = game.sim!;
  const slo = sim.level.slo;
  const rows = report.badBy.filter((r) => r.count >= 0.5);
  const failed = rows.filter((r) => !sim.slowCauses.has(r.cause)).reduce((a, r) => a + r.count, 0);
  const slow = rows.filter((r) => sim.slowCauses.has(r.cause)).reduce((a, r) => a + r.count, 0);
  const clean = rows.length === 0;
  const close = () => {
    game.report = null;
    game.notify();
  };
  return (
    <Modal wide>
      <h2>{t(clean ? 'report.titleClean' : 'report.title', { n: report.wave + 1 })}</h2>
      <h3>{t('report.impact')}</h3>
      <div class="report-grid">
        <Stat label={t('report.requests')} value={fmt(report.total)} />
        <Stat label={t('report.sli')} value={pct(report.sli, 2)} bad={report.sli < slo.target} />
        <Stat label={t('report.p50')} value={ms(report.p50Ms)} />
        <Stat label={t(sim.level.latencyLabelKey ?? 'report.p99')} value={ms(report.p99Ms)} bad={report.p99Ms > slo.latencyMs} />
        <Stat label={t('report.errors')} value={fmt(failed)} bad={failed >= 0.5} />
        <Stat label={t('report.slow')} value={fmt(slow)} bad={slow >= 0.5} />
        <Stat label={t('report.budgetUsed')} value={sim.state.budget > 0 ? pct(report.budgetUsed / sim.state.budget, 0) : '—'} bad={report.budgetUsed >= 0.5} />
        <Stat label={`${t('report.income')} / ${t('report.upkeep')}`} value={`+${fmt(report.income)} / −${fmt(report.upkeep)}`} />
      </div>
      <h3>{t('report.histogram')}</h3>
      <Histogram hist={report.latencyHist} slo={slo.latencyMs} p99={report.p99Ms} label={t(sim.level.latencyLabelKey ?? 'report.p99')} />
      {clean ? (
        <p class="muted">{t('report.noIssues')}</p>
      ) : (
        <>
          <h3>{t('report.sources')}</h3>
          <table class="sources">
            <tbody>
              {rows.slice(0, 5).map((r) => (
                <tr>
                  <td>{t('report.row', { node: game.reportNodeLabel(r.node), cause: t(`cause.${r.cause}`) })}</td>
                  <td class="num">{fmt(r.count)}</td>
                  <td class="num dim">{pct(r.cost / Math.max(1e-9, report.budgetUsed), 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {report.timeline.length > 0 && (
            <>
              <h3>{t('report.timeline')}</h3>
              <ul class="timeline">
                {report.timeline.map((e) => (
                  <li>
                    <span class="tl-time">{formatTime(e.t)}</span>
                    {t(`timeline.${e.kind}`, { node: game.reportNodeLabel(e.node), cause: e.cause ? t(`cause.${e.cause}`) : '', value: e.value ?? '' })}
                  </li>
                ))}
              </ul>
            </>
          )}
          <h3>{t('report.actions')}</h3>
          <ol class="actions-list">
            {[...new Set(rows.map((r) => r.cause))].slice(0, 3).map((cause) => (
              <li>{t(`action.${cause}`, { node: [...new Set(rows.filter((r) => r.cause === cause).map((r) => game.reportNodeLabel(r.node)))].join(t('ui.listSep')) })}</li>
            ))}
          </ol>
        </>
      )}
      <div class="actions">
        <Btn k="enter escape space" class="primary" onClick={close}>
          {t('ui.continue')}
        </Btn>
      </div>
    </Modal>
  );
}

/** "★★★ ≥ 60% · ★★ ≥ 35%": what each rating takes in this level. */
function StarRules({ level }: { level: LevelDef }) {
  const [two, three] = starThresholds(level);
  return (
    <>
      <span class="star-rule">★★★</span> {t('ui.starsNeed', { v: pct(three, 0) })} · <span class="star-rule">★★</span> {t('ui.starsNeed', { v: pct(two, 0) })}
    </>
  );
}

function WinSummary({ game }: { game: Game }) {
  const sim = game.sim!;
  const left = sim.budgetLeft();
  const stars = starsFor(left, sim.level);
  const goal = starThresholds(sim.level)[stars - 1];
  const worst = game.worstWave();
  return (
    <>
      <h2 class="won">{t('ui.won')}</h2>
      <div class="stars" aria-label={`${stars}/3`}>
        {[0, 1, 2].map((i) => (
          <span class={i < stars ? 'star on' : 'star'} style={{ animationDelay: `${0.15 + i * 0.22}s` }}>
            ★
          </span>
        ))}
      </div>
      <p>
        {t('ui.budgetLeft', { v: pct(left, 0) })}
        {goal !== undefined && <span class="muted"> · {t('ui.starsNext', { v: pct(Math.max(0.01, goal - left), 0), n: stars + 1 })}</span>}
      </p>
      <p class="muted">
        <StarRules level={sim.level} />
      </p>
      {stars < 3 && worst && (
        <>
          <h3>{t('win.where', { n: worst.wave + 1 })}</h3>
          <Diagnosis game={game} report={worst} />
          {!!game.threeStarGap?.length && (
            <>
              <h3>{t('win.how', { n: worst.wave + 1 })}</h3>
              <ol class="advice-steps">
                {describeGap(game, game.threeStarGap).map((line) => (
                  <li>{line}</li>
                ))}
              </ol>
            </>
          )}
        </>
      )}
      <Cards ids={sim.level.cards ?? []} closed={stars < 3} />
    </>
  );
}

/** Why the wave was lost, in numbers, and what would have held it. */
function LossSummary({ game }: { game: Game }) {
  const sim = game.sim!;
  const last = sim.state.reports[sim.state.reports.length - 1]!;
  const broke = last.lossReason === 'bankrupt';
  return (
    <>
      <h2 class="lost">{t('loss.title', { n: last.wave + 1 })}</h2>
      <p>{t(`ui.loss.${last.lossReason ?? 'budget'}`)}</p>
      <h3>{t('loss.why')}</h3>
      {broke ? (
        <p class="diagnosis">{t('loss.money', { income: fmt(last.income), upkeep: fmt(last.upkeep) })}</p>
      ) : (
        <Diagnosis game={game} report={last} />
      )}
      <AdviceBlock game={game} />
      {sim.level.hintKey && (
        <>
          <h3>{t('advice.idea')}</h3>
          <p class="hint">{t(sim.level.hintKey)}</p>
        </>
      )}
      <Cards ids={sim.level.cards ?? []} closed />
    </>
  );
}

/** The cause that cost a wave the most budget, with the load numbers that prove it. */
function Diagnosis({ game, report }: { game: Game; report: WaveReport }) {
  const sim = game.sim!;
  const top = report.badBy[0];
  if (!top) return null;
  const node = sim.node(top.node);
  // Load numbers explain congestion only, and must not leak what the player has no telemetry for.
  const peak = node && sim.observed(node) && CONGESTION.has(top.cause) ? report.peaks[top.node] : undefined;
  return (
    <div class="diagnosis">
      <div class="diagnosis-head">
        {t('report.row', { node: game.reportNodeLabel(top.node), cause: t(`cause.${top.cause}`) })}
        <span class="muted"> · {t('loss.share', { v: pct(top.cost / Math.max(1e-9, report.budgetUsed), 0) })}</span>
      </div>
      <p>{t(`action.${top.cause}`, { node: game.reportNodeLabel(top.node) })}</p>
      {peak && (
        <p class="evidence">
          {t('loss.peak', { t: peak.t, qps: qps(peak.qps), cap: qps(peak.capacity), util: pct(peak.qps / peak.capacity, 0) })}
          {peak.qps > peak.capacity * 1.02 && ` ${t('loss.over', { over: qps(peak.qps - peak.capacity) })}`}
        </p>
      )}
    </div>
  );
}

/** Causes that come from load exceeding what a node can do, where utilization is the evidence. */
const CONGESTION = new Set(['slow', 'timeout', 'queue-full', 'overload', 'pool-exhausted']);

function AdviceBlock({ game }: { game: Game }) {
  const a = game.advice;
  if (!a) return null;
  if (a.status === 'running') {
    return (
      <>
        <h3>{t('advice.title')}</h3>
        <p class="muted advice-running">{t('advice.running')}</p>
      </>
    );
  }
  const { advice } = a;
  if (!adviceUseful(advice)) {
    if (advice.gap.length === 0) return null;
    return (
      <>
        <h3>{t('gap.title')}</h3>
        <ol class="advice-steps">
          {describeGap(game, advice.gap).map((line) => (
            <li>{line}</li>
          ))}
        </ol>
        <p class="advice-result partial">{t('gap.note')}</p>
      </>
    );
  }
  const v = { before: pct(advice.before, 0), after: pct(advice.after, 0), left: pct(advice.available, 0) };
  return (
    <>
      <h3>{t(advice.holds ? 'advice.title' : 'advice.titlePartial')}</h3>
      <ol class="advice-steps">
        {describeAdvice(game, advice).map((line) => (
          <li>{line}</li>
        ))}
      </ol>
      <p class={advice.holds ? 'advice-result' : 'advice-result partial'}>
        {t(!advice.holds ? 'advice.tooLate' : Number.isFinite(advice.before) ? 'advice.holds' : 'advice.holdsBroke', v)}
        {advice.cost > 0 && ` ${t('advice.cost', { v: fmt(advice.cost) })}`}
      </p>
    </>
  );
}

function Help({ game }: { game: Game }) {
  const close = () => {
    game.showHelp = false;
    game.notify();
  };
  const space = t('keys.space');
  const groups: Array<[string, Array<[string[], string]>]> = [
    ['keys.prep', [[['1', '…', '9'], 'keys.place'], [[space], 'keys.start'], [['U'], 'keys.upgrade'], [['Delete'], 'keys.delete']]],
    ['keys.wave', [[[space], 'keys.pause'], [['1', '2', '3'], 'keys.speed']]],
    ['keys.any', [[['Enter'], 'keys.confirm'], [['Esc'], 'keys.cancel'], [['R'], 'keys.retry'], [['B'], 'keys.brief'], [['?'], 'keys.help']]],
  ];
  return (
    <Modal>
      <h2>{t('keys.title')}</h2>
      {groups.map(([title, rows]) => (
        <>
          <h3>{t(title)}</h3>
          <dl class="keys">
            {rows.map(([keys, text]) => (
              <>
                <dt>{keys.map((k) => (k === '…' ? ' … ' : <kbd>{k}</kbd>))}</dt>
                <dd>{t(text)}</dd>
              </>
            ))}
          </dl>
        </>
      ))}
      <div class="actions">
        <Btn k="enter escape space ?" class="primary" onClick={close}>
          {t('ui.close')}
        </Btn>
      </div>
    </Modal>
  );
}

const KEY_LABEL: Record<string, string> = { enter: '↵', escape: 'Esc', delete: 'Del' };

/** A button with keyboard shortcuts (`k`, space-separated, see src/app/keys.ts). The first is shown on it. */
function Btn({ k, children, ...rest }: { k: string; children: ComponentChildren; class?: string; title?: string; onClick: () => void }) {
  const first = k.split(' ')[0]!;
  return (
    <button {...rest} data-key={k}>
      {children}
      <kbd>{first === 'space' ? t('keys.space') : (KEY_LABEL[first] ?? first.toUpperCase())}</kbd>
    </button>
  );
}

function starText(n: number): string {
  return n > 0 ? '★'.repeat(n) + '☆'.repeat(3 - n) : '';
}

/** Knowledge cards for the level: what / why / fix / in the game / interview angle, with sources. */
function Cards({ ids, closed = false }: { ids: string[]; closed?: boolean }) {
  const list = ids.map((id) => cards[id]).filter((c) => c !== undefined);
  if (list.length === 0) return null;
  return (
    <div class="cards">
      <h3>{t('ui.cards')}</h3>
      {list.map((c) => (
        <details class="card" open={!closed}>
          <summary>{t(`card.${c.id}.title`)}</summary>
          {(['what', 'why', 'fix', 'game', 'interview'] as const).map((f) => (
            <div class="card-field">
              <div class="card-label">{t(`card.${f}`)}</div>
              <p>{t(`card.${c.id}.${f}`)}</p>
            </div>
          ))}
          <div class="card-field">
            <div class="card-label">{t('card.sources')}</div>
            <ul class="card-sources">
              {c.sources.map((s) => (
                <li>
                  <a href={s.url} target="_blank" rel="noopener noreferrer">
                    {s.title}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </details>
      ))}
    </div>
  );
}

function Stat({ label, value, bad }: { label: string; value: string; bad?: boolean }) {
  return (
    <div class="stat">
      <div class="stat-label">{label}</div>
      <div class={`stat-value ${bad ? 'bad' : ''}`}>{value}</div>
    </div>
  );
}

function Modal({ children, wide }: { children: ComponentChildren; wide?: boolean }) {
  return (
    <div class="modal-backdrop">
      <div class={`modal ${wide ? 'wide' : ''}`}>{children}</div>
    </div>
  );
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
