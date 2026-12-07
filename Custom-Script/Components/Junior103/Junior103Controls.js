import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';
import { DUST } from './Junior103Config.js';
import { collected, isCutaway, powerStatus } from './Junior103State.js';

/**
 * The "Start the machine step by step" panel: plug, power, the see-inside toggle, the floor tool and the airflow switch.
 * It folds away (collapsed first). Buttons only report what the learner pressed (onAction(name)); the page decides what happens,
 * and the state rules say yes or no.
 */
export default class Junior103Controls {
  constructor({ $host, lifecycle, onAction = () => {} }) {
    this.lifecycle = lifecycle;
    this.onAction = onAction;
    this.$root = el('details', { class: 'j103-steps', 'data-guide-target': 'startup' });
    this.$root.append(el('summary', {}, 'Start the machine step by step'));
    const $body = el('div', { class: 'j103-steps-body' });
    this.$badge = el('p', { class: 'j103-badge', role: 'status' });
    $body.append(this.$badge);
    $body.append(this.row('Power', [['connect', '1 · Connect plug'], ['power', '2 · Switch on'], ['shell', 'See inside']]));
    $body.append(this.row('Floor tool', [['stroke', 'Move floor tool'], ['pass', 'One pickup pass'], ['floor-hard', 'Hard floor'], ['floor-soft', 'Soft floor'], ['reset-dust', 'Reset dust'], ['floor-view', 'Floor view']]));
    $body.append(this.row('Air path', [['airflow', 'Show airflow']]));
    $body.append(this.row('Reset', [['reset-all', 'Reset all']]));
    this.$faults = el('div', { class: 'j103-faults' });
    this.$progress = el('p', { class: 'j103-progress', role: 'status' });
    $body.append(this.$faults, this.$progress);
    this.$root.append($body);
    $host.append(this.$root);
    this.lifecycle.on(this.$root, 'click', '[data-action]', (event) => this.onAction($(event.currentTarget).attr('data-action')));
    this.lifecycle.add(() => this.$root.remove());
  }

  row(label, buttons) {
    const $row = el('div', { class: 'j103-row', role: 'group', 'aria-label': label });
    buttons.forEach(([action, text]) => $row.append(el('button', { type: 'button', class: 'button button-ghost', 'data-action': action }, text)));
    return $row;
  }

  button(action) {
    return this.$root.find(`[data-action="${action}"]`);
  }

  open(on = true) {
    this.$root.prop('open', Boolean(on));
  }

  get isOpen() {
    return this.$root.prop('open');
  }

  /** Paint the state: button names, pressed states and the badge. Idempotent. */
  paint(state) {
    this.$badge.text(powerStatus(state)).toggleClass('is-running', state.running).toggleClass('is-connected', state.connected);
    this.button('connect').text(state.connected ? '1 · Disconnect plug' : '1 · Connect plug');
    this.button('power').text(state.running ? '2 · Switch off' : '2 · Switch on').attr('aria-pressed', String(state.running));
    this.button('shell').text(isCutaway(state) ? 'See outside' : 'See inside').attr('aria-pressed', String(isCutaway(state)));
    this.button('stroke').text(state.stroke ? 'Pause floor tool' : 'Move floor tool').attr('aria-pressed', String(state.stroke));
    this.button('floor-hard').attr('aria-pressed', String(state.floor === 'hard'));
    this.button('floor-soft').attr('aria-pressed', String(state.floor === 'soft'));
    this.button('airflow').attr('aria-pressed', String(state.airflow));
    this.$progress.text(`${collected(state)} / ${state.dust.length || DUST.count} markers picked up`);
  }
}
