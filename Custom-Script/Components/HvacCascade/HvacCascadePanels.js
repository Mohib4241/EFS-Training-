import { $ } from '../../Utils/jq.js';
import { el, escapeHtml } from '../../Utils/DOMUtils.js';
import ExperimentPanel from '../Shared/ExperimentPanel.js';
import ExperimentChart from '../Shared/ExperimentChart.js';
import FaultFinder from '../Shared/FaultFinder.js';
import PartPanel from '../Shared/PartPanel.js';
import QuizPanel from '../Shared/QuizPanel.js';
import { faultParts } from './HvacCascadeState.js';
import { calculate, servedCurve } from './HvacCascadeModel.js';

const VIEW_LABELS = Object.freeze([
  ['cutaway', 'Transparent cutaway'],
  ['labels', 'Component labels'],
  ['guides', 'Show request links'],
  ['flow', 'Show water paths'],
]);

/**
 * The sections inside "Parts & controls": parts, plant view, experiment, fault finder, inspect, quiz and about.
 * Each section is a native <details>, so only the parts list is open at first. The page keeps the state; this class paints it and
 * reports what the learner does through `handlers`.
 *
 * handlers: onSelect(id|null) onHover(id|null) onView(key, boolean) onConnect(boolean) onIsolate() onInput(key, value)
 *           onInputsReset(values) onFault(id|null) onQuiz(selectedIndex)
 */
export default class HvacCascadePanels {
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
    this.#buildView(this.#section($host, 'view', 'Plant view and supply'));

    const $experiment = this.#section($host, 'experiment', 'Experiment: staging the units');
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
    this.$explain = el('p', { class: 'cc-explain', role: 'status' });
    $experiment.append(this.$explain);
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
  }

  #section($host, name, title, open = false) {
    const $details = el('details', { class: 'cc-section', 'data-section': name, open });
    const $body = el('div', { class: 'cc-section-body' });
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
    const $group = el('fieldset', { class: 'cc-view' });
    $group.append(el('legend', {}, 'View'));
    VIEW_LABELS.forEach(([key, label]) => {
      const $label = el('label', { class: 'cc-check' });
      $label.append(el('input', { type: 'checkbox', 'data-view': key }), el('span', {}, label));
      $group.append($label);
    });
    this.$connect = el('button', { type: 'button', class: 'button button-ghost cc-connect', 'aria-pressed': 'false' }, 'Connect virtual supply');
    this.$isolate = el('button', { type: 'button', class: 'button button-ghost cc-isolate' }, 'Isolate virtual plant');
    const $power = el('div', { class: 'cc-power', role: 'group', 'aria-label': 'Virtual supply' });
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
    $body.append(el('p', {}, machine.purpose ?? ''), el('p', {}, machine.principle ?? ''));
    const $facts = el('dl', { class: 'cc-facts' });
    (machine.facts ?? []).forEach(([label, value]) => $facts.append(el('dt', {}, label), el('dd', {}, value)));
    const $sources = el('ul', { class: 'cc-sources', 'aria-label': 'Sources' });
    (machine.sources ?? []).forEach((source) => {
      $sources.append($(`<li><a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.title)}</a></li>`));
    });
    $body.append($facts, $sources, el('p', { class: 'cc-limits' }, 'Teaching model. It is not a validated simulation, and it does not show a manufacturer rating or a real controller sequence.'));
  }

  #results(inputs, state) {
    let result = null;
    try {
      result = calculate(inputs);
    } catch {
      result = null;
    }
    const status = state.running ? (state.inputs.flowProved ? 'Running' : 'Inhibited, no flow proof') : state.connected ? 'Connected, off' : 'Off';
    this.experiment.setReadouts([{ label: 'Cascade', value: status }, ...(result ? result.readouts : [])]);
    this.$explain.text(result ? result.explanation : '');
    return result;
  }

  #curve(inputs) {
    let series = [];
    let served = 0;
    try {
      series = servedCurve(inputs);
      served = calculate(inputs).delivered;
    } catch {
      series = [];
    }
    this.chart.update({
      type: 'line',
      title: 'Heat served as demand rises',
      series,
      xLabel: 'Building demand (kW)',
      yLabel: 'Heat (kW)',
      marker: { x: inputs.demand, y: served, label: 'Now' },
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
    this.$connect.attr('aria-pressed', String(state.connected)).text(state.connected ? 'Disconnect virtual supply' : 'Connect virtual supply');
    if (!prev || prev.inputs !== state.inputs) {
      this.experiment.setValues(state.inputs);
      this.#curve(state.inputs);
    }
    if (!prev || prev.inputs !== state.inputs || prev.running !== state.running || prev.connected !== state.connected) {
      this.#results(state.inputs, state);
    }
  }
}
