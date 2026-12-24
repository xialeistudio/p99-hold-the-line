import { t } from '../i18n';
import type { Game } from './game';

/**
 * Keyboard shortcuts. A control declares its own keys with `data-key="u"` (space-separated for
 * several); pressing the key clicks it. While a dialog is open only its own controls respond.
 * Everything reachable by key is therefore also visible and clickable, and never out of sync.
 */
export function installKeys(game: Game): void {
  let confirmRemove: { node: string; until: number } | null = null;

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select')) return;
    if (game.finale) {
      e.preventDefault();
      game.skipFinale();
      return;
    }
    if (e.repeat) return;
    const key = keyName(e);
    // A focused button handles Enter by itself.
    if (key === 'enter' && target?.closest('button, a, summary')) return;

    const dialogs = document.querySelectorAll('.modal');
    const scope: ParentNode = dialogs[dialogs.length - 1] ?? document;
    const el = scope.querySelector<HTMLButtonElement>(`[data-key~="${CSS.escape(key)}"]`);
    if (el && !el.disabled) {
      e.preventDefault();
      // Otherwise Space would also press whichever button was clicked last.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      if (key === 'delete' && !removable()) return;
      el.click();
      return;
    }
    if (key === 'escape' && dialogs.length === 0) {
      game.view.placing = null;
      game.emptyClick();
    }
  });

  /** Removing something that is already paid for cannot be undone: ask for a second press. */
  function removable(): boolean {
    const id = game.view.selectedNode;
    const n = id ? game.sim?.node(id) : undefined;
    if (!n || n.prepSpent > 0) return true;
    const now = performance.now();
    if (confirmRemove?.node === n.id && now < confirmRemove.until) {
      confirmRemove = null;
      return true;
    }
    confirmRemove = { node: n.id, until: now + 2200 };
    game.flash(t('ui.confirmRemove'));
    return false;
  }
}

function keyName(e: KeyboardEvent): string {
  if (e.key === ' ') return 'space';
  if (e.key === 'Backspace' || e.key === 'Delete') return 'delete';
  return e.key.toLowerCase();
}
