import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';
import Lifecycle from './Lifecycle.js';
import { TEXT } from '../MaintenanceChecklist/MaintenanceChecklistConfig.js';
import { buildPlan, createLocalController, practiceActions, practiceInstruction, practiceSteps } from '../MaintenanceChecklist/HardPractice.js';
import { actionButton, renderSteps, setFeedback } from '../MaintenanceChecklist/PanelView.js';

/**
 * Observation and report: the practice for the Hard checklists and the scrubber lesson. The learner isolates the virtual equipment
 * first, records the observations in the order shown, then reports the concern the last one shows. "No concern" is refused.
 * Machine pages embed it beside their own 3D model: call observe(partId) when the learner picks a part on the model, and use
 * onPart(partId) to light the part the learner should look at next.
 *
 *   new InspectionPanel({ $host, task, machineId?, lifecycle?, controller?, onPart?, onEvent? })
 *     task        a task of Data/Maintenance/<machine>.json (kind "inspection"), or a plan built by buildPlan()
 *     lifecycle   the page's Lifecycle (the panel removes itself when it is destroyed); one is created when none is given
 *     controller  see PracticeController.js (the screen passes its own so its state stays the only state); default: a private one
 *     onPart      (partId | null) the part to look at now: 'overview' before isolation, the next part, null when finished
 *     onEvent     ({ type: 'isolate'|'check'|'report'|'reset', ok, action, state, reason? }) after every press
 *   observe(partId) -> { ok, reason? }      isolate()      report(choice)      reset()      getState()      getPlan()      destroy()
 */
export default class InspectionPanel {
  #plan;
  #controller;
  #lifecycle;
  #ownsLifecycle;
  #onPart;
  #onEvent;
  #$root;
  #actions = [];
  #refusal = '';
  #refocus = false;
  #part;
  #shown = null;

  constructor({ $host, task, machineId, lifecycle, controller, onPart, onEvent }) {
    this.#ownsLifecycle = !lifecycle;
    this.#lifecycle = lifecycle ?? new Lifecycle();
    this.#plan = task.ruleId ? task : buildPlan(task, { machineId });
    this.#controller = controller ?? createLocalController(this.#plan, this.#lifecycle);
    this.#onPart = onPart ?? (() => {});
    this.#onEvent = onEvent ?? (() => {});
    this.#$root = el('section', { class: 'mc-practice mc-inspection', 'aria-label': `Observe: ${this.#plan.title}` });
    this.#$root.append(
      el('h3', { class: 'mc-practice-title', 'data-role': 'p-title' }),
      el('p', { class: 'mc-practice-body', 'data-role': 'p-body' }),
      el('p', { class: 'mc-step-count', 'data-role': 'p-count' }),
      el('div', { class: 'mc-actions mc-isolate', role: 'group', 'aria-label': 'Isolate first', 'data-role': 'p-isolate' }),
      el('ol', { class: 'mc-steps mc-observations', 'data-role': 'p-steps', 'aria-label': 'Observations in order' }),
      el('div', { class: 'mc-actions mc-observe', role: 'group', 'aria-label': 'Record an observation', 'data-role': 'p-checks' }),
      el('p', { class: 'mc-finding', 'data-role': 'p-finding' }),
      el('div', { class: 'mc-actions mc-report', role: 'group', 'aria-label': 'Report the concern', 'data-role': 'p-report', hidden: true }),
      el('p', { class: 'mc-feedback', role: 'status', 'aria-live': 'polite', 'data-role': 'p-feedback' }),
      el('div', { class: 'mc-done', 'data-role': 'p-done', hidden: true }),
      el('button', { type: 'button', class: 'button button-ghost mc-reset', 'data-role': 'p-reset' }, TEXT.reset),
    );
    $host.empty().append(this.#$root);
    this.#lifecycle.on(this.#$root, 'click', '[data-action-index]', (event) => this.#press(Number($(event.currentTarget).attr('data-action-index'))));
    this.#lifecycle.on(this.#$root, 'click', '[data-role="p-reset"]', () => this.reset());
    this.#lifecycle.add(this.#controller.subscribe((state) => this.#render(state)));
    this.#lifecycle.add(() => this.#$root.remove());
    this.#render(this.#controller.getState());
  }

  #role(name) {
    return this.#$root.find(`[data-role="${name}"]`);
  }

  #apply(action) {
    this.#refusal = '';
    const result = this.#controller.dispatch(action);
    if (!result.ok) {
      this.#refusal = result.reason;
      this.#render(this.#controller.getState());
    }
    this.#onEvent({ type: action.type, ok: result.ok, action, state: this.#controller.getState(), reason: result.reason });
    return { ok: result.ok, ...(result.ok ? {} : { reason: result.reason }) };
  }

  #press(index) {
    const item = this.#actions[index];
    if (item) {
      this.#refocus = true;
      this.#apply(item.action);
    }
  }

  isolate() {
    return this.#apply({ type: 'isolate' });
  }

  /** The learner picked this part on the model (or pressed its button). */
  observe(partId) {
    return this.#apply({ type: 'check', id: partId });
  }

  report(choice) {
    return this.#apply({ type: 'report', choice });
  }

  reset() {
    this.#refusal = '';
    this.#refocus = true;
    this.#controller.reset();
    this.#onEvent({ type: 'reset', ok: true, action: { type: 'reset' }, state: this.#controller.getState() });
    return { ok: true };
  }

  getState() {
    return this.#controller.getState();
  }

  getPlan() {
    return this.#plan;
  }

  /** Show why an action done elsewhere (on the 3D model) was refused. */
  showRefusal(reason) {
    this.#refusal = reason;
    this.#render(this.#controller.getState());
  }

  #render(state) {
    if (state !== this.#shown) {
      this.#refusal = '';
      this.#shown = state;
    }
    const plan = this.#plan;
    const instruction = practiceInstruction(plan, state);
    const steps = practiceSteps(plan, state);
    this.#actions = practiceActions(plan, state);
    this.#role('p-title').text(instruction.title);
    this.#role('p-body').text(instruction.body);
    this.#role('p-count').text(state.complete ? TEXT.doneTitle : `${state.checked.length} of ${plan.checks.length} observations`);
    renderSteps(this.#role('p-steps'), steps);
    this.#fill('p-isolate', 'isolate');
    this.#fill('p-checks', 'check');
    this.#fill('p-report', 'report');
    this.#role('p-report').prop('hidden', this.#role('p-report').children().length === 0);
    this.#role('p-finding').text(state.checked.length === plan.checks.length && !state.complete ? plan.report.body : '');
    setFeedback(this.#role('p-feedback'), this.#refusal || state.note, Boolean(this.#refusal));
    this.#role('p-done').prop('hidden', !state.complete).empty();
    if (state.complete) {
      this.#role('p-done').append(el('strong', {}, plan.report.doneTitle), el('span', {}, ` ${plan.report.doneBody}`));
    }
    this.#$root.attr('data-complete', state.complete ? 'true' : 'false');
    this.#announcePart(state);
    if (this.#refocus) {
      this.#refocus = false;
      const $target = this.#$root.find('[data-current="true"], .mc-report button, .mc-isolate button:not(.is-done)').first();
      ($target.length > 0 ? $target : this.#role('p-reset')).get(0)?.focus({ preventScroll: true });
    }
  }

  #fill(role, kind) {
    const $group = this.#role(role).empty();
    this.#actions.forEach((item, index) => {
      if (item.kind === kind) {
        $group.append(actionButton(item, index));
      }
    });
  }

  #announcePart(state) {
    const plan = this.#plan;
    const part = state.complete ? null : !state.isolated ? 'overview' : plan.checks[state.checked.length]?.part ?? plan.checks.at(-1).part;
    if (part !== this.#part) {
      this.#part = part;
      this.#onPart(part);
    }
  }

  destroy() {
    this.#$root.remove();
    if (this.#ownsLifecycle) {
      this.#lifecycle.destroy();
    }
  }
}
