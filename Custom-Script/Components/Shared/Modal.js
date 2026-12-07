import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';
import Lifecycle from './Lifecycle.js';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
let uid = 0;

/**
 * An accessible dialog: role="dialog" aria-modal, focus moves in, Tab stays inside, Escape closes, focus returns to where it was.
 * Modal.open({ title, body: string | Element | jQuery, actions?: [{label, primary?, onClick?}], onClose?, lifecycle? }) -> Modal
 * An action button closes the dialog after its onClick. A lifecycle given here closes the dialog when it is destroyed.
 */
export default class Modal {
  static open(options) {
    const modal = new Modal(options);
    modal.open();
    return modal;
  }

  constructor({ title, body = '', actions = [], onClose = () => {}, lifecycle }) {
    this.title = title;
    this.body = body;
    this.actions = actions;
    this.onClose = onClose;
    this.parent = lifecycle ?? null;
    this.lifecycle = new Lifecycle();
    this.isOpen = false;
    this.returnTo = null;
    this.$backdrop = null;
  }

  open() {
    if (this.isOpen) {
      return this;
    }
    uid += 1;
    this.isOpen = true;
    this.returnTo = document.activeElement;
    const titleId = `modal-title-${uid}`;
    this.$backdrop = el('div', { class: 'modal-backdrop' });
    this.$dialog = el('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabindex: '-1' });
    const $body = el('div', { class: 'modal-body' });
    if (typeof this.body === 'string') {
      $body.append(el('p', {}, this.body));
    } else {
      $body.append(this.body);
    }
    const $head = el('div', { class: 'modal-head' });
    $head.append(el('h2', { id: titleId }, this.title), el('button', { type: 'button', class: 'modal-close', 'aria-label': 'Close' }, '×'));
    const $foot = el('div', { class: 'modal-actions' });
    this.actions.forEach((action, index) => {
      $foot.append(el('button', { type: 'button', class: `button ${action.primary ? 'button-primary' : 'button-ghost'}`, 'data-action': index }, action.label));
    });
    this.$dialog.append($head, $body);
    if (this.actions.length > 0) {
      this.$dialog.append($foot);
    }
    this.$backdrop.append(this.$dialog);
    $(document.body).append(this.$backdrop);

    this.lifecycle.on(this.$dialog, 'click', '.modal-close', () => this.close());
    this.lifecycle.on(this.$dialog, 'click', '[data-action]', (event) => {
      this.actions[Number($(event.currentTarget).attr('data-action'))].onClick?.();
      this.close();
    });
    this.lifecycle.on(this.$backdrop, 'mousedown', (event) => {
      if (event.target === this.$backdrop.get(0)) {
        this.close();
      }
    });
    this.lifecycle.listen(document, 'keydown', (event) => this.onKey(event), true);
    this.parent?.add(() => this.close());
    const first = this.$dialog.find(FOCUSABLE).get(1) ?? this.$dialog.find(FOCUSABLE).get(0) ?? this.$dialog.get(0);
    first.focus();
    return this;
  }

  focusables() {
    return this.$dialog.find(FOCUSABLE).toArray();
  }

  onKey(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close();
      return;
    }
    if (event.key !== 'Tab') {
      return;
    }
    const items = this.focusables();
    if (items.length === 0) {
      event.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    const inside = this.$dialog.get(0).contains(active);
    if (event.shiftKey && (active === first || !inside)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !inside)) {
      event.preventDefault();
      first.focus();
    }
  }

  close() {
    if (!this.isOpen) {
      return;
    }
    this.isOpen = false;
    this.lifecycle.destroy();
    this.$backdrop.remove();
    if (this.returnTo?.isConnected) {
      this.returnTo.focus();
    }
    this.onClose();
  }

  destroy() {
    this.close();
  }
}
