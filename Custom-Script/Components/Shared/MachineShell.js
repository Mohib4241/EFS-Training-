import { el } from '../../Utils/DOMUtils.js';
import Lifecycle from './Lifecycle.js';
import GuideTiles from './GuideTiles.js';
import { GUIDE_END_EVENT, GUIDE_FRAME_EVENT } from './Guide.js';

export const PHONE_QUERY = '(max-width: 768px)';
let uid = 0;

/**
 * The standard machine page layout, built inside a host. It opens collapsed and simple: a large rounded stage with the machine, the
 * numbered guide tiles floating over its top-right corner (phone: one small row), and a slim row with "Parts & controls".
 * The tiles ARE the guide: each does what it says (the machine binds the action to the tile's real button), the chosen tile is
 * marked, and a tile with a body (the operating steps) opens in place. One "Parts & controls" button (or the F key) opens the
 * parts, detail, teardown and layers. On a phone the panels become a bottom sheet and the machine stays visible above it.
 *
 * new MachineShell({ $host, lifecycle?, machine: {name},
 *   tiles?: [{ id, title, hint, target?, link?, section?, body?, start? }],   // the guide tiles; the one with start: true is the Start button
 *     link: 'maintenance' makes the tile a link to the maintenance checklist; section: 'experiment' opens that part of Parts & controls
 *   caption?: 'SCHEMATIC MODEL · NOT A SERVICE DRAWING',            // small mono line, bottom-right of the stage
 *   start?: {label, activeLabel, onToggle(running)},                // without tiles it becomes the only tile
 *   onTile?(id), onPanels?(open) })
 * Slots (jQuery objects): $stage $toolbar $operate $panels $teardown $dock $guide $status $startButton $partsButton $sheet $root
 * $guide is the page heading's [data-guide-slot] when the page has one (the Guide toolbar lives there), else a row under the stage.
 * Methods: tile(id) setTile(id) expandTile(id, on) followGuide(frame) openPanels() openSection(name) closePanels() togglePanels()
 * isOpen() isPhone() setRunning(bool) setStatus(text) destroy()
 * Attributes for styling: data-panels="open|closed", data-layout="wide|phone", classes machine-shell--open / machine-shell--phone.
 */
export default class MachineShell {
  constructor({ $host, lifecycle, machine, start = null, tiles = null, caption = '', onTile = () => {}, onPanels = () => {} }) {
    uid += 1;
    this.lifecycle = lifecycle ?? new Lifecycle();
    this.owned = !lifecycle;
    this.$host = $host;
    this.onPanels = onPanels;
    this.onTile = onTile;
    this.start = start;
    this.running = false;
    this.open = false;
    this.phone = false;
    const panelsId = `machine-panels-${uid}`;

    this.$root = el('div', { class: 'machine-shell', 'data-panels': 'closed', 'data-layout': 'wide' });
    const $main = el('div', { class: 'machine-main' });
    const $frame = el('div', { class: 'machine-frame' });
    this.$stage = el('div', { class: 'machine-stage', role: 'group', 'aria-label': `${machine.name} view` });
    this.$status = el('p', { class: 'machine-status', role: 'status', 'aria-live': 'polite' });
    $frame.append(this.$stage);

    const defs = this.#tileDefs(tiles, start, machine);
    this.tiles = defs.length > 0 ? new GuideTiles({ $host: $frame, lifecycle: this.lifecycle, tiles: defs, onChoose: (id, item) => this.#chosen(id, item) }) : null;
    this.startId = defs.find((def) => def.start)?.id ?? null;
    this.$startButton = null;
    if (this.startId) {
      this.$startButton = this.tiles.tile(this.startId).$button.addClass('machine-start').attr('aria-pressed', 'false');
    }
    if (caption) {
      $frame.append(el('p', { class: 'machine-caption' }, caption));
    }
    $main.append($frame, this.$status);

    this.$toolbar = el('div', { class: 'machine-toolbar', role: 'toolbar', 'aria-label': 'Machine controls' });
    this.$operate = el('div', { class: 'machine-operate' });
    this.$partsButton = el('button', { type: 'button', class: 'button button-ghost machine-parts-button', 'aria-expanded': 'false', 'aria-controls': panelsId, 'aria-keyshortcuts': 'F' }, 'Parts & controls');
    this.$toolbar.append(this.$operate, this.$partsButton);

    // The Guide toolbar lives in the page heading when there is one; elsewhere it sits under the stage.
    const $slot = $host.closest('.equipment').find('[data-guide-slot]').first();
    this.$guide = $slot.length > 0 ? $slot : el('div', { class: 'machine-guide' });

    this.$sheet = el('aside', { class: 'machine-panels', id: panelsId, 'aria-label': 'Parts and controls', hidden: true });
    const $head = el('div', { class: 'machine-panels-head' });
    $head.append(el('h2', {}, 'Parts & controls'), el('button', { type: 'button', class: 'machine-panels-close', 'aria-label': 'Close parts and controls' }, 'Close'));
    this.$panels = el('div', { class: 'machine-panels-body' });
    this.$teardown = el('div', { class: 'machine-teardown' });
    this.$dock = el('div', { class: 'machine-dock' });
    this.$sheet.append($head, this.$panels, this.$teardown, this.$dock);

    this.$root.append($main, this.$toolbar);
    if ($slot.length === 0) {
      this.$root.append(this.$guide);
    }
    this.$root.append(this.$sheet);
    $host.append(this.$root);

    this.lifecycle.on(this.$partsButton, 'click', () => this.togglePanels());
    this.lifecycle.on(this.$sheet, 'click', '.machine-panels-close', () => {
      this.closePanels();
      this.$partsButton.get(0).focus();
    });
    if (this.$startButton) {
      this.lifecycle.on(this.$startButton, 'click', () => {
        this.setRunning(!this.running);
        this.start.onToggle?.(this.running);
      });
    }
    // The tile that belongs to the guide's current step lights up (the machine does not have to wire this).
    this.lifecycle.listen(this.$guide.get(0), GUIDE_FRAME_EVENT, (event) => {
      if (event.detail?.phase === 'start') {
        this.followGuide(event.detail.frame);
      }
    });
    this.lifecycle.listen(this.$guide.get(0), GUIDE_END_EVENT, () => this.resetTiles());
    const query = window.matchMedia(PHONE_QUERY);
    const apply = (matches) => this.setPhone(matches);
    this.lifecycle.listen(query, 'change', (event) => apply(event.matches));
    apply(query.matches);
    this.lifecycle.add(() => {
      this.$root.remove();
      if ($slot.length > 0) {
        $slot.empty();
      }
    });
  }

  /** The tile list: the machine's own, with the Start tile made from `start`; with no list, the Start tile alone. */
  #tileDefs(tiles, start, machine) {
    const defs = (tiles ?? []).map((def) => ({ ...def, href: def.link === 'maintenance' ? machine.maintenanceRoute : def.href }));
    if (start && !defs.some((def) => def.start)) {
      defs.unshift({ id: 'start', title: start.label, hint: '', target: 'startup', start: true });
    }
    return defs;
  }

  /** A tile was chosen: a tile that names a section of "Parts & controls" opens it there; then the page hears about it. */
  #chosen(id, item) {
    if (item.def.section) {
      this.openSection(item.def.section);
    }
    this.onTile(id);
  }

  /** The parts of a guide tile ({ $item, $button, $hint, $body }) or null. */
  tile(id) {
    return this.tiles?.tile(id) ?? null;
  }

  /** Mark one tile as the chosen one. */
  setTile(id) {
    return this.tiles?.setActive(id) ?? false;
  }

  /** Open or close the body of a tile (the Start tile's steps). */
  expandTile(id, on = true) {
    return this.tiles?.expand(id, on) ?? false;
  }

  /** A guide step is about to be said: mark its tile and open the steps when the step is about them. */
  followGuide(frame) {
    const id = this.tiles?.forTarget(frame?.target);
    if (!id) {
      return;
    }
    if (this.tiles.tile(id).$body) {
      this.tiles.expand(id, true);
    } else {
      this.tiles.collapseAll();
      this.tiles.setActive(id);
    }
  }

  /** The guide ended: the first tile is the chosen one again and the steps fold. */
  resetTiles() {
    if (this.tiles) {
      this.tiles.collapseAll();
      this.tiles.setActive(this.tiles.ids()[0]);
    }
  }

  setPhone(on) {
    this.phone = Boolean(on);
    this.$root.attr('data-layout', this.phone ? 'phone' : 'wide').toggleClass('machine-shell--phone', this.phone);
  }

  isPhone() {
    return this.phone;
  }

  isOpen() {
    return this.open;
  }

  openPanels() {
    this.setPanels(true);
  }

  /** Open "Parts & controls" at one named section ([data-section="experiment"]) and bring it into view. Returns false if there is none. */
  openSection(name) {
    this.openPanels();
    const $section = this.$sheet.find(`[data-section="${name}"]`).first();
    const node = $section.get(0);
    if (!node) {
      return false;
    }
    if (node.tagName === 'DETAILS') {
      node.open = true;
    }
    node.scrollIntoView?.({ block: 'nearest' });
    (node.querySelector('summary') ?? node).focus?.({ preventScroll: true });
    return true;
  }

  closePanels() {
    this.setPanels(false);
  }

  togglePanels() {
    this.setPanels(!this.open);
  }

  setPanels(open) {
    if (open === this.open) {
      return;
    }
    this.open = open;
    this.$sheet.prop('hidden', !open);
    this.$root.attr('data-panels', open ? 'open' : 'closed').toggleClass('machine-shell--open', open);
    this.$partsButton.attr('aria-expanded', String(open));
    this.onPanels(open);
  }

  /** Show the operating button as "Start" or "Stop" (the page calls this when the machine state changes). */
  setRunning(running) {
    const was = this.running;
    this.running = Boolean(running);
    if (this.$startButton) {
      this.$startButton.attr('aria-pressed', String(this.running)).text(this.running ? this.start.activeLabel ?? 'Stop the machine' : this.start.label);
      // The steps open when the machine starts and fold when it stops; a step the learner opened by hand is left alone.
      if (was !== this.running && this.tiles.tile(this.startId).$body) {
        this.tiles.expand(this.startId, this.running);
      }
    }
  }

  setStatus(text) {
    this.$status.text(String(text ?? ''));
  }

  destroy() {
    if (this.owned) {
      this.lifecycle.destroy();
    } else {
      this.$root.remove();
    }
  }
}
