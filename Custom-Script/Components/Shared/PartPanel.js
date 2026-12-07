import { $ } from '../../Utils/jq.js';
import { el, escapeHtml } from '../../Utils/DOMUtils.js';
import Lifecycle from './Lifecycle.js';
import { partRows } from './Layers.js';

/**
 * The parts list (grouped under the data's own group names) and the detail sheet of the selected part.
 * new PartPanel({ $host, lifecycle?, machine: {id, name, intro, parts:[{id,name,group,body,why,motion}]}, onSelect(id|null), onHover(id|null)? })
 * Selection is shared with the scene: the scene calls setSelected(id) / setHovered(id); a click on a row calls onSelect(id).
 * "Whole machine" selects null.
 */
export default class PartPanel {
  constructor({ $host, lifecycle, machine, onSelect = () => {}, onHover = () => {} }) {
    this.lifecycle = lifecycle ?? new Lifecycle();
    this.owned = !lifecycle;
    this.machine = machine;
    this.onSelect = onSelect;
    this.onHover = onHover;
    this.selected = null;
    this.hovered = null;
    this.related = new Set();
    this.parts = machine.parts.filter((part) => part.id !== 'overview');
    this.rows = partRows(machine.id, machine.parts).rows;
    this.$root = el('div', { class: 'part-panel' });
    this.$list = el('ul', { class: 'part-list', 'aria-label': 'Parts' });
    this.$detail = el('section', { class: 'part-detail', 'aria-live': 'polite', 'aria-label': 'Part detail' });
    this.$root.append(this.$list, this.$detail);
    $host.append(this.$root);
    this.paintList();
    this.paintDetail();

    this.lifecycle.on(this.$list, 'click', '[data-part]', (event) => this.choose($(event.currentTarget).attr('data-part')));
    this.lifecycle.on(this.$list, 'mouseover focusin', '[data-part]', (event) => this.hover($(event.currentTarget).attr('data-part')));
    this.lifecycle.on(this.$list, 'mouseleave focusout', (event) => {
      if (event.type === 'mouseleave' || !this.$list.get(0).contains(event.relatedTarget)) {
        this.hover(null);
      }
    });
    this.lifecycle.on(this.$detail, 'click', '[data-close]', () => this.choose('overview'));
    this.lifecycle.add(() => this.$root.remove());
  }

  paintList() {
    const $whole = $('<li></li>').append(el('button', { type: 'button', class: 'part-row part-whole', 'data-part': 'overview', 'aria-pressed': 'true' }, 'Whole machine'));
    this.$list.empty().append($whole);
    let group = null;
    this.rows.forEach((row, index) => {
      if (row.group !== group) {
        group = row.group;
        this.$list.append($(`<li class="part-group" role="presentation"><h3>${escapeHtml(group)}</h3></li>`));
      }
      const hint = row.hidden ? ' data-inside="true" title="Inside the shell"' : '';
      const $row = $(`<li><button type="button" class="part-row" data-part="${escapeHtml(row.id)}" aria-pressed="false"${hint}><span class="part-name">${escapeHtml(row.name)}</span><small>${String(index + 1).padStart(2, '0')}</small></button></li>`);
      const $swatch = el('i', { 'aria-hidden': 'true' });
      $swatch.get(0).style.setProperty('background', String(row.color));
      $row.find('button').prepend($swatch);
      this.$list.append($row);
    });
  }

  paintDetail() {
    const part = this.parts.find((item) => item.id === this.selected);
    if (!part) {
      this.$detail.html(`<h3>${escapeHtml(this.machine.name)}</h3><p>${escapeHtml(this.machine.intro ?? '')}</p><p class="part-hint">Pick a part from the list, or point at it on the machine.</p>`);
      return;
    }
    const row = this.rows.find((item) => item.id === part.id);
    const section = (title, text) => (text ? `<h4>${title}</h4><p>${escapeHtml(text)}</p>` : '');
    this.$detail.html(
      `<div class="part-detail-top"><span class="part-eyebrow">${escapeHtml(part.group ?? '')}${row?.hidden ? ' · inside' : ''}</span><button type="button" class="part-close" data-close aria-label="Close the part detail">Close</button></div>`
      + `<h3>${escapeHtml(part.name)}</h3><p>${escapeHtml(part.body ?? '')}</p>${section('Why it matters', part.why)}${section('How it moves', part.motion)}`,
    );
  }

  paintStates() {
    this.$list.find('[data-part]').each((_i, node) => {
      const $node = $(node);
      const id = $node.attr('data-part');
      $node.attr('aria-pressed', String(id === (this.selected ?? 'overview')));
      $node.toggleClass('is-hover', id === this.hovered);
      $node.toggleClass('is-related', this.related.has(id));
    });
  }

  /** A row was chosen by the learner. */
  choose(id) {
    const next = id === 'overview' || !id ? null : id;
    if (next !== null && !this.parts.some((part) => part.id === next)) {
      return false;
    }
    this.setSelected(next);
    this.onSelect(next);
    return true;
  }

  hover(id) {
    const next = this.parts.some((part) => part.id === id) ? id : null;
    if (next === this.hovered) {
      return;
    }
    this.setHovered(next);
    this.onHover(next);
  }

  /** The scene (or a shortcut) selected a part: show it without calling onSelect. Unknown ids are refused. */
  setSelected(id) {
    if (id !== null && !this.parts.some((part) => part.id === id)) {
      return false;
    }
    this.selected = id;
    this.paintDetail();
    this.paintStates();
    return true;
  }

  setHovered(id) {
    this.hovered = id !== null && this.parts.some((part) => part.id === id) ? id : null;
    this.paintStates();
  }

  /** Mark the parts a chosen fault points at. */
  setRelated(ids = []) {
    this.related = new Set(ids);
    this.paintStates();
  }

  getSelected() {
    return this.selected;
  }

  destroy() {
    if (this.owned) {
      this.lifecycle.destroy();
    } else {
      this.$root.remove();
    }
  }
}
