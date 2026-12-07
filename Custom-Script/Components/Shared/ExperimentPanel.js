import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';
import { isFiniteNumber, isNonEmptyString, isPlainObject } from '../../Utils/Validation.js';
import Lifecycle from './Lifecycle.js';

const TYPES = ['range', 'select', 'checkbox'];
const TEACHING_NOTE = 'Teaching model, not a validated simulation. Do not use these numbers for real equipment.';
let panelCounter = 0;

const decimalsOf = (step) => {
  const text = String(step);
  return text.includes('.') ? text.split('.')[1].length : 0;
};

/** Number text for a readout: whole numbers plain, others with at most two decimals. */
export const formatReadout = (value) => {
  if (value === null || value === undefined) {
    return '—';
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return '—';
    }
    return Number.isInteger(value) ? value.toLocaleString('en-GB') : value.toLocaleString('en-GB', { maximumFractionDigits: 2 });
  }
  return String(value);
};

/**
 * Pure check of one requested change against an input definition.
 * @returns {{ok: true, value: number|string|boolean} | {ok: false, reason: string}}
 */
export function validateInput(definition, raw) {
  if (!isPlainObject(definition) || !TYPES.includes(definition.type)) {
    return { ok: false, reason: 'Unknown input.' };
  }
  if (definition.type === 'checkbox') {
    return typeof raw === 'boolean' ? { ok: true, value: raw } : { ok: false, reason: 'Choose on or off.' };
  }
  if (definition.type === 'select') {
    const option = definition.options.find(([optionValue]) => optionValue === raw || String(optionValue) === String(raw));
    return option ? { ok: true, value: option[0] } : { ok: false, reason: 'Choose one of the listed options.' };
  }
  const text = typeof raw === 'string' ? raw.trim() : raw;
  if (text === '' || text === null || typeof text === 'boolean') {
    return { ok: false, reason: 'Enter a number.' };
  }
  const number = Number(text);
  if (!isFiniteNumber(number)) {
    return { ok: false, reason: 'Enter a number.' };
  }
  const { min, max, step } = definition;
  if (number < min || number > max) {
    return { ok: false, reason: `Use a value from ${min} to ${max}.` };
  }
  const steps = (number - min) / step;
  if (Math.abs(steps - Math.round(steps)) > 1e-6) {
    return { ok: false, reason: `Use steps of ${step}.` };
  }
  return { ok: true, value: Number(number.toFixed(decimalsOf(step) + 2)) };
}

const checkDefinition = (definition) => {
  if (!isPlainObject(definition) || !isNonEmptyString(definition.key) || !isNonEmptyString(definition.label) || !TYPES.includes(definition.type)) {
    throw new Error('Each input needs a key, a label and a type of range, select or checkbox.');
  }
  if (definition.type === 'range' && !['min', 'max', 'step', 'value'].every((field) => isFiniteNumber(definition[field]) && (field !== 'step' || definition.step > 0))) {
    throw new Error(`Range input "${definition.key}" needs numeric min, max, step and value.`);
  }
  if (definition.type === 'select' && (!Array.isArray(definition.options) || definition.options.length === 0)) {
    throw new Error(`Select input "${definition.key}" needs options.`);
  }
  if (!validateInput(definition, definition.value).ok) {
    throw new Error(`Input "${definition.key}" has a default that is not allowed.`);
  }
};

/**
 * Experiment controls, results, equations and assumptions for one Hard Services machine. Presentation only: the machine owns the
 * maths and calls setReadouts() with the answer.
 *
 * new ExperimentPanel({ $host, lifecycle?, inputs, equations, variables, assumptions, onChange(key, value), onReset(values) })
 */
export default class ExperimentPanel {
  constructor({ $host, lifecycle = null, inputs, equations = [], variables = '', assumptions = '', onChange = () => {}, onReset = () => {} }) {
    if (!Array.isArray(inputs) || inputs.length === 0) {
      throw new Error('ExperimentPanel needs a list of inputs.');
    }
    inputs.forEach(checkDefinition);
    this.$host = $host;
    this.ownsLifecycle = lifecycle === null;
    this.lifecycle = lifecycle ?? new Lifecycle();
    this.inputs = inputs;
    this.equations = equations;
    this.variables = variables;
    this.assumptions = assumptions;
    this.onChange = onChange;
    this.onReset = onReset;
    this.values = Object.fromEntries(inputs.map((input) => [input.key, input.value]));
    this.id = `ep${++panelCounter}`;
    this.$root = null;
    this.mounted = false;
  }

  mount() {
    if (this.mounted) {
      return this;
    }
    this.mounted = true;
    this.$root = el('section', { class: 'experiment-panel', 'aria-label': 'Experiment' });
    this.$root.append(this.#buildControls(), this.#buildReadouts(), this.#buildLearning());
    this.$host.append(this.$root);
    this.lifecycle.on(this.$root, 'input', 'input[type="range"]', (event) => this.#fromControl($(event.currentTarget)));
    this.lifecycle.on(this.$root, 'change', 'input[type="number"], select, input[type="checkbox"]', (event) => this.#fromControl($(event.currentTarget)));
    this.lifecycle.on(this.$root, 'click', '[data-action="reset"]', () => this.reset());
    this.lifecycle.add(() => this.$root.remove());
    this.#paintControls();
    return this;
  }

  getValues() {
    return { ...this.values };
  }

  /** Ask for a change from code (the controls use the same path). Returns {ok, value?, reason?}. */
  requestChange(key, raw) {
    const definition = this.inputs.find((input) => input.key === key);
    const result = definition ? validateInput(definition, raw) : { ok: false, reason: 'Unknown input.' };
    if (!result.ok) {
      this.#paintControls();
      this.#say(result.reason);
      return result;
    }
    this.#say('');
    if (this.values[key] !== result.value) {
      this.values[key] = result.value;
      this.#paintControls();
      this.onChange(key, result.value);
    } else {
      this.#paintControls();
    }
    return result;
  }

  /** Show values that came from the machine state (for example after a reset elsewhere). Invalid entries are ignored. */
  setValues(values) {
    this.inputs.forEach((definition) => {
      const result = validateInput(definition, values?.[definition.key]);
      if (result.ok) {
        this.values[definition.key] = result.value;
      }
    });
    this.#paintControls();
  }

  /** @param {{label: string, value: number|string|null, unit?: string, note?: string}[]} list */
  setReadouts(list) {
    const $list = this.$root.find('[data-role="readouts"]').empty();
    (Array.isArray(list) ? list : []).forEach((item) => {
      const $row = el('div', { class: 'ep-readout' });
      const $value = el('dd');
      $value.append(el('strong', {}, formatReadout(item.value)));
      if (item.unit && item.value !== null && item.value !== undefined) {
        $value.append(' ', el('small', {}, item.unit));
      }
      if (item.note) {
        $value.append(el('small', { class: 'ep-note' }, item.note));
      }
      $row.append(el('dt', {}, item.label), $value);
      $list.append($row);
    });
    this.$root.find('[data-role="readouts-empty"]').prop('hidden', $list.children().length > 0);
  }

  reset() {
    this.values = Object.fromEntries(this.inputs.map((input) => [input.key, input.value]));
    this.#paintControls();
    this.#say('Back to the starting values.');
    this.onReset(this.getValues());
  }

  destroy() {
    if (this.ownsLifecycle) {
      this.lifecycle.destroy();
    } else {
      this.$root?.remove();
    }
    this.mounted = false;
  }

  #say(text) {
    this.$root.find('[data-role="message"]').text(text);
  }

  #fromControl($control) {
    const key = $control.closest('[data-key]').attr('data-key');
    const type = $control.attr('type');
    this.requestChange(key, type === 'checkbox' ? $control.prop('checked') : $control.val());
  }

  #buildControls() {
    const $form = el('form', { class: 'ep-controls', 'aria-label': 'Change the inputs' });
    $form.on('submit', (event) => event.preventDefault());
    this.inputs.forEach((definition) => $form.append(this.#buildField(definition)));
    const $actions = el('div', { class: 'ep-actions' });
    $actions.append(el('button', { type: 'button', class: 'button button-ghost', 'data-action': 'reset' }, 'Reset to starting values'));
    $actions.append(el('p', { class: 'ep-message', role: 'status', 'data-role': 'message' }));
    return $form.append($actions);
  }

  #buildField(definition) {
    const fieldId = `${this.id}-${definition.key}`;
    const unit = definition.unit ? ` (${definition.unit})` : '';
    const $field = el('div', { class: `ep-field ep-${definition.type}`, 'data-key': definition.key });
    if (definition.type === 'checkbox') {
      const $label = el('label', { for: fieldId, class: 'ep-check' });
      $label.append(el('input', { type: 'checkbox', id: fieldId }), el('span', {}, definition.label));
      return $field.append($label);
    }
    $field.append(el('label', { for: fieldId }, `${definition.label}${unit}`));
    if (definition.type === 'select') {
      const $select = el('select', { id: fieldId });
      definition.options.forEach(([value, text]) => $select.append(el('option', { value: String(value) }, text)));
      return $field.append($select);
    }
    const $row = el('div', { class: 'ep-range-row' });
    $row.append(
      el('input', { type: 'range', id: fieldId, min: definition.min, max: definition.max, step: definition.step }),
      el('input', { type: 'number', class: 'ep-number', min: definition.min, max: definition.max, step: definition.step, inputmode: 'decimal', 'aria-label': `${definition.label}, type a value` }),
    );
    $field.append($row, el('small', { class: 'ep-limits' }, `${definition.min} to ${definition.max}, steps of ${definition.step}`));
    return $field;
  }

  #paintControls() {
    this.inputs.forEach((definition) => {
      const $field = this.$root.find('[data-key]').filter((_index, node) => node.getAttribute('data-key') === definition.key);
      const value = this.values[definition.key];
      if (definition.type === 'checkbox') {
        $field.find('input').prop('checked', value);
      } else if (definition.type === 'select') {
        $field.find('select').val(String(value));
      } else {
        $field.find('input').val(String(value));
      }
    });
  }

  #buildReadouts() {
    const $section = el('section', { class: 'ep-results', 'aria-label': 'Calculated results' });
    $section.append(
      el('h3', {}, 'Calculated results'),
      el('p', { class: 'ep-empty', 'data-role': 'readouts-empty' }, 'Change an input to see the result.'),
      el('dl', { class: 'ep-readouts', 'aria-live': 'polite', 'data-role': 'readouts' }),
    );
    return $section;
  }

  #buildLearning() {
    const $section = el('section', { class: 'ep-learning' });
    $section.append(el('p', { class: 'ep-teaching-note' }, TEACHING_NOTE));
    const $equations = el('details', { class: 'ep-details' });
    $equations.append(el('summary', {}, 'Equations and symbols'));
    const $list = el('ul', { class: 'ep-equations' });
    this.equations.forEach((equation) => $list.append(el('li', {}).append(el('code', {}, equation))));
    $equations.append($list);
    if (this.variables) {
      $equations.append(el('p', { class: 'ep-variables' }, this.variables));
    }
    $section.append($equations);
    if (this.assumptions) {
      const $assumptions = el('details', { class: 'ep-details' });
      $assumptions.append(el('summary', {}, 'What this model assumes'), el('p', { class: 'ep-assumptions' }, this.assumptions));
      $section.append($assumptions);
    }
    return $section;
  }
}
