import { el } from '../../Utils/DOMUtils.js';
import Lifecycle from '../Shared/Lifecycle.js';
import InspectionPanel from '../Shared/InspectionPanel.js';

/**
 * The "Inspect" section of the motor page: a short observation exercise built from the machine's own inspection checks
 * (Data/Maintenance/motor-3ph.json). The learner starts it (the motor is isolated), picks the parts on the model or in the
 * list in the order shown, and reports the concern. The checks and their wording belong to the InspectionPanel.
 *
 *   new Motor3PhaseInspect({ $host, tasks, machineId, lifecycle, onToggle(active), onPart(part|null), onEvent(event) })
 *   setActive(bool)  show or remove the panel to match the page state     observe(partId) -> {ok, reason?} | null
 */
export default class Motor3PhaseInspect {
  #panel = null;
  #child = null;
  #active = false;

  constructor({ $host, tasks, machineId, lifecycle, onToggle, onPart, onEvent }) {
    this.tasks = tasks;
    this.machineId = machineId;
    this.onPart = onPart;
    this.onEvent = onEvent;
    if (tasks.length === 0) {
      $host.append(el('p', { class: 'm3p-note' }, 'No inspection is written for this motor yet.'));
      return;
    }
    $host.append(el('p', { class: 'm3p-note' }, 'Practise looking at the motor in a safe order. The motor is isolated first. Nothing here is a real isolation or a maintenance certificate.'));
    this.$select = el('select', { class: 'm3p-select', 'aria-label': 'Choose an inspection' });
    tasks.forEach((task, index) => this.$select.append(el('option', { value: String(index) }, task.title)));
    this.$button = el('button', { type: 'button', class: 'button button-primary m3p-inspect-toggle', 'aria-pressed': 'false' }, 'Start inspection');
    this.$panel = el('div', { class: 'm3p-inspect-panel' });
    const $row = el('div', { class: 'm3p-row' });
    $row.append(this.$select, this.$button);
    $host.append($row, this.$panel);
    lifecycle.on(this.$button, 'click', () => onToggle(!this.#active));
    lifecycle.on(this.$select, 'change', () => {
      if (this.#active) {
        this.#build();
      }
    });
    lifecycle.add(() => this.#remove());
  }

  #remove() {
    this.#child?.destroy();
    this.#child = null;
    this.#panel = null;
  }

  #build() {
    this.#remove();
    this.#child = new Lifecycle();
    this.#panel = new InspectionPanel({
      $host: this.$panel,
      task: this.tasks[Number(this.$select.val())],
      machineId: this.machineId,
      lifecycle: this.#child,
      onPart: (part) => this.onPart(part),
      onEvent: (event) => this.onEvent(event),
    });
  }

  setActive(active) {
    if (!this.$button || active === this.#active) {
      return;
    }
    this.#active = active;
    this.$button.attr('aria-pressed', String(active)).text(active ? 'Stop inspection' : 'Start inspection');
    if (active) {
      this.#build();
    } else {
      this.#remove();
    }
  }

  observe(partId) {
    return this.#panel ? this.#panel.observe(partId) : null;
  }
}
