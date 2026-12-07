import { $ } from '../../Utils/jq.js';
import { el, escapeHtml } from '../../Utils/DOMUtils.js';
import Modal from '../Shared/Modal.js';
import { OPERATOR_CHECKS } from './Junior103Config.js';

/**
 * The reading part of the parts panel: spec table (the data says where each value comes from), sources, the operator checks in
 * order, and a short "About this model" note. DOM only.
 */
export default class Junior103Info {
  constructor({ $host, lifecycle, machine, onCheck = () => {}, onClearChecks = () => {} }) {
    this.lifecycle = lifecycle;
    this.machine = machine;
    this.onCheck = onCheck;
    this.$root = el('div', { class: 'j103-info' });
    this.$root.append(this.specs(), this.checks(), this.about());
    $host.append(this.$root);
    this.lifecycle.on(this.$checks, 'change', 'input[type="checkbox"]', (event) => {
      const $box = $(event.currentTarget);
      onCheck(Number($box.attr('data-index')), $box.prop('checked'));
    });
    this.lifecycle.on(this.$root, 'click', '[data-clear-checks]', () => onClearChecks());
    this.lifecycle.on(this.$root, 'click', '[data-about]', () => {
      Modal.open({ title: 'About this model', body: this.aboutText(), actions: [{ label: 'Close', primary: true }], lifecycle: this.lifecycle });
    });
    this.lifecycle.add(() => this.$root.remove());
  }

  aboutText() {
    const overview = this.machine.parts.find((part) => part.id === 'overview');
    return `${overview?.evidence ?? ''} ${this.machine.scope ?? ''}`.trim();
  }

  specs() {
    const rows = (this.machine.specs ?? []).map(([name, value, source]) => `<tr><th scope="row">${escapeHtml(name)}</th><td>${escapeHtml(value)}</td><td><small>${escapeHtml(source)}</small></td></tr>`).join('');
    const links = (this.machine.sources ?? []).map((item) => `<li><a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.title)}</a></li>`).join('');
    return $(`<section class="j103-specs"><h3>Specifications</h3><table><caption class="j103-sr">${escapeHtml(this.machine.name)} specifications</caption><tbody>${rows}</tbody></table><p class="j103-note">Nameplate and supplier values are separate. Exact fitted parts and usable collection limits are unverified.</p><ul class="j103-sources">${links}</ul></section>`);
  }

  checks() {
    this.$checks = el('ol', { class: 'j103-checks' });
    OPERATOR_CHECKS.forEach((check, index) => {
      this.$checks.append($(`<li><label class="j103-check"><input type="checkbox" data-index="${index}"><span><strong>${escapeHtml(check.name)}</strong><small>${escapeHtml(check.text)}</small></span></label></li>`));
    });
    this.$progress = el('p', { class: 'j103-check-progress', role: 'status' });
    const $section = el('section', { class: 'j103-operator' });
    $section.append(el('h3', {}, 'Operator checks'), this.$checks, this.$progress, el('button', { type: 'button', class: 'button button-ghost', 'data-clear-checks': '' }, 'Clear checks'));
    return $section;
  }

  about() {
    return el('button', { type: 'button', class: 'button button-ghost', 'data-about': '' }, 'About this model');
  }

  /** Tick the first `count` checks. */
  paint(count) {
    this.$checks.find('input').each((index, node) => {
      node.checked = index < count;
    });
    this.$progress.text(`${count} / ${OPERATOR_CHECKS.length} checked`);
  }
}
