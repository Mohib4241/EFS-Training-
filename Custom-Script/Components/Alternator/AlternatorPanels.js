import { $ } from '../../Utils/jq.js';
import { el, escapeHtml } from '../../Utils/DOMUtils.js';
import ExperimentPanel from '../Shared/ExperimentPanel.js';
import ExperimentChart from '../Shared/ExperimentChart.js';
import FaultFinder from '../Shared/FaultFinder.js';
import PartPanel from '../Shared/PartPanel.js';
import QuizPanel from '../Shared/QuizPanel.js';
import { faultParts } from './AlternatorState.js';
import { calculate, phaseTraces } from './AlternatorModel.js';
import { TRACE } from './AlternatorConfig.js';

const VIEW_LABELS = Object.freeze([
  ['cutaway', 'Transparent cutaway'],
  ['labels', 'Component labels'],
  ['guides', 'Explode guide lines'],
  ['flow', 'Show internal flow'],
]);

/**
 * The sections inside "Parts & controls": parts, machine view, experiment, fault finder, inspect, quiz and about.
 * Each section is a native <details>, so only the parts list is open at first. The page keeps the state; this class paints it and
 * reports what the learner does through `handlers`.
 *
 * handlers: onSelect(id|null) onHover(id|null) onView(key, boolean) onConnect(boolean) onIsolate() onInput(key, value)
 *           onInputsReset(values) onFault(id|null) onInspect() onQuiz(selectedIndex) onResetAll()
 */
export default class AlternatorPanels {
  constructor({ $host, lifecycle, machine, handlers }) {
    this.machine = machine;
    this.lifecycle = lifecycle;
    this.handlers = handlers;
    this.sections = new Map();

    this.parts = new PartPanel({
      $host: this.#section($host, 'parts', 'Parts', true),
      lifecycle,
      machine,
      onSelect: (id) => handlers.onSelect(id === 'overview' ? null : id),
      onHover: (id) => handlers.onHover(id === 'overview' ? null : id),
    });
    this.#buildView(this.#section($host, 'view', 'Machine view and power'));

    const $experiment = this.#section($host, 'experiment', 'Experiment: speed and flux');
    this.experiment = new ExperimentPanel({
      $host: $experiment,
      lifecycle,
      inputs: machine.inputs,
      equations: machine.equations,
      variables: machine.variables,
      assumptions: machine.assumptions,
      onChange: (key, value) => handlers.onInput(key, value),
      onReset: (values) => handlers.onInputsReset(values),
    }).mount();
    this.chart = new ExperimentChart({ $host: $experiment, lifecycle });

    this.faults = new FaultFinder({
      $host: this.#section($host, 'faults', 'Fault finder'),
      lifecycle,
      faults: machine.faults,
      onChange: (id) => handlers.onFault(id),
    });
    this.$inspect = this.#section($host, 'inspect', 'Inspect');
    this.quiz = new QuizPanel({
      $host: this.#section($host, 'quiz', 'Quiz'),
      lifecycle,
      quiz: machine.quiz,
      onAnswered: ({ selected }) => handlers.onQuiz(selected),
    }).mount();
    this.#buildAbout(this.#section($host, 'about', 'About this machine'));
    this.$resetAll = el('button', { type: 'button', class: 'button button-ghost alt-reset-all' }, 'Reset everything');
    $host.append(this.$resetAll);
    lifecycle.on(this.$resetAll, 'click', () => handlers.onResetAll());
  }

  #section($host, name, title, open = false) {
    const $details = el('details', { class: 'alt-section', 'data-section': name, open });
    const $body = el('div', { class: 'alt-section-body' });
    $details.append(el('summary', {}, title), $body);
    $host.append($details);
    this.sections.set(name, $details);
    return $body;
  }

  /** Open a section (and leave the others as they are). */
  openSection(name) {
    this.sections.get(name)?.prop('open', true);
  }

  #buildView($body) {
    const $group = el('fieldset', { class: 'alt-view' });
    $group.append(el('legend', {}, 'View'));
    VIEW_LABELS.forEach(([key, label]) => {
      const $label = el('label', { class: 'alt-check' });
      $label.append(el('input', { type: 'checkbox', 'data-view': key }), el('span', {}, label));
      $group.append($label);
    });
    this.$connect = el('button', { type: 'button', class: 'button button-ghost alt-connect', 'aria-pressed': 'false' }, 'Connect virtual prime mover');
    this.$isolate = el('button', { type: 'button', class: 'button button-ghost alt-isolate' }, 'Isolate virtual machine');
    const $power = el('div', { class: 'alt-power', role: 'group', 'aria-label': 'Virtual power' });
    $power.append(this.$connect, this.$isolate);
    $body.append($group, $power);
    this.lifecycle.on($group, 'change', 'input[data-view]', (event) => {
      const $input = $(event.currentTarget);
      this.handlers.onView($input.attr('data-view'), $input.prop('checked'));
    });
    this.lifecycle.on(this.$connect, 'click', () => this.handlers.onConnect(this.$connect.attr('aria-pressed') !== 'true'));
    this.lifecycle.on(this.$isolate, 'click', () => this.handlers.onIsolate());
  }

  #buildAbout($body) {
    const { machine } = this;
    $body.append(
      el('p', {}, machine.purpose ?? ''),
      el('p', {}, machine.principle ?? ''),
    );
    const $facts = el('dl', { class: 'alt-facts' });
    (machine.facts ?? []).forEach(([label, value]) => $facts.append(el('dt', {}, label), el('dd', {}, value)));
    const $sources = el('ul', { class: 'alt-sources', 'aria-label': 'Sources' });
    (machine.sources ?? []).forEach((source) => {
      $sources.append($(`<li><a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.title)}</a></li>`));
    });
    $body.append($facts, $sources, el('p', { class: 'alt-limits' }, 'Teaching model. It is not a validated simulation, and it does not show a manufacturer rating.'));
  }

  #results(inputs, state) {
    let result = null;
    try {
      result = calculate(inputs);
    } catch {
      result = null;
    }
    const status = state.running ? 'Running' : state.connected ? 'Connected, off' : 'Off';
    this.experiment.setReadouts([{ label: 'Demonstration', value: status }, ...(result ? result.readouts : [])]);
    return result;
  }

  #trace(inputs) {
    this.chart.update({
      type: 'line',
      title: `Three-phase open-circuit EMF, ${TRACE.windowMs} ms window`,
      series: phaseTraces(inputs),
      xLabel: 'Time (ms)',
      yLabel: 'EMF (pu)',
    });
  }

  /** Paint the state. `prev` is the state before (null on the first paint). */
  sync(state, prev = null) {
    this.parts.setSelected(state.selected);
    this.parts.setHovered(state.hovered);
    this.parts.setRelated(faultParts(this.machine, state));
    this.faults.setFault(state.fault);
    VIEW_LABELS.forEach(([key]) => {
      this.sections.get('view').find(`input[data-view="${key}"]`).prop('checked', Boolean(state[key]));
    });
    this.$connect.attr('aria-pressed', String(state.connected)).text(state.connected ? 'Disconnect virtual prime mover' : 'Connect virtual prime mover');
    if (!prev || prev.inputs !== state.inputs) {
      this.experiment.setValues(state.inputs);
      this.#trace(state.inputs);
    }
    if (!prev || prev.inputs !== state.inputs || prev.running !== state.running || prev.connected !== state.connected) {
      this.#results(state.inputs, state);
    }
  }
}
