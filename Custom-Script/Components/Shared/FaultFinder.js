import { $ } from '../../Utils/jq.js';
import { el, escapeHtml } from '../../Utils/DOMUtils.js';
import Lifecycle from './Lifecycle.js';

/**
 * A dropdown of the machine's conditions (machine.faults). Choosing one shows its symptom, cause and check, and tells the scene which parts to highlight.
 * new FaultFinder({ $host, lifecycle?, faults: [{id, label, symptom?, parts, cause, check}], onChange(faultId|null, fault|null) })
 * The symptom is `fault.symptom`, or the label when the data has no separate symptom. Escape or "Clear" removes the condition.
 * The checks are for a machine that is switched off and isolated; the wording comes from the data.
 */
export default class FaultFinder {
  constructor({ $host, lifecycle, faults = [], onChange = () => {} }) {
    this.lifecycle = lifecycle ?? new Lifecycle();
    this.owned = !lifecycle;
    this.faults = faults;
    this.onChange = onChange;
    this.current = null;
    this.$root = el('div', { class: 'fault-finder' });
    const $label = el('label', { class: 'fault-label' });
    $label.append(el('span', {}, 'Fault finder'));
    this.$select = el('select', { class: 'fault-select', 'aria-label': 'Fault finder' });
    this.$select.append(el('option', { value: '' }, 'Choose a condition…'));
    faults.forEach((fault) => this.$select.append($('<option></option>').attr('value', fault.id).text(fault.label)));
    $label.append(this.$select);
    this.$card = el('div', { class: 'fault-card', role: 'status', hidden: true });
    this.$root.append($label, this.$card);
    $host.append(this.$root);

    this.lifecycle.on(this.$select, 'change', () => this.choose(String(this.$select.val()) || null));
    this.lifecycle.on(this.$root, 'keydown', (event) => {
      if (event.key === 'Escape' && this.current !== null) {
        event.stopPropagation();
        this.choose(null);
      }
    });
    this.lifecycle.on(this.$card, 'click', '[data-clear]', () => this.choose(null));
    this.lifecycle.add(() => this.$root.remove());
  }

  paint() {
    const fault = this.faults.find((item) => item.id === this.current);
    this.$select.val(this.current ?? '');
    this.$card.prop('hidden', !fault);
    if (!fault) {
      this.$card.empty();
      return;
    }
    this.$card.html(
      `<p class="fault-symptom"><b>Symptom.</b> ${escapeHtml(fault.symptom ?? fault.label)}</p>`
      + `<p><b>Cause.</b> ${escapeHtml(fault.cause)}</p><p><b>Check.</b> ${escapeHtml(fault.check)}</p>`
      + '<button type="button" class="button button-ghost" data-clear>Clear</button>',
    );
  }

  /** The learner chose (or cleared) a condition. Unknown ids are refused and the old choice stays. */
  choose(id) {
    if (id !== null && !this.faults.some((fault) => fault.id === id)) {
      this.paint();
      return false;
    }
    if (id === this.current) {
      return true;
    }
    this.current = id;
    this.paint();
    this.onChange(id, this.faults.find((fault) => fault.id === id) ?? null);
    return true;
  }

  /** The page set the condition: shown without calling onChange. */
  setFault(id) {
    if (id !== null && !this.faults.some((fault) => fault.id === id)) {
      return false;
    }
    this.current = id;
    this.paint();
    return true;
  }

  getFault() {
    return this.current;
  }

  destroy() {
    if (this.owned) {
      this.lifecycle.destroy();
    } else {
      this.$root.remove();
    }
  }
}
