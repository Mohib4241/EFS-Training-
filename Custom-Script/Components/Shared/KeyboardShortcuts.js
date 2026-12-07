import Lifecycle from './Lifecycle.js';

const TYPING = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';
// After a route change focus rests on the page heading or main; the machine stage is still on screen, so keys count.
const PAGE_FOCUS = 'h1, main';
const normalise = (key) => (key.length === 1 ? key.toLowerCase() : key);

/**
 * Binds a table of keys to actions through a Lifecycle. Typing in a field, or using Ctrl / Cmd / Alt, is ignored.
 * new KeyboardShortcuts({ lifecycle, table: { ArrowUp: fn, r: fn, ... }, target?: document, scope?: Element })
 * An action that returns `false` says "not used", so the key keeps its normal job (for example Escape with nothing to close).
 * `scope` limits the shortcuts to events from inside that element, or from the page body, heading or main (where focus lands after a route change).
 * unbind() removes the listener; the Lifecycle removes it too when it is destroyed.
 */
export default class KeyboardShortcuts {
  constructor({ lifecycle, table = {}, target = document, scope = null }) {
    this.lifecycle = lifecycle ?? new Lifecycle();
    this.owned = !lifecycle;
    this.target = target;
    this.scope = scope;
    this.table = new Map();
    this.release = null;
    this.bind(table);
  }

  /** Add or replace actions, and start listening (once). Keys are `event.key` values; single letters ignore case. */
  bind(table) {
    Object.entries(table).forEach(([key, action]) => {
      if (typeof action !== 'function') {
        throw new TypeError(`Shortcut "${key}" needs a function`);
      }
      this.table.set(normalise(key), action);
    });
    if (!this.release && this.table.size > 0) {
      this.release = this.lifecycle.listen(this.target, 'keydown', (event) => this.onKey(event));
    }
  }

  onKey(event) {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    const node = event.target;
    if (node?.closest?.(TYPING) || node?.closest?.('[role="dialog"]')) {
      return;
    }
    if (this.scope && !this.scope.contains(node) && node !== this.target.body && !node?.matches?.(PAGE_FOCUS)) {
      return;
    }
    const action = this.table.get(normalise(event.key));
    if (action && action(event) !== false) {
      event.preventDefault();
    }
  }

  /** Stop listening. Safe to call twice. */
  unbind() {
    this.release?.();
    this.release = null;
    this.table.clear();
  }

  destroy() {
    this.unbind();
    if (this.owned) {
      this.lifecycle.destroy();
    }
  }
}

/**
 * The standard machine-page keys.
 * ArrowUp / ArrowDown open / close by `step` percent, Home assembles, End explodes, R runs `reset` (machines pass a view-only action: deselect and recentre), F toggles Parts & controls, Escape closes the top thing.
 * @param {{getOpening: () => number, setOpening: (n: number) => void, reset: () => void, toggleParts: () => void, escape: () => boolean|void, step?: number}} actions
 */
export function machineShortcuts({ getOpening, setOpening, reset, toggleParts, escape, step = 5 }) {
  const move = (delta) => () => setOpening(Math.min(100, Math.max(0, getOpening() + delta)));
  return {
    ArrowUp: move(step),
    ArrowDown: move(-step),
    Home: () => setOpening(0),
    End: () => setOpening(100),
    r: () => reset(),
    f: () => toggleParts(),
    Escape: () => escape?.(),
  };
}
