import { inRange, isFiniteNumber } from '../../Utils/Validation.js';

/** Input rules shared by the machines that have an experiment panel. */

export const specOf = (machine, key) => machine.inputs.find((input) => input.key === key);

export const defaultsOf = (machine) => Object.fromEntries(machine.inputs.map((input) => [input.key, input.value]));

/** @returns {string|null} why the value is not allowed for this input, or null when it is fine */
export function inputProblem(spec, value) {
  if (!spec) {
    return 'Unknown input';
  }
  if (spec.type === 'select') {
    return spec.options.some(([option]) => option === value) ? null : 'That choice is not offered';
  }
  if (spec.type === 'checkbox') {
    return typeof value === 'boolean' ? null : 'Needs on or off';
  }
  if (!isFiniteNumber(value) || !inRange(value, spec.min, spec.max)) {
    return `Use a value from ${spec.min} to ${spec.max}`;
  }
  const steps = (value - spec.min) / spec.step;
  return Math.abs(steps - Math.round(steps)) > 1e-6 ? `Use steps of ${spec.step}` : null;
}

/** True for a list of distinct layer numbers, each a whole number below `layerCount`. */
export const isLayerList = (list, layerCount) => Array.isArray(list) && list.every((layer) => Number.isInteger(layer) && layer >= 0 && layer < layerCount) && new Set(list).size === list.length;
