import { reject } from '../Shared/Store.js';
import { INSIDE_PARTS, HEAD_OPEN_AT, LAYER_COUNT, MESSAGES, MOTION, OPENING, PART_LAYERS } from './Motor3PhaseConfig.js';

/**
 * Motor3Phase state: the one authoritative state and its pure reducer, plus the machine's own calculation.
 *
 * state = { selected, opening, hiddenLayers, cutaway, labels, fault, guide:{playing,kind}, inputs, connected, running,
 *           inspection:{active,focus,done}, quiz:{attempts,solved}, notice }
 *
 * Actions (anything invalid is rejected and the state stays as it was):
 *   select {id|null}  opening {value 0-100}  layers {hidden:[0-3]}  cutaway {on}  labels {on}  fault {id|null}
 *   input {key,value}  inputs-reset  connect {on}  run {on}  guide {playing,kind}
 *   inspection {active}  inspection-focus {part|null}  inspection-done  quiz {correct}  quiz-reset  reset
 * Interlocks: opening the model isolates the supply and stops the motor; the motor can only connect and start when it is
 * assembled, not being inspected, and (to start) connected with all three phases available.
 */
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const GUIDE_KINDS = ['machine', 'page', 'guide'];

export function createInitialState(machine) {
  return {
    selected: null,
    opening: OPENING.assembled,
    hiddenLayers: [],
    cutaway: false,
    labels: false,
    fault: null,
    guide: { playing: false, kind: null },
    inputs: Object.fromEntries(machine.inputs.map((input) => [input.key, input.value])),
    connected: false,
    running: false,
    runView: null,
    inspection: { active: false, focus: null, done: false },
    quiz: { attempts: 0, solved: false },
    notice: MESSAGES.none,
  };
}

/** The checks one input must pass: range inputs need a finite number inside min and max on the step grid. */
export function validateInput(spec, value) {
  if (!spec) {
    return 'Unknown input.';
  }
  if (spec.type === 'select') {
    return spec.options.some(([allowed]) => allowed === value) ? null : 'That choice is not offered.';
  }
  if (spec.type === 'checkbox') {
    return typeof value === 'boolean' ? null : 'Use on or off.';
  }
  if (!finite(value) || value < spec.min || value > spec.max) {
    return `${spec.label} must be between ${spec.min} and ${spec.max}.`;
  }
  const steps = (value - spec.min) / spec.step;
  return Math.abs(steps - Math.round(steps)) > 1e-6 ? `${spec.label} moves in steps of ${spec.step}.` : null;
}

/**
 * The machine's own calculation (teaching model, balanced sinusoidal steady state).
 * Synchronous speed ns = 120 f / p. Rotor speed nr = ns (1 - s). Slip speed = ns - nr. Rotor current frequency = s f.
 * Rotor copper loss = s Pgap. Converted power = (1 - s) Pgap (before friction and windage). Phase sequence ACB turns it backwards.
 */
export function calculateMotor(inputs) {
  const { frequency, poles, slip, airgap, sequence, supply } = inputs;
  const synchronous = (120 * frequency) / poles;
  const fraction = slip / 100;
  const speed = synchronous * (1 - fraction);
  const canRun = supply === 'healthy';
  const direction = sequence === 'ACB' ? -1 : 1;
  const rate = (rpm) => (rpm / 60) * Math.PI * 2 * MOTION.visualScale * direction;
  const explanation = canRun
    ? `At ${frequency} Hz and ${poles} poles the field turns at ${Math.round(synchronous)} rpm ${direction > 0 ? 'forward' : 'backward (phase sequence ACB)'}. A slip of ${slip}% leaves the rotor ${Math.round(synchronous - speed)} rpm behind the field, and that difference keeps the induction going. Rotor copper loss is ${slip}% of the assumed air-gap power. Converted power is before friction and windage.`
    : MESSAGES.inhibited;
  return {
    canRun,
    direction,
    synchronous,
    speed: canRun ? speed : 0,
    slipSpeed: canRun ? synchronous - speed : null,
    rotorFrequency: fraction * frequency,
    copper: fraction * airgap,
    converted: (1 - fraction) * airgap,
    fieldRate: rate(synchronous),
    rotorRate: canRun ? rate(speed) : 0,
    explanation,
  };
}

/** What the learner sees in words: Stopped, Connected, Running, or Inhibited. */
export function statusOf(state) {
  if (state.inspection.active) {
    return 'Inspecting';
  }
  if (state.running) {
    return 'Running';
  }
  if (!calculateMotor(state.inputs).canRun) {
    return 'Inhibited';
  }
  return state.connected ? 'Connected' : 'Stopped';
}

/** True when a part can be seen right now: its layer is not hidden, and it is not still inside a closed, opaque shell. */
export function isPartVisible(state, id) {
  if (state.hiddenLayers.includes(PART_LAYERS[id])) {
    return false;
  }
  if (!INSIDE_PARTS.includes(id)) {
    return true;
  }
  return state.opening >= HEAD_OPEN_AT || state.cutaway || state.hiddenLayers.includes(0);
}

const changed = (state, changes, notice = MESSAGES.none) => ({ ...state, ...changes, notice });

/** The changes that stop the motor: the learner's own cutaway choice comes back if running had switched it on. */
const stopping = (state) => ({ running: false, runView: null, cutaway: state.runView ? state.runView.cutaway : state.cutaway });

/** The reducer for one machine DTO (it needs the data's input rules, part ids and fault ids). */
export function createReducer(machine) {
  const partIds = new Set(machine.parts.map((part) => part.id));
  const faultIds = new Set(machine.faults.map((fault) => fault.id));
  const specs = new Map(machine.inputs.map((input) => [input.key, input]));
  const initial = () => createInitialState(machine);

  return function reduce(state, action) {
    switch (action?.type) {
      case 'select':
        if (action.id !== null && !partIds.has(action.id)) {
          return reject('Unknown part.');
        }
        return state.selected === action.id ? state : changed(state, { selected: action.id });

      case 'opening': {
        if (!finite(action.value) || action.value < OPENING.min || action.value > OPENING.max) {
          return reject('The opening must be a number from 0 to 100.');
        }
        const isolating = action.value > 0 && (state.connected || state.running);
        if (action.value === state.opening && !isolating) {
          return state;
        }
        return changed(state, { opening: action.value, ...(action.value > 0 ? { connected: false, ...stopping(state) } : {}) }, isolating ? MESSAGES.opened : MESSAGES.none);
      }

      case 'layers': {
        const list = action.hidden;
        if (!Array.isArray(list) || !list.every((layer) => Number.isInteger(layer) && layer >= 0 && layer < LAYER_COUNT)) {
          return reject('Layers are numbered 0 to 3.');
        }
        const hidden = [...new Set(list)].sort((a, b) => a - b);
        return hidden.join() === state.hiddenLayers.join() ? state : changed(state, { hiddenLayers: hidden });
      }

      case 'cutaway':
      case 'labels': {
        if (typeof action.on !== 'boolean') {
          return reject('Use on or off.');
        }
        const key = action.type;
        return state[key] === action.on ? state : changed(state, { [key]: action.on, ...(key === 'cutaway' ? { runView: null } : {}) });
      }

      case 'fault':
        if (action.id !== null && !faultIds.has(action.id)) {
          return reject('Unknown fault.');
        }
        return state.fault === action.id ? state : changed(state, { fault: action.id });

      case 'input': {
        const problem = validateInput(specs.get(action.key), action.value);
        if (problem) {
          return reject(problem);
        }
        const inputs = { ...state.inputs, [action.key]: action.value };
        const trips = state.running && !calculateMotor(inputs).canRun;
        return changed(state, { inputs, ...(trips ? stopping(state) : {}) }, trips ? MESSAGES.tripped : MESSAGES.inputChanged);
      }

      case 'inputs-reset': {
        const inputs = initial().inputs;
        const trips = state.running && !calculateMotor(inputs).canRun;
        return changed(state, { inputs, ...(trips ? stopping(state) : {}) }, MESSAGES.inputsReset);
      }

      case 'connect': {
        if (typeof action.on !== 'boolean') {
          return reject('Use on or off.');
        }
        if (action.on === state.connected) {
          return state;
        }
        if (action.on && state.inspection.active) {
          return reject(MESSAGES.inspecting);
        }
        if (action.on && state.opening > 0) {
          return reject(MESSAGES.assembleFirst);
        }
        return changed(state, { connected: action.on, ...(action.on ? {} : stopping(state)) }, action.on ? MESSAGES.connected : MESSAGES.disconnected);
      }

      case 'run': {
        if (typeof action.on !== 'boolean') {
          return reject('Use on or off.');
        }
        if (action.on === state.running) {
          return state;
        }
        if (action.on) {
          if (state.inspection.active) {
            return reject(MESSAGES.inspecting);
          }
          if (state.opening > 0) {
            return reject(MESSAGES.assembleFirst);
          }
          if (!state.connected) {
            return reject(MESSAGES.connectFirst);
          }
          if (!calculateMotor(state.inputs).canRun) {
            return reject(MESSAGES.inhibited);
          }
        }
        return changed(state, action.on ? { running: true, runView: { cutaway: state.cutaway }, cutaway: true } : stopping(state), action.on ? MESSAGES.started : MESSAGES.stopped);
      }

      case 'guide':
        if (typeof action.playing !== 'boolean' || (action.playing && !GUIDE_KINDS.includes(action.kind))) {
          return reject('Unknown guide.');
        }
        return changed(state, { guide: { playing: action.playing, kind: action.playing ? action.kind : null } });

      case 'inspection': {
        if (typeof action.active !== 'boolean') {
          return reject('Use on or off.');
        }
        const { active } = action;
        if (active === state.inspection.active) {
          return state;
        }
        return active
          ? changed(state, { inspection: { active: true, focus: null, done: false }, connected: false, ...stopping(state) }, MESSAGES.inspectionStarted)
          : changed(state, { inspection: { active: false, focus: null, done: false } });
      }

      case 'inspection-focus':
        if (!state.inspection.active) {
          return reject('Start the inspection first.');
        }
        if (action.part !== null && action.part !== 'overview' && !partIds.has(action.part)) {
          return reject('Unknown part.');
        }
        return changed(state, { inspection: { ...state.inspection, focus: action.part === 'overview' ? null : action.part } });

      case 'inspection-done':
        return state.inspection.active ? changed(state, { inspection: { ...state.inspection, focus: null, done: true } }) : reject('Start the inspection first.');

      case 'quiz':
        if (typeof action.correct !== 'boolean') {
          return reject('A quiz answer is right or wrong.');
        }
        return changed(state, { quiz: { attempts: state.quiz.attempts + 1, solved: state.quiz.solved || action.correct } });

      case 'quiz-reset':
        return changed(state, { quiz: { attempts: 0, solved: false } });

      case 'reset':
        return initial();

      default:
        return reject(`Unknown action "${action?.type}".`);
    }
  };
}
