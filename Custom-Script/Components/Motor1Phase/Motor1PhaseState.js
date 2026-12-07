import { reject } from '../Shared/Store.js';
import { defaultsOf, inputProblem, isLayerList as isLayers, specOf } from '../Shared/ExperimentInput.js';
import { revealOpening } from '../Shared/Springs.js';
import { inRange, isFiniteNumber, isNonEmptyString, isPlainObject } from '../../Utils/Validation.js';
import { GUIDE_KINDS, INSIDE_PARTS, LAYER_COUNT, MODES, PART_LAYERS, TEXT } from './Motor1PhaseConfig.js';

/**
 * The one state of the single-phase motor page, the rules that change it, and the calculation behind the experiment.
 * Everything a learner can change lives here: the chosen part, how far the model is open, hidden layers, the cutaway,
 * the supply and the run state, the fault, the four experiment inputs, the inspection and the quiz.
 * A reducer is pure. A wrong action is refused with reject(reason) and the state stays as it was.
 */

// ---- the calculation (steady forward-field kinematics, ported from the reference) ----

const fmt = (value) => Math.round(value).toLocaleString('en-GB');

/** inputs: { frequency (Hz), poles, slip (%), startCircuit: 'healthy' | 'open' }. Inputs must already be valid. */
export function calculateMotor(inputs) {
  const { frequency, poles, slip, startCircuit } = inputs;
  const synchronous = (120 * frequency) / poles;
  const fraction = slip / 100;
  const steady = synchronous * (1 - fraction);
  const canRun = startCircuit === 'healthy';
  const rotorFrequency = fraction * frequency;
  const explanation = canRun
    ? `At ${frequency} Hz and ${poles} poles the field turns at ${fmt(synchronous)} rpm. The selected ${slip}% slip leaves the rotor ${fmt(synchronous - steady)} rpm behind the field, which keeps the rotor current flowing. The start branch gives a preferred starting direction. This describes the forward field after starting, not the full single-phase torque curve.`
    : TEXT.startBlocked;
  return {
    canRun,
    synchronous,
    speed: canRun ? steady : 0,
    slipSpeed: synchronous - steady,
    rotorFrequency,
    display: canRun ? `${fmt(steady)} rpm` : 'Cannot start',
    explanation,
    readouts: [
      { label: 'Synchronous field', value: synchronous, unit: 'rpm' },
      { label: 'Selected steady rotor', value: canRun ? steady : null, unit: 'rpm' },
      { label: 'Forward rotor frequency', value: canRun ? rotorFrequency : null, unit: 'Hz' },
    ],
  };
}

/** The bar chart for ExperimentChart: field speed against the selected steady rotor speed. */
export function chartFor(model) {
  const points = [{ x: 'Synchronous field', y: model.synchronous }, { x: 'Selected rotor', y: model.speed }];
  return {
    type: 'bar',
    title: model.canRun ? 'Field speed and selected rotor speed' : 'No steady rotor speed: the start branch is open',
    xLabel: 'Speed',
    yLabel: 'rpm',
    points,
    ...(model.canRun ? { marker: { x: 'Selected rotor', y: model.speed, label: `${fmt(model.speed)} rpm` } } : {}),
  };
}

// ---- input rules ----

export { inputProblem };

// ---- state ----

export function createInitialMotor1Phase(machine) {
  if (!machine || !Array.isArray(machine.inputs) || machine.inputs.length === 0) {
    throw new TypeError('The motor needs a machine with experiment inputs');
  }
  return {
    selected: null,
    opening: 0,
    hiddenLayers: [],
    xray: false,
    field: false,
    labels: false,
    autoRotate: false,
    fault: null,
    inputs: defaultsOf(machine),
    connected: false,
    running: false,
    runView: null,
    mode: 'explore',
    inspection: { part: null, concern: null },
    quiz: { attempts: 0, answered: false, correct: null, selected: null },
    guide: null,
    note: TEXT.idle,
  };
}

/** The part on the model that a layer holds. */
export const layerOfPart = (id) => PART_LAYERS[id] ?? 0;
export const isInside = (id) => INSIDE_PARTS.includes(id);

/** Why the supply cannot be connected or the motor started now, or null. */
export function powerBlock(state, { run = false } = {}) {
  if (state.mode === 'inspect') {
    return TEXT.inspectOnly;
  }
  if (state.opening > 0) {
    return TEXT.needAssembly;
  }
  if (run && !state.connected) {
    return TEXT.needSupply;
  }
  if (run && !calculateMotor(state.inputs).canRun) {
    return TEXT.startBlocked;
  }
  return null;
}

/** Stop the motor (and optionally drop the supply). The view the learner had before the run comes back. */
function powerDown(state, { disconnect = false } = {}) {
  if (!state.running && !(disconnect && state.connected)) {
    return state;
  }
  return {
    ...state,
    running: false,
    connected: disconnect ? false : state.connected,
    xray: state.runView ? state.runView.xray : state.xray,
    runView: null,
  };
}

/** Open or close the model. Opening a powered model isolates it first. */
function withOpening(state, value, note) {
  if (value === state.opening) {
    return state;
  }
  const powered = value > 0 && (state.running || state.connected);
  const base = powered ? powerDown(state, { disconnect: true }) : state;
  const next = { ...base, opening: value };
  if (powered) {
    return { ...next, note: TEXT.opened };
  }
  if (note) {
    return { ...next, note };
  }
  if (value === 0 && state.opening > 0) {
    return { ...next, note: TEXT.assembled };
  }
  return state.opening === 0 ? { ...next, note: TEXT.revealed } : next;
}

const isLayerList = (list) => isLayers(list, LAYER_COUNT);
const isBool = (value) => typeof value === 'boolean';

/** The reducer for one machine DTO (its parts, faults, inputs and quiz decide what is allowed). */
export function createMotor1PhaseReducer(machine) {
  const partIds = new Set(machine.parts.map((part) => part.id));
  const faults = new Map((machine.faults ?? []).map((fault) => [fault.id, fault]));
  const knownPart = (id) => id === null || id === 'overview' || partIds.has(id);
  const reveal = (state, ids) => {
    if (state.running) {
      return state;
    }
    const wanted = Math.max(0, ...ids.filter(isInside).map((id) => revealOpening(layerOfPart(id))));
    return wanted > state.opening ? withOpening(state, wanted) : state;
  };

  const handlers = {
    reset: () => ({ ...createInitialMotor1Phase(machine), note: TEXT.reset }),

    'part/select': (state, { id }) => {
      if (id !== null && !isNonEmptyString(id)) {
        return reject('Choose a part or none');
      }
      if (!knownPart(id)) {
        return reject(`Unknown part "${id}"`);
      }
      const selected = id === 'overview' ? null : id;
      const next = selected === state.selected ? state : { ...state, selected };
      return selected ? reveal(next, [selected]) : next;
    },

    'opening/set': (state, { value }) => (isFiniteNumber(value) && inRange(value, 0, 100) ? withOpening(state, value) : reject('Opening must be a number from 0 to 100')),

    'layers/set': (state, { hidden }) => {
      if (!isLayerList(hidden)) {
        return reject('Hidden layers must be a list of layer numbers');
      }
      const sorted = [...hidden].sort((a, b) => a - b);
      return sorted.join() === state.hiddenLayers.join() ? state : { ...state, hiddenLayers: sorted };
    },

    'view/set': (state, { key, on }) => {
      if (!['xray', 'field', 'labels', 'autoRotate'].includes(key)) {
        return reject(`Unknown view setting "${key}"`);
      }
      if (!isBool(on)) {
        return reject('Needs on or off');
      }
      return state[key] === on ? state : { ...state, [key]: on };
    },

    'fault/set': (state, { id }) => {
      if (id !== null && !faults.has(id)) {
        return reject(`Unknown fault "${id}"`);
      }
      if (id === state.fault) {
        return state;
      }
      return id === null ? { ...state, fault: null } : reveal({ ...state, fault: id }, faults.get(id).parts);
    },

    'input/set': (state, { key, value }) => {
      const spec = specOf(machine, key);
      const problem = inputProblem(spec, value);
      if (problem) {
        return reject(problem);
      }
      if (state.inputs[key] === value) {
        return state;
      }
      const inputs = { ...state.inputs, [key]: value };
      const stopped = state.running && !calculateMotor(inputs).canRun;
      const next = { ...(stopped ? powerDown(state) : state), inputs };
      return { ...next, note: stopped ? TEXT.startOpened : TEXT.inputChanged };
    },

    'inputs/reset': (state) => {
      const inputs = defaultsOf(machine);
      const stopped = state.running && !calculateMotor(inputs).canRun;
      return { ...(stopped ? powerDown(state) : state), inputs, note: TEXT.inputChanged };
    },

    'power/connect': (state, { on }) => {
      if (!isBool(on)) {
        return reject('Needs on or off');
      }
      if (on === state.connected) {
        return state;
      }
      if (!on) {
        return { ...powerDown(state, { disconnect: true }), connected: false, note: TEXT.disconnected };
      }
      const block = powerBlock(state);
      return block ? reject(block) : { ...state, connected: true, note: TEXT.connected };
    },

    'power/run': (state, { on }) => {
      if (!isBool(on)) {
        return reject('Needs on or off');
      }
      if (on === state.running) {
        return state;
      }
      if (!on) {
        return { ...powerDown(state), note: TEXT.stopped };
      }
      const block = powerBlock(state, { run: true });
      return block ? reject(block) : { ...state, running: true, runView: { xray: state.xray }, xray: true, note: TEXT.running };
    },

    'power/isolate': (state) => (state.running || state.connected ? { ...powerDown(state, { disconnect: true }), connected: false, note: TEXT.isolated } : state),

    'mode/set': (state, { mode }) => {
      if (!MODES.includes(mode)) {
        return reject(`Unknown mode "${mode}"`);
      }
      if (mode === state.mode) {
        return state;
      }
      const clean = { ...state, mode, inspection: { part: null, concern: null } };
      if (mode === 'inspect') {
        const isolated = { ...powerDown(clean, { disconnect: true }), connected: false };
        return { ...withOpening(isolated, 0), selected: null, note: 'Inspecting. The virtual motor is isolated. Isolate first, then look at each part in order.' };
      }
      return { ...clean, note: 'Back to the machine view.' };
    },

    'inspect/progress': (state, { part, concern }) => {
      if (state.mode !== 'inspect') {
        return reject('Start inspecting first');
      }
      if (!knownPart(part ?? null) || !knownPart(concern ?? null)) {
        return reject('Unknown part in the inspection');
      }
      const next = { part: part ?? null, concern: concern ?? null };
      return next.part === state.inspection.part && next.concern === state.inspection.concern ? state : { ...state, inspection: next };
    },

    'quiz/answered': (state, { selected, correct, attempts }) => {
      const quiz = machine.quiz;
      if (!Number.isInteger(selected) || selected < 0 || (quiz && selected >= quiz.answers.length)) {
        return reject('That answer is not in the quiz');
      }
      if (!isBool(correct) || !Number.isInteger(attempts) || attempts < 1) {
        return reject('The quiz result is not valid');
      }
      if (quiz && correct !== (selected === quiz.correct)) {
        return reject('The result does not match the answer');
      }
      return { ...state, quiz: { attempts, answered: true, correct, selected } };
    },

    'guide/start': (state, { kind }) => {
      if (!GUIDE_KINDS.includes(kind)) {
        return reject(`Unknown guide "${kind}"`);
      }
      const before = state.guide?.before ?? { opening: state.opening, selected: state.selected, xray: state.runView ? state.runView.xray : state.xray };
      const stopped = { ...powerDown(state, { disconnect: true }), connected: false, mode: 'explore', inspection: { part: null, concern: null } };
      return { ...stopped, opening: 0, selected: null, xray: false, guide: { kind, before } };
    },

    'guide/end': (state, { restore }) => {
      if (!isBool(restore)) {
        return reject('Needs yes or no');
      }
      if (!state.guide) {
        return state;
      }
      const { before } = state.guide;
      return restore ? { ...state, guide: null, opening: before.opening, selected: before.selected, xray: before.xray } : { ...state, guide: null };
    },
  };

  return (state, action) => {
    if (!isPlainObject(action)) {
      return reject('Action needs a type');
    }
    const handler = Object.hasOwn(handlers, action.type) ? handlers[action.type] : null;
    return handler ? handler(state, action) : reject(`Unknown action "${action.type}"`);
  };
}

// ---- what the page paints from the state ----

export const faultOf = (machine, state) => (state.fault ? (machine.faults ?? []).find((fault) => fault.id === state.fault) ?? null : null);

/** Part ids by highlight kind. The scene and the parts list both paint from this. */
export function highlightsFor(machine, state) {
  const fault = faultOf(machine, state);
  const next = state.mode === 'inspect' && state.inspection.part && state.inspection.part !== 'overview' ? [state.inspection.part] : [];
  return { select: state.selected ? [state.selected] : [], fault: fault ? [...fault.parts] : [], next };
}
