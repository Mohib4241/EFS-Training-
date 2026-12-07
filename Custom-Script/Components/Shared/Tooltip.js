import { el } from '../../Utils/DOMUtils.js';
import Lifecycle from './Lifecycle.js';

/** Where to put a tip so it stays inside `bounds`: below the anchor if it fits, otherwise above. All values are plain rectangles. */
export function placeTip(anchor, tip, bounds, gap = 8) {
  const left = Math.min(Math.max(anchor.left + anchor.width / 2 - tip.width / 2, bounds.left), Math.max(bounds.left, bounds.right - tip.width));
  const below = anchor.bottom + gap;
  const fitsBelow = below + tip.height <= bounds.bottom;
  const top = fitsBelow ? below : Math.max(bounds.top, anchor.top - gap - tip.height);
  return { left, top, above: !fitsBelow };
}

let uid = 0;

/**
 * A hover and focus tooltip that stays inside its container. Escape hides it.
 * const tips = new Tooltip({ $container, lifecycle? });  tips.attach($target, 'Text') -> detach()
 */
export default class Tooltip {
  constructor({ $container, lifecycle }) {
    this.lifecycle = lifecycle ?? new Lifecycle();
    this.owned = !lifecycle;
    this.$container = $container;
    uid += 1;
    this.id = `tooltip-${uid}`;
    this.$tip = el('div', { class: 'tooltip', role: 'tooltip', id: this.id, hidden: true });
    $container.append(this.$tip);
    this.texts = new Map();
    this.$current = null;
    this.lifecycle.listen(document, 'keydown', (event) => {
      if (event.key === 'Escape' && this.$current) {
        this.hide();
      }
    });
    this.lifecycle.add(() => this.$tip.remove());
  }

  /** Give an element a tooltip (or change its text). Returns a function that removes it again. */
  attach($target, text) {
    const node = $target.get(0);
    if (this.texts.has(node)) {
      this.texts.set(node, text);
      return () => this.detach($target);
    }
    this.texts.set(node, text);
    this.lifecycle.on($target, 'mouseenter focusin', () => this.show($target));
    this.lifecycle.on($target, 'mouseleave focusout', () => this.hide());
    return () => this.detach($target);
  }

  detach($target) {
    this.texts.delete($target.get(0));
    $target.removeAttr('aria-describedby');
    this.hide();
  }

  show($target) {
    const text = this.texts.get($target.get(0));
    if (!text) {
      return;
    }
    this.$current = $target;
    this.$tip.text(text).prop('hidden', false);
    $target.attr('aria-describedby', this.id);
    this.place();
  }

  place() {
    const box = this.$container.get(0).getBoundingClientRect();
    const anchor = this.$current.get(0).getBoundingClientRect();
    const tip = this.$tip.get(0).getBoundingClientRect();
    const spot = placeTip(anchor, tip, box);
    this.$tip.css({ left: `${spot.left - box.left}px`, top: `${spot.top - box.top}px` }).toggleClass('is-above', spot.above);
  }

  hide() {
    this.$current?.removeAttr('aria-describedby');
    this.$current = null;
    this.$tip.prop('hidden', true);
  }

  isVisible() {
    return !this.$tip.prop('hidden');
  }

  destroy() {
    if (this.owned) {
      this.lifecycle.destroy();
    } else {
      this.$tip.remove();
    }
  }
}
