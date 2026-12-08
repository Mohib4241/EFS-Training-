import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';

/**
 * The operating controls that open inside the "Start the machine" tile: the working sequence (enable the virtual battery, run the
 * demonstration), the three separate jobs (solution, brush, suction), where the brush and the squeegee are (down on the floor or
 * lifted), the flow paths, and one sentence that says what the machine is doing. They are folded until the learner opens the tile.
 *
 * new OperatePanel({ $host, lifecycle, isOpen(), setOpen(bool), onConnect(), onRun(), onFunction(key, on), onContact(part, down), onFlow(on) })
 * sync(state, result) paints the state (no callbacks). open(bool) folds or unfolds the tile body through setOpen.
 */
const JOBS = [['solution', 'Solution feed'], ['brush', 'Brush'], ['suction', 'Suction recovery']];
const CONTACTS = [['brush', 'Brush on the floor'], ['squeegee', 'Squeegee on the floor']];

export default class OperatePanel {
  constructor({
    $host, lifecycle, isOpen = () => false, setOpen = () => {}, onConnect = () => {}, onRun = () => {}, onFunction = () => {}, onContact = () => {}, onFlow = () => {},
  }) {
    this.lifecycle = lifecycle;
    this.isOpenNow = isOpen;
    this.setOpenNow = setOpen;
    this.$root = el('div', { class: 'hyper-operate' });
    const $body = el('div', { class: 'hyper-operate-body' });

    const $sequence = el('div', { class: 'hyper-sequence' });
    this.$connect = el('button', { type: 'button', class: 'button button-ghost', 'data-action': 'connect', 'aria-pressed': 'false' }, '1  Enable virtual battery');
    this.$run = el('button', { type: 'button', class: 'button button-ghost', 'data-action': 'run', 'aria-pressed': 'false' }, '2  Run demonstration');
    this.$pill = el('output', { class: 'hyper-pill' }, 'Battery isolated');
    $sequence.append(this.$connect, this.$run, this.$pill);

    const $jobs = el('fieldset', { class: 'hyper-group' });
    $jobs.append(el('legend', {}, 'Three different jobs'));
    JOBS.forEach(([key, label]) => $jobs.append(this.#check({ 'data-function': key }, label)));

    const $floor = el('fieldset', { class: 'hyper-group' });
    $floor.append(el('legend', {}, 'Floor contact'));
    CONTACTS.forEach(([part, label]) => $floor.append(this.#check({ 'data-contact': part }, label)));

    const $show = el('fieldset', { class: 'hyper-group' });
    $show.append(el('legend', {}, 'Show'));
    $show.append(this.#check({ 'data-flow': 'on' }, 'Flow paths (solution and recovery)'));

    this.$explain = el('p', { class: 'hyper-explain', role: 'status' });
    this.$note = el('p', { class: 'hyper-note' }, 'Parked conceptual demonstration. No predicted coverage, water use, runtime or battery percentage.');
    $body.append($sequence, $jobs, $floor, $show, this.$explain, this.$note);
    this.$root.append($body);
    $host.append(this.$root);

    lifecycle.on(this.$connect, 'click', () => onConnect());
    lifecycle.on(this.$run, 'click', () => onRun());
    lifecycle.on(this.$root, 'change', 'input[data-function]', (event) => onFunction($(event.currentTarget).attr('data-function'), event.currentTarget.checked));
    lifecycle.on(this.$root, 'change', 'input[data-contact]', (event) => onContact($(event.currentTarget).attr('data-contact'), event.currentTarget.checked));
    lifecycle.on(this.$root, 'change', 'input[data-flow]', (event) => onFlow(event.currentTarget.checked));
    lifecycle.add(() => this.$root.remove());
  }

  #check(attributes, label) {
    const $label = el('label', { class: 'hyper-check' });
    $label.append(el('input', { type: 'checkbox', ...attributes }), el('span', {}, label));
    return $label;
  }

  open(on = true) {
    this.setOpenNow(Boolean(on));
  }

  isOpen() {
    return Boolean(this.isOpenNow());
  }

  /** Paint the state and what it means. `result` is operatingResult(state). */
  sync(state, result) {
    this.$connect.attr('aria-pressed', String(state.connected)).text(state.connected ? '1  Isolate virtual battery' : '1  Enable virtual battery');
    this.$run.attr('aria-pressed', String(state.running)).text(state.running ? '2  Stop demonstration' : '2  Run demonstration');
    this.$pill.text(result.status).toggleClass('is-running', state.running);
    this.$root.find('input[data-function]').each((_i, node) => {
      node.checked = state.functions[node.getAttribute('data-function')];
    });
    this.$root.find('input[data-contact]').each((_i, node) => {
      node.checked = node.getAttribute('data-contact') === 'brush' ? state.brushDown : state.squeegeeDown;
    });
    this.$root.find('input[data-flow]').each((_i, node) => {
      node.checked = state.flow;
    });
    this.$explain.text(result.explanation);
  }
}
