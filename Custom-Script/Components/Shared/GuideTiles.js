import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';
import Lifecycle from './Lifecycle.js';

let uid = 0;

/**
 * The numbered guide tiles that float over the 3D stage. The tiles ARE the guide: choosing one does what it says (the machine
 * binds the action to the tile's real button, or passes onChoose), the chosen tile is marked, and a tile that has a body
 * (for example the operating steps) opens it in place. There is no dialogue box.
 *
 *   const tiles = new GuideTiles({ $host, lifecycle, tiles: [{ id, title, hint, target?, href?, body? }], onChoose(id) });
 *   tiles.tile('start').$button      // the real <button> (or <a> when href is given) of a tile
 *   tiles.tile('start').$body        // empty container for the steps (only when body: true)
 *   tiles.setActive('inside'); tiles.expand('start'); tiles.setTitle('start', 'Stop the machine'); tiles.forTarget('startup');
 *
 * A tile's `target` is the Guide step target it belongs to, so the tile that matches a guide step lights up while the guide plays.
 * Collapsed first: the first tile is the active one and every body is closed. Only one body is open at a time.
 */
export default class GuideTiles {
  constructor({ $host, lifecycle, tiles, label = 'Machine guide', onChoose = () => {} }) {
    uid += 1;
    this.lifecycle = lifecycle ?? new Lifecycle();
    this.owned = !lifecycle;
    this.onChoose = onChoose;
    this.defs = tiles;
    this.items = new Map();
    this.activeId = tiles[0]?.id ?? null;
    this.expandedId = null;

    this.$root = el('nav', { class: 'guide-tiles', 'aria-label': label });
    this.$list = el('ol', { class: 'guide-tile-list' });
    tiles.forEach((def, index) => this.$list.append(this.#build(def, index)));
    this.$root.append(this.$list);
    $host.append(this.$root);
    this.#paint();

    this.lifecycle.on(this.$list, 'click', '.guide-tile-button', (event) => this.#clicked($(event.currentTarget).closest('.guide-tile').attr('data-tile')));
    this.lifecycle.add(() => this.$root.remove());
  }

  #build(def, index) {
    const base = `guide-tile-${uid}-${def.id}`;
    const attributes = { type: 'button', class: 'guide-tile-button', 'data-tile-button': def.id, 'aria-describedby': `${base}-hint` };
    if (def.href) {
      delete attributes.type;
      attributes.href = def.href;
    }
    if (def.target) {
      attributes['data-guide-target'] = def.target;
    }
    const $button = el(def.href ? 'a' : 'button', attributes, def.title);
    const $hint = el('p', { class: 'guide-tile-hint', id: `${base}-hint` }, def.hint ?? '');
    const $item = el('li', { class: 'guide-tile', 'data-tile': def.id, 'data-num': String(index + 1), 'data-has-body': def.body ? 'true' : null });
    $item.append($button, $hint);
    let $body = null;
    if (def.body) {
      $body = el('div', { class: 'guide-tile-body', id: `${base}-body`, hidden: true });
      $button.attr({ 'aria-expanded': 'false', 'aria-controls': `${base}-body` });
      $item.append($body);
    }
    const item = { def, $item, $button, $hint, $body, expanded: false };
    this.items.set(def.id, item);
    return $item;
  }

  /** The parts of one tile: { def, $item, $button, $hint, $body, expanded } or null. */
  tile(id) {
    return this.items.get(id) ?? null;
  }

  ids() {
    return this.defs.map((def) => def.id);
  }

  /** The id of the tile that belongs to a Guide step target ('inside', 'startup', 'maintenance', ...), or null. */
  forTarget(target) {
    return this.defs.find((def) => def.target === target)?.id ?? null;
  }

  isExpanded(id) {
    return Boolean(this.items.get(id)?.expanded);
  }

  /** Mark one tile as the chosen one. */
  setActive(id) {
    if (!this.items.has(id)) {
      return false;
    }
    this.activeId = id;
    this.#paint();
    return true;
  }

  /** Open (or close) the body of a tile. Opening one closes the others, and the opened tile becomes the active one. */
  expand(id, on = true) {
    const item = this.items.get(id);
    if (!item?.$body) {
      return false;
    }
    this.expandedId = on ? id : this.expandedId === id ? null : this.expandedId;
    if (on) {
      this.activeId = id;
    }
    this.#paint();
    return true;
  }

  collapseAll() {
    this.expandedId = null;
    this.#paint();
  }

  /** Change the words on a tile (the Start tile reads "Stop the machine" while the machine runs). */
  setTitle(id, text) {
    this.items.get(id)?.$button.text(text);
  }

  setHint(id, text) {
    this.items.get(id)?.$hint.text(text);
  }

  /** The learner (or a test) chose a tile: mark it, open or close its body, and tell the machine. */
  choose(id) {
    this.#clicked(id);
  }

  #clicked(id) {
    const item = this.items.get(id);
    if (!item) {
      return;
    }
    if (item.def.start) {
      this.activeId = id;   // the page opens or folds the steps together with the machine (see MachineShell.setRunning)
      this.#paint();
    } else if (item.$body) {
      this.expand(id, this.expandedId !== id);
    } else {
      this.expandedId = null;
      this.activeId = id;
      this.#paint();
    }
    this.onChoose(id, item);
  }

  #paint() {
    this.items.forEach((item, id) => {
      const active = id === this.activeId;
      const open = id === this.expandedId;
      item.expanded = open;
      item.$item.attr('data-active', String(active)).attr('data-expanded', String(open));
      item.$button.attr('aria-current', active ? 'step' : null);
      if (item.$body) {
        item.$body.prop('hidden', !open);
        item.$button.attr('aria-expanded', String(open));
      }
    });
  }

  destroy() {
    if (this.owned) {
      this.lifecycle.destroy();
    } else {
      this.$root.remove();
    }
  }
}
