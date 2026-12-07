import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';
import Lifecycle from '../Shared/Lifecycle.js';
import InspectionPanel from '../Shared/InspectionPanel.js';

/**
 * The short "Inspect" mode of the cascade page: an isolated observation practice on the machine's own checklists
 * (Data/Maintenance/cascade.json). The page state says whether inspection is on; this class owns the checklist choice and
 * the InspectionPanel while it is.
 *
 *   new HvacCascadeInspection({ $host, machine, tasks, lifecycle, onPart(partId|null), onEvent(event) })
 *   start()  stop()  observe(partId) -> {ok, reason?}  active  available  taskId  concern  destroy()
 * `tasks` are the kind "inspection" tasks of the maintenance data. With none, the mode explains that it is not available.
 */
export default class HvacCascadeInspection {
  #lifecycle;
  #inner = null;
  #panel = null;
  #taskId;

  constructor({ $host, machine, tasks = [], lifecycle, onPart = () => {}, onEvent = () => {} }) {
    this.machine = machine;
    this.tasks = tasks.filter((task) => task.kind === 'inspection');
    this.#lifecycle = lifecycle;
    this.onPart = onPart;
    this.onEvent = onEvent;
    this.#taskId = this.tasks[0]?.id ?? null;
    this.$root = el('div', { class: 'cc-inspection' });
    this.$choice = el('label', { class: 'cc-inspection-choice', hidden: true });
    this.$select = el('select', { class: 'cc-inspection-select', 'aria-label': 'Checklist' });
    this.tasks.forEach((task) => this.$select.append($('<option></option>').attr('value', task.id).text(task.title)));
    this.$choice.append(el('span', {}, 'Checklist'), this.$select);
    this.$body = el('div', { class: 'cc-inspection-body' });
    this.$note = el('p', { class: 'cc-inspection-note' }, this.tasks.length > 0
      ? 'Inspect: isolate the virtual plant, then find each marked part in order. This is a teaching exercise, not a maintenance certificate.'
      : 'Inspection practice is not available for this machine right now.');
    this.$root.append(this.$note, this.$choice, this.$body);
    $host.append(this.$root);
    this.#lifecycle.on(this.$select, 'change', () => {
      this.#taskId = String(this.$select.val());
      if (this.active) {
        this.#open();
      }
    });
    this.#lifecycle.add(() => this.stop());
    this.#lifecycle.add(() => this.$root.remove());
  }

  get active() {
    return this.#panel !== null;
  }

  get taskId() {
    return this.#taskId;
  }

  /** The part the checklist ends on: where the concern is. Null while no checklist is open. */
  get concern() {
    return this.#panel?.getPlan().checks.at(-1)?.part ?? null;
  }

  get available() {
    return this.tasks.length > 0;
  }

  /** Open the panel for the chosen checklist. Returns false when there is no checklist. */
  start() {
    if (!this.available) {
      return false;
    }
    this.#open();
    return true;
  }

  #open() {
    this.#close();
    const task = this.tasks.find((item) => item.id === this.#taskId) ?? this.tasks[0];
    this.#inner = new Lifecycle();
    this.$choice.prop('hidden', false);
    this.#panel = new InspectionPanel({
      $host: this.$body, task, machineId: this.machine.id, lifecycle: this.#inner, onPart: this.onPart, onEvent: this.onEvent,
    });
  }

  #close() {
    this.#inner?.destroy();
    this.#inner = null;
    this.#panel = null;
    this.$body.empty();
  }

  stop() {
    this.#close();
    this.$choice.prop('hidden', true);
  }

  /** The learner picked this part on the model or in the parts list. */
  observe(partId) {
    return this.#panel ? this.#panel.observe(partId) : { ok: false, reason: 'Start the inspection first.' };
  }

  destroy() {
    this.stop();
  }
}
