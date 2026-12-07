import { el } from '../../Utils/DOMUtils.js';
import Lifecycle from './Lifecycle.js';

export const PHONE_QUERY = '(max-width: 768px)';
let uid = 0;

/**
 * The standard machine page layout, built inside a host. It opens collapsed and simple: the machine, the operating button
 * ("Start the machine") and the guide. One "Parts & controls" button (or the F key) opens the parts, detail, teardown and layers.
 * On a phone the panels become a bottom sheet and the machine stays visible above it.
 *
 * new MachineShell({ $host, lifecycle?, machine: {name}, start?: {label, activeLabel, onToggle(running)}, onPanels?(open) })
 * Slots (jQuery objects): $stage $toolbar $operate $panels $teardown $dock $guide $status
 * Methods: openPanels() closePanels() togglePanels() isOpen() isPhone() setRunning(bool) setStatus(text) destroy()
 * Attributes for styling: data-panels="open|closed", data-layout="wide|phone", classes machine-shell--open / machine-shell--phone.
 */
export default class MachineShell {
  constructor({ $host, lifecycle, machine, start = null, onPanels = () => {} }) {
    uid += 1;
    this.lifecycle = lifecycle ?? new Lifecycle();
    this.owned = !lifecycle;
    this.$host = $host;
    this.onPanels = onPanels;
    this.start = start;
    this.running = false;
    this.open = false;
    this.phone = false;
    const panelsId = `machine-panels-${uid}`;

    this.$root = el('div', { class: 'machine-shell', 'data-panels': 'closed', 'data-layout': 'wide' });
    const $main = el('div', { class: 'machine-main' });
    this.$stage = el('div', { class: 'machine-stage', role: 'group', 'aria-label': `${machine.name} view` });
    this.$status = el('p', { class: 'machine-status', role: 'status', 'aria-live': 'polite' });
    this.$guide = el('div', { class: 'machine-guide' });
    $main.append(this.$stage, this.$status);

    this.$toolbar = el('div', { class: 'machine-toolbar', role: 'toolbar', 'aria-label': 'Machine controls' });
    this.$operate = el('div', { class: 'machine-operate' });
    this.$startButton = null;
    if (start) {
      this.$startButton = el('button', { type: 'button', class: 'button button-primary machine-start', 'aria-pressed': 'false' }, start.label);
      this.$operate.append(this.$startButton);
    }
    this.$partsButton = el('button', { type: 'button', class: 'button button-ghost machine-parts-button', 'aria-expanded': 'false', 'aria-controls': panelsId, 'aria-keyshortcuts': 'F' }, 'Parts & controls');
    this.$toolbar.append(this.$operate, this.$partsButton);

    this.$sheet = el('aside', { class: 'machine-panels', id: panelsId, 'aria-label': 'Parts and controls', hidden: true });
    const $head = el('div', { class: 'machine-panels-head' });
    $head.append(el('h2', {}, 'Parts & controls'), el('button', { type: 'button', class: 'machine-panels-close', 'aria-label': 'Close parts and controls' }, 'Close'));
    this.$panels = el('div', { class: 'machine-panels-body' });
    this.$teardown = el('div', { class: 'machine-teardown' });
    this.$dock = el('div', { class: 'machine-dock' });
    this.$sheet.append($head, this.$panels, this.$teardown, this.$dock);

    this.$root.append($main, this.$toolbar, this.$guide, this.$sheet);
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
    const query = window.matchMedia(PHONE_QUERY);
    const apply = (matches) => this.setPhone(matches);
    this.lifecycle.listen(query, 'change', (event) => apply(event.matches));
    apply(query.matches);
    this.lifecycle.add(() => this.$root.remove());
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
    this.running = Boolean(running);
    if (this.$startButton) {
      this.$startButton.attr('aria-pressed', String(this.running)).text(this.running ? this.start.activeLabel ?? 'Stop the machine' : this.start.label);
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
