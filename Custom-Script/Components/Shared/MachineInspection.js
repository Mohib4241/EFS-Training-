import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';
import Lifecycle from './Lifecycle.js';
import InspectionPanel from './InspectionPanel.js';

/**
 * The short "Inspect" mode of a machine page: an isolated observation practice on the machine's own checklists
 * (Data/Maintenance/<machine>.json). The page state says whether inspection is on; this class owns the checklist choice and
 * the InspectionPanel while it is. Each machine gives its CSS prefix and its note.
 *
 *   new MachineInspection({ $host, machine, tasks, lifecycle, classPrefix, note, onPart(partId|null), onEvent(event) })
 *   start()  stop()  observe(partId) -> {ok, reason?}  active  taskId  destroy()
 * `tasks` are the kind "inspection" tasks of the maintenance data. With none, the mode explains that it is not available.
 */
export default class MachineInspection {
  #lifecycle;
  #inner = null;
  #panel = null;
  #taskId;

  constructor({ $host, machine, tasks = [], lifecycle, classPrefix, note = '', onPart = () => {}, onEvent = () => {} }) {
    this.machine = machine;
    this.tasks = tasks.filter((task) => task.kind === 'inspection');
    this.#lifecycle = lifecycle;
    this.onPart = onPart;
    this.onEvent = onEvent;
    this.#taskId = this.tasks[0]?.id ?? null;
    this.$root = el('div', { class: `${classPrefix}-inspection` });
    this.$choice = el('label', { class: `${classPrefix}-inspection-choice`, hidden: true });
    this.$select = el('select', { class: `${classPrefix}-inspection-select`, 'aria-label': 'Checklist' });
    this.tasks.forEach((task) => this.$select.append($('<option></option>').attr('value', task.id).text(task.title)));
    this.$choice.append(el('span', {}, 'Checklist'), this.$select);
    this.$body = el('div', { class: `${classPrefix}-inspection-body` });
    this.$note = el('p', { class: `${classPrefix}-inspection-note` }, this.tasks.length > 0
      ? note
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
