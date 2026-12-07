import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';
import { inRange, isFiniteNumber } from '../../Utils/Validation.js';
import Lifecycle from './Lifecycle.js';

/** The four named stops of the staged teardown. */
export const TEARDOWN_STOPS = Object.freeze([
  { value: 0, label: 'Assembled' },
  { value: 35, label: 'Head open' },
  { value: 70, label: 'Inside' },
  { value: 100, label: 'Exploded' },
]);
const SNAP = 1.5;   // a slider value this close to a stop sits on the stop

/** Name of the last stage reached at this opening. */
export function stageName(opening, stops = TEARDOWN_STOPS) {
  const reached = stops.filter((stop) => opening >= stop.value - 0.5);
  return (reached.length > 0 ? reached[reached.length - 1] : stops[0]).label;
}

/** A finite opening between 0 and 100 snaps onto a stop when it is close; anything else gives null. */
export function snapOpening(value, stops = TEARDOWN_STOPS) {
  if (!isFiniteNumber(value) || !inRange(value, 0, 100)) {
    return null;
  }
  const near = stops.find((stop) => Math.abs(stop.value - value) <= SNAP);
  return near ? near.value : value;
}

/**
 * Opening slider 0-100 with the named stops. DOM only.
 * new TeardownControls({ $host, lifecycle?, onChange(opening), value?, stops? })
 * Arrow keys move the slider, PageUp / PageDown jump to the next / previous stop, the stop buttons jump straight to a stop.
 */
export default class TeardownControls {
  constructor({ $host, lifecycle, onChange = () => {}, value = 0, stops = TEARDOWN_STOPS }) {
    this.lifecycle = lifecycle ?? new Lifecycle();
    this.owned = !lifecycle;
    this.stops = stops;
    this.onChange = onChange;
    this.opening = 0;
    this.$root = el('div', { class: 'teardown' });
    const $readout = el('div', { class: 'teardown-readout' });
    this.$percent = el('output', { class: 'teardown-percent', 'aria-hidden': 'true' });
    this.$stage = el('span', { class: 'teardown-stage' });
    $readout.append(this.$percent, this.$stage);
    this.$slider = el('input', { type: 'range', class: 'teardown-slider', min: 0, max: 100, step: 1, value: 0, 'aria-label': 'Opening, from assembled to exploded' });
    this.$stops = el('div', { class: 'teardown-stops', role: 'group', 'aria-label': 'Teardown stops' });
    stops.forEach((stop) => {
      this.$stops.append(el('button', { type: 'button', class: 'teardown-stop', 'data-stop': stop.value }, stop.label));
    });
    this.$root.append($readout, this.$slider, this.$stops);
    $host.append(this.$root);
    this.paint(this.accept(value) ?? 0);

    this.lifecycle.on(this.$slider, 'input', () => this.change(Number(this.$slider.val())));
    this.lifecycle.on(this.$slider, 'keydown', (event) => this.onKey(event));
    this.lifecycle.on(this.$stops, 'click', '[data-stop]', (event) => this.change(Number($(event.currentTarget).attr('data-stop'))));
    this.lifecycle.add(() => this.$root.remove());
  }

  accept(value) {
    return snapOpening(value, this.stops);
  }

  paint(opening) {
    this.opening = opening;
    this.$slider.val(opening);
    this.$slider.attr('aria-valuetext', `${Math.round(opening)} percent, ${stageName(opening, this.stops)}`);
    this.$percent.text(`${Math.round(opening)}%`);
    this.$stage.text(stageName(opening, this.stops));
    const current = stageName(opening, this.stops);
    this.$stops.children().each((_i, node) => {
      const $node = $(node);
      const reached = opening >= Number($node.attr('data-stop')) - 0.5;
      $node.toggleClass('reached', reached);
      $node.attr('aria-pressed', String($node.text() === current));
    });
  }

  onKey(event) {
    if (event.key !== 'PageUp' && event.key !== 'PageDown') {
      return;
    }
    const up = event.key === 'PageUp';
    const target = up ? this.stops.find((stop) => stop.value > this.opening + 0.5) : [...this.stops].reverse().find((stop) => stop.value < this.opening - 0.5);
    event.preventDefault();
    if (target) {
      this.change(target.value);
    }
  }

  /** The learner moved something: validate, show it, tell the page. Returns false (and changes nothing) for a bad value. */
  change(value) {
    const next = this.accept(value);
    if (next === null) {
      this.paint(this.opening);   // put the slider back where it was
      return false;
    }
    const moved = next !== this.opening;
    this.paint(next);
    if (moved) {
      this.onChange(next);
    }
    return true;
  }

  /** The page changed the opening (for example Home or End): show it without calling onChange. Returns false for a bad value. */
  setOpening(value) {
    const next = this.accept(value);
    if (next === null) {
      return false;
    }
    this.paint(next);
    return true;
  }

  getOpening() {
    return this.opening;
  }

  destroy() {
    if (this.owned) {
      this.lifecycle.destroy();
    } else {
      this.$root.remove();
    }
  }
}
