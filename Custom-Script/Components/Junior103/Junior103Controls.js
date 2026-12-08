import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';
import { DUST } from './Junior103Config.js';
import { collected, isCutaway, powerStatus } from './Junior103State.js';

/**
 * The controls that live inside two guide tiles: "Start the machine" (the working steps: plug, power, see inside) and
 * "Settings & facts" (the floor tool, hard or soft floor, the airflow switch, Reset all, the fault choice and the supplier links).
 * Both open in place and are closed first. Buttons only report what the learner pressed (onAction(name)); the page decides what
 * happens, and the state rules say yes or no.
 */
export default class Junior103Controls {
  constructor({ $start, $settings, machine = {}, lifecycle, isOpen = () => false, setOpen = () => {}, onAction = () => {} }) {
    this.lifecycle = lifecycle;
    this.onAction = onAction;
    this.isOpenNow = isOpen;
    this.setOpenNow = setOpen;
    this.$root = el('div', { class: 'j103-steps' });
    this.$badge = el('p', { class: 'j103-badge', role: 'status' });
    this.$root.append(this.$badge, this.row('Power', [['connect', '1 · Connect plug'], ['power', '2 · Switch on'], ['shell', 'See inside']]));
    this.$settings = el('div', { class: 'j103-settings' });
    this.$settings.append(this.row('Floor tool', [['stroke', 'Move floor tool'], ['pass', 'One pickup pass'], ['floor-hard', 'Hard floor'], ['floor-soft', 'Soft floor'], ['reset-dust', 'Reset dust'], ['floor-view', 'Floor view']]));
    this.$settings.append(this.row('Air path', [['airflow', 'Show airflow']]));
    this.$settings.append(this.row('Reset', [['reset-all', 'Reset all']]));
    this.$faults = el('div', { class: 'j103-faults' });
    this.$progress = el('p', { class: 'j103-progress', role: 'status' });
    this.$settings.append(this.$faults, this.$progress, this.links(machine));
    $start.append(this.$root);
    $settings.append(this.$settings);
    this.lifecycle.on($start, 'click', '[data-action]', (event) => this.onAction($(event.currentTarget).attr('data-action')));
    this.lifecycle.on($settings, 'click', '[data-action]', (event) => this.onAction($(event.currentTarget).attr('data-action')));
    this.lifecycle.add(() => {
      this.$root.remove();
      this.$settings.remove();
    });
  }

  /** The supplier's data sheet and product page, when the machine data has them. */
  links(machine) {
    const $list = el('ul', { class: 'j103-supplier', 'aria-label': 'Supplier links' });
    [['sheet', 'Supplier data sheet'], ['product', 'Supplier product page']].forEach(([key, label]) => {
      if (machine[key]) {
        $list.append(el('li').append(el('a', { href: machine[key], target: '_blank', rel: 'noopener noreferrer' }, label)));
      }
    });
    return $list;
  }

  row(label, buttons) {
    const $row = el('div', { class: 'j103-row', role: 'group', 'aria-label': label });
    buttons.forEach(([action, text]) => $row.append(el('button', { type: 'button', class: 'button button-ghost', 'data-action': action }, text)));
    return $row;
  }

  button(action) {
    return this.$root.add(this.$settings).find(`[data-action="${action}"]`);
  }

  /** Open or fold the steps of the Start tile. */
  open(on = true) {
    this.setOpenNow(Boolean(on));
  }

  get isOpen() {
    return this.isOpenNow();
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
