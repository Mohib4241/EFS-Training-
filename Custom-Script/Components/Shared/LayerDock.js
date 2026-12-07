import { $ } from '../../Utils/jq.js';
import { el, escapeHtml } from '../../Utils/DOMUtils.js';
import { isFiniteNumber } from '../../Utils/Validation.js';
import Lifecycle from './Lifecycle.js';
import { LAYER_LABELS } from './Layers.js';

/**
 * A dock that folds away to one small button. Inside, one toggle per layer shows or hides that layer, and "Show inside" hides the outer shell.
 * new LayerDock({ $host, lifecycle?, layers?: [{layer, label, count?}], hidden?: number[], open?: false, onChange(hiddenLayers: number[]) })
 * onChange gets a sorted list of the layers that are hidden. Folded by default.
 */
export default class LayerDock {
  constructor({ $host, lifecycle, layers, hidden = [], open = false, onChange = () => {} }) {
    this.lifecycle = lifecycle ?? new Lifecycle();
    this.owned = !lifecycle;
    this.layers = layers ?? LAYER_LABELS.map((label, layer) => ({ layer, label }));
    this.onChange = onChange;
    this.hidden = new Set();
    this.expanded = false;
    this.$root = el('div', { class: 'layer-dock' });
    this.$toggle = el('button', { type: 'button', class: 'layer-dock-toggle', 'aria-expanded': 'false' });
    this.$body = el('div', { class: 'layer-dock-body', role: 'group', 'aria-label': 'Layers', hidden: true });
    this.$inside = el('button', { type: 'button', class: 'layer-inside', 'aria-pressed': 'false' });
    this.$body.append(this.$inside);
    this.layers.forEach((item) => {
      const count = isFiniteNumber(item.count) ? ` <small>${item.count}</small>` : '';
      this.$body.append($(`<button type="button" class="layer-toggle" data-layer="${Number(item.layer)}" aria-pressed="true"><i aria-hidden="true"></i><span>${escapeHtml(item.label)}</span>${count}</button>`));
    });
    this.$root.append(this.$toggle, this.$body);
    $host.append(this.$root);
    this.paintHidden(hidden.filter((layer) => this.knows(layer)));
    this.setOpen(open);

    this.lifecycle.on(this.$toggle, 'click', () => this.setOpen(!this.expanded));
    this.lifecycle.on(this.$body, 'click', '.layer-toggle', (event) => this.toggleLayer(Number($(event.currentTarget).attr('data-layer'))));
    this.lifecycle.on(this.$inside, 'click', () => this.toggleLayer(this.shellLayer()));
    this.lifecycle.add(() => this.$root.remove());
  }

  knows(layer) {
    return this.layers.some((item) => item.layer === layer);
  }

  shellLayer() {
    return Math.min(...this.layers.map((item) => item.layer));
  }

  paintHidden(list) {
    this.hidden = new Set(list);
    this.$body.find('.layer-toggle').each((_i, node) => {
      const $node = $(node);
      $node.attr('aria-pressed', String(!this.hidden.has(Number($node.attr('data-layer')))));
    });
    const inside = this.hidden.has(this.shellLayer());
    this.$inside.attr('aria-pressed', String(inside)).text(inside ? 'Hide inside' : 'Show inside');
  }

  /** The learner switched one layer. Returns false for a layer this machine does not have. */
  toggleLayer(layer) {
    if (!isFiniteNumber(layer) || !this.knows(layer)) {
      return false;
    }
    const next = new Set(this.hidden);
    if (next.has(layer)) {
      next.delete(layer);
    } else {
      next.add(layer);
    }
    this.paintHidden([...next]);
    this.onChange(this.getHidden());
    return true;
  }

  /** The page set the hidden layers (for example a reset): shown without calling onChange. Unknown layers make it refuse. */
  setHidden(list) {
    if (!Array.isArray(list) || !list.every((layer) => this.knows(layer))) {
      return false;
    }
    this.paintHidden(list);
    return true;
  }

  getHidden() {
    return [...this.hidden].sort((a, b) => a - b);
  }

  setOpen(open) {
    this.expanded = Boolean(open);
    this.$body.prop('hidden', !this.expanded);
    this.$toggle.attr('aria-expanded', String(this.expanded)).text(this.expanded ? 'Hide layers' : 'Layers');
    this.$root.toggleClass('is-open', this.expanded);
  }

  destroy() {
    if (this.owned) {
      this.lifecycle.destroy();
    } else {
      this.$root.remove();
    }
  }
}
