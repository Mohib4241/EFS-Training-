import { $ } from '../../Utils/jq.js';
import { el, escapeHtml } from '../../Utils/DOMUtils.js';
import ExperimentPanel from '../Shared/ExperimentPanel.js';
import ExperimentChart from '../Shared/ExperimentChart.js';
import FaultFinder from '../Shared/FaultFinder.js';
import PartPanel from '../Shared/PartPanel.js';
import QuizPanel from '../Shared/QuizPanel.js';
import { faultParts } from './MultimeterState.js';
import { calculate, readingCurve } from './MultimeterModel.js';

const VIEW_LABELS = Object.freeze([
  ['cutaway', 'Transparent cutaway'],
  ['labels', 'Component labels'],
  ['guides', 'Explode guide lines'],
  ['flow', 'Show the current path'],
]);

/**
 * The sections inside "Parts & controls": parts, machine view and leads, experiment, fault finder, inspect, quiz and about.
 * Each section is a native <details>, so only the parts list is open at first. The page keeps the state; this class paints it and
 * reports what the learner does through `handlers`.
 *
 * handlers: onSelect(id|null) onHover(id|null) onView(key, boolean) onConnect(boolean) onRun(boolean) onIsolate() onInput(key, value)
 *           onInputsReset(values) onFault(id|null) onQuiz(selectedIndex)
 */
export default class MultimeterPanels {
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
    this.#buildView(this.#section($host, 'view', 'Machine view and leads'));

    const $experiment = this.#section($host, 'experiment', 'Experiment: function, jack and circuit');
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
    this.$explain = el('p', { class: 'mm-explain', 'aria-live': 'polite' });
    this.chart = new ExperimentChart({ $host: $experiment, lifecycle });
    $experiment.append(this.$explain);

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
    const $details = el('details', { class: 'mm-section', 'data-section': name, open });
    const $body = el('div', { class: 'mm-section-body' });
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
    const $group = el('fieldset', { class: 'mm-view' });
    $group.append(el('legend', {}, 'View'));
    VIEW_LABELS.forEach(([key, label]) => {
      const $label = el('label', { class: 'mm-check' });
      $label.append(el('input', { type: 'checkbox', 'data-view': key }), el('span', {}, label));
      $group.append($label);
    });
    this.$connect = el('button', { type: 'button', class: 'button button-ghost mm-connect', 'aria-pressed': 'false' }, 'Connect virtual leads');
    this.$run = el('button', { type: 'button', class: 'button button-ghost mm-run', 'aria-pressed': 'false' }, 'Start measuring');
    this.$isolate = el('button', { type: 'button', class: 'button button-ghost mm-isolate' }, 'Stop and disconnect');
    const $power = el('div', { class: 'mm-power', role: 'group', 'aria-label': 'Virtual leads' });
    $power.append(this.$connect, this.$run, this.$isolate);
    $body.append($group, $power);
    this.lifecycle.on($group, 'change', 'input[data-view]', (event) => {
      const $input = $(event.currentTarget);
      this.handlers.onView($input.attr('data-view'), $input.prop('checked'));
    });
    this.lifecycle.on(this.$connect, 'click', () => this.handlers.onConnect(this.$connect.attr('aria-pressed') !== 'true'));
    this.lifecycle.on(this.$run, 'click', () => this.handlers.onRun(this.$run.attr('aria-pressed') !== 'true'));
    this.lifecycle.on(this.$isolate, 'click', () => this.handlers.onIsolate());
  }

  #buildAbout($body) {
    const { machine } = this;
    $body.append(el('p', {}, machine.purpose ?? ''), el('p', {}, machine.principle ?? ''));
    const $facts = el('dl', { class: 'mm-facts' });
    (machine.facts ?? []).forEach(([label, value]) => $facts.append(el('dt', {}, label), el('dd', {}, value)));
    const $sources = el('ul', { class: 'mm-sources', 'aria-label': 'Sources' });
    (machine.sources ?? []).forEach((source) => {
      $sources.append($(`<li><a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.title)}</a></li>`));
    });
    $body.append($facts, $sources, el('p', { class: 'mm-limits' }, 'Teaching model. It is not a validated simulation, and it does not show a manufacturer rating.'));
  }

  #results(state) {
    const result = calculate(state.inputs);
    const status = state.running ? 'Measuring' : state.connected ? 'Leads connected, off' : 'Leads off';
    this.experiment.setReadouts([{ label: 'Meter', value: status }, ...result.readouts]);
    this.$explain.text(result.explanation);
  }

  #curve(state, inputs) {
    const curve = readingCurve(inputs, this.machine.inputs);
    this.chart.update({
      type: 'line',
      title: `Ideal ${inputs.function} reading`,
      points: curve.points,
      xLabel: curve.xLabel,
      yLabel: curve.yLabel,
      ...(curve.marker ? { marker: curve.marker } : {}),
    });
    return state;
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
    this.$connect.attr('aria-pressed', String(state.connected)).text(state.connected ? 'Disconnect virtual leads' : 'Connect virtual leads');
    this.$run.attr('aria-pressed', String(state.running)).text(state.running ? 'Stop measuring' : 'Start measuring');
    if (!prev || prev.inputs !== state.inputs) {
      this.experiment.setValues(state.inputs);
      this.#curve(state, state.inputs);
    }
    if (!prev || prev.inputs !== state.inputs || prev.running !== state.running || prev.connected !== state.connected) {
      this.#results(state);
    }
  }
}
