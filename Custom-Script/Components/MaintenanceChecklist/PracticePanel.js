import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';
import { TEXT } from './MaintenanceChecklistConfig.js';
import { practiceActions, practiceInstruction, practiceSteps } from './PracticeState.js';
import { actionButton, renderSteps, setFeedback } from './PanelView.js';

/**
 * The practice side of a lesson task (filter wash, bag change, connector): what to do now, the step list, and one button for each
 * action that does the current step, so every pointer action has a keyboard and touch alternative. A wrong action is refused with a
 * reason and changes nothing.
 *
 * new PracticePanel({ $host, plan, lifecycle, controller, onEvent? })   see PracticeController.js for the controller
 * onEvent({ ok, action, state?, reason? }) is called after every action the learner presses.
 */
export default class PracticePanel {
  #$root;
  #plan;
  #controller;
  #onEvent;
  #actions = [];
  #refusal = '';
  #refocus = false;
  #shown = null;

  constructor({ $host, plan, lifecycle, controller, onEvent }) {
    this.#plan = plan;
    this.#controller = controller;
    this.#onEvent = onEvent ?? (() => {});
    this.#$root = el('section', { class: 'mc-practice', 'aria-label': `Practise: ${plan.title}` });
    this.#$root.append(
      el('h3', { class: 'mc-practice-title', 'data-role': 'p-title' }),
      el('p', { class: 'mc-practice-body', 'data-role': 'p-body' }),
      el('p', { class: 'mc-step-count', 'data-role': 'p-count' }),
      el('ol', { class: 'mc-steps', 'data-role': 'p-steps', 'aria-label': 'Steps' }),
      el('div', { class: 'mc-actions', role: 'group', 'aria-label': 'Do this step', 'data-role': 'p-actions' }),
      el('p', { class: 'mc-feedback', role: 'status', 'aria-live': 'polite', 'data-role': 'p-feedback' }),
      el('div', { class: 'mc-done', 'data-role': 'p-done', hidden: true }),
      el('button', { type: 'button', class: 'button button-ghost mc-reset', 'data-role': 'p-reset' }, TEXT.reset),
    );
    $host.empty().append(this.#$root);
    lifecycle.on(this.#$root, 'click', '[data-action-index]', (event) => this.#press(Number($(event.currentTarget).attr('data-action-index'))));
    lifecycle.on(this.#$root, 'click', '[data-role="p-reset"]', () => this.#reset());
    lifecycle.add(controller.subscribe((state) => this.render(state)));
    lifecycle.add(() => this.#$root.remove());
    this.render(controller.getState());
  }

  #role(name) {
    return this.#$root.find(`[data-role="${name}"]`);
  }

  #press(index) {
    const item = this.#actions[index];
    if (!item) {
      return;
    }
    this.#refocus = true;
    this.#refusal = '';
    const result = this.#controller.dispatch(item.action);
    if (!result.ok) {
      this.#refusal = result.reason;
      this.render(this.#controller.getState());
    }
    this.#onEvent({ ok: result.ok, action: item.action, state: this.#controller.getState(), reason: result.reason });
  }

  #reset() {
    this.#refusal = '';
    this.#refocus = true;
    this.#controller.reset();
    this.#onEvent({ ok: true, action: { type: 'reset' }, state: this.#controller.getState() });
  }

  /** Show why an action done elsewhere (on the 3D model) was refused. */
  showRefusal(reason) {
    this.#refusal = reason;
    this.render(this.#controller.getState());
  }

  render(state) {
    if (state !== this.#shown) {
      this.#refusal = '';
      this.#shown = state;
    }
    const plan = this.#plan;
    const instruction = practiceInstruction(plan, state);
    const steps = practiceSteps(plan, state);
    const current = steps.findIndex((step) => step.status === 'current');
    this.#role('p-title').text(instruction.title);
    this.#role('p-body').text(instruction.body);
    this.#role('p-count').text(state.complete ? TEXT.doneTitle : TEXT.stepOf(current + 1, steps.length));
    renderSteps(this.#role('p-steps'), steps);
    this.#actions = practiceActions(plan, state);
    const $actions = this.#role('p-actions').empty();
    this.#actions.forEach((item, index) => $actions.append(actionButton(item, index)));
    setFeedback(this.#role('p-feedback'), this.#refusal || state.note, Boolean(this.#refusal));
    this.#role('p-done').prop('hidden', !state.complete).empty();
    if (state.complete) {
      this.#role('p-done').append(el('strong', {}, instruction.title), el('span', {}, ` ${TEXT.doneBody}`));
    }
    this.#$root.attr('data-complete', state.complete ? 'true' : 'false');
    if (this.#refocus) {
      this.#refocus = false;
      const $next = $actions.find('button').first();
      ($next.length > 0 ? $next : this.#role('p-reset')).get(0)?.focus({ preventScroll: true });
    }
  }

  destroy() {
    this.#$root.remove();
  }
}
