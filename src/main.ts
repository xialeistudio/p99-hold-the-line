// Self-hosted OFL fonts, bundled from npm (Fontsource) and served from our own domain.
// Same type system as ddhigh.com: Titillium Web for Latin, system fonts for CJK.
import '@fontsource/titillium-web/latin-300.css';
import '@fontsource/titillium-web/latin-400.css';
import '@fontsource/titillium-web/latin-600.css';
import '@fontsource/titillium-web/latin-700.css';
import './ui/style.css';
import { render, h } from 'preact';
import { Game } from './app/game';
import { installKeys } from './app/keys';
import { detectLocale, onLocaleChange, setLocale } from './i18n';
import { Renderer } from './render/renderer';
import { App } from './ui/App';

async function main(): Promise<void> {
  setLocale(detectLocale());
  const game = new Game();
  const renderer = new Renderer(game.view, {
    onCellClick: (x, y) => game.cellClick(x, y),
    onNodeClick: (id) => game.nodeClick(id),
    onLinkClick: (id) => game.linkClick(id),
    onConnect: (from, to) => game.connect(from, to),
    onMove: (id, x, y) => game.command({ kind: 'move', node: id, x, y }),
    onEmptyClick: () => game.emptyClick(),
  });
  game.renderer = renderer;
  // Dev-only handle for debugging and browser smoke tests.
  if (import.meta.env.DEV) (window as unknown as { __game: Game }).__game = game;
  await renderer.init(document.getElementById('stage')!);
  onLocaleChange(() => renderer.refreshLabels());
  // Pixi rasterizes text into textures, so labels drawn before a web font arrives keep the fallback.
  // Re-create them whenever more font data finishes loading.
  document.fonts.addEventListener('loadingdone', () => renderer.refreshLabels());
  renderer.app.ticker.add((ticker) => {
    const alpha = game.frame(ticker.deltaMS);
    renderer.app.stage.visible = game.sim !== null;
    renderer.render(alpha, ticker.deltaMS / 1000);
  });
  installKeys(game);
  render(h(App, { game }), document.getElementById('ui')!);
}

void main();
