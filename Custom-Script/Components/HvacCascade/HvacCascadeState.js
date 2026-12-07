import { reject } from '../Shared/Store.js';
import { inRange, isOneOf, isPlainObject } from '../../Utils/Validation.js';
import { GUIDE_KINDS, LAYER_PARTS, VIEW_OPTIONS } from './HvacCascadeConfig.js';
import { calculate } from './HvacCascadeModel.js';

/**
 * The one authoritative state of the cascade page, and the pure reducer that changes it.
 *
 * State: {
 *   selected, hovered            part id or null
 *   opening                      0 to 100 (assembled to exploded)
 *   hiddenLayers                 sorted layer numbers (0 heat pumps, 1 water-side parts, 2 headers and controller, 3 base and load)
 *   cutaway, labels, guides, flow   view options (booleans); flow shows the water paths
 *   connected, running           the virtual supply and the staging demonstration
 *   inputs: { demand, deltaT, strategy, unavailable, flowProved }   experiment inputs, checked against the machine data
 *   fault                        fault id or null
 *   inspect: { on, target, done }   isolated observation practice; target is a part id, 'overview' or null
 *   quiz: { attempts, selected, correct }
 *   guide: { active, kind, snapshot }
 *   message                      one plain sentence for the status line
 * }
 *
 * Interlocks: the plant runs only when assembled and connected; opening it, choosing a fault or starting an inspection isolates it;
 * while an inspection is on it cannot be connected or run. Without proved flow no stage is ever requested (see the model), and the
 * state says so. Invalid input is rejected and changes nothing.
 */
const READY = 'Assembled. Connect the virtual supply, then start the cascade.';

export const createInitialState = (machine) => ({
  selected: null,
  hovered: null,
  opening: 0,
  hiddenLayers: [],
  cutaway: false,
  labels: true,
  guides: false,
  flow: false,
  connected: false,
  running: false,
  inputs: Object.fromEntries((machine.inputs ?? []).map((input) => [input.key, input.value])),
  fault: null,
  inspect: { on: false, target: null, done: false },
  quiz: { attempts: 0, selected: null, correct: null },
  guide: { active: false, kind: null, snapshot: null },
  message: READY,
});

/** What the teaching controller asks for in this state (see HvacCascadeModel.calculate). */
export const stagingOf = (state) => calculate(state.inputs);

/** Part ids the chosen fault points at ([] when none). */
export function faultParts(machine, state) {
  return machine.faults?.find((fault) => fault.id === state.fault)?.parts ?? [];
}

const ISOLATED = { connected: false, running: false };

/** One input value, checked against its definition in the machine data. Returns { ok, value } or { ok: false, reason }. */
function checkInput(spec, value) {
  const label = spec.label ?? spec.key;
  if (spec.type === 'checkbox') {
    return typeof value === 'boolean' ? { ok: true, value } : { ok: false, reason: `${label} must be on or off` };
  }
  if (spec.type === 'select') {
    return spec.options.some(([allowed]) => Object.is(allowed, value)) ? { ok: true, value } : { ok: false, reason: `${label} must be one of the listed choices` };
  }
  return inRange(value, spec.min, spec.max) ? { ok: true, value } : { ok: false, reason: `${label} must be between ${spec.min} and ${spec.max}` };
}

export function createReducer(machine) {
  const partIds = new Set(machine.parts.map((part) => part.id));
  const faults = new Map((machine.faults ?? []).map((fault) => [fault.id, fault]));
  const inputs = new Map((machine.inputs ?? []).map((input) => [input.key, input]));
  const answers = machine.quiz?.answers?.length ?? 0;
  const initial = () => createInitialState(machine);

  const isKnownPart = (id) => typeof id === 'string' && partIds.has(id);

  const handlers = {
    select(state, { id }) {
      if (id !== null && !isKnownPart(id)) {
        return reject(`Unknown part "${id}"`);
      }
      return id === state.selected ? state : { ...state, selected: id };
    },

    hover(state, { id }) {
      if (id !== null && !isKnownPart(id)) {
        return reject(`Unknown part "${id}"`);
      }
      return id === state.hovered ? state : { ...state, hovered: id };
    },

    opening(state, { value }) {
      if (!inRange(value, 0, 100)) {
        return reject('Opening must be a number from 0 to 100');
      }
      if (value === state.opening) {
        return state;
      }
      if (value > 0 && (state.connected || state.running)) {
        return { ...state, opening: value, ...ISOLATED, message: 'Virtual supply isolated. Exploded views teach the parts; they are not a real strip-down procedure.' };
      }
      return { ...state, opening: value, message: value === 0 ? READY : state.message };
    },

    layers(state, { hidden }) {
      if (!Array.isArray(hidden) || !hidden.every((layer) => Number.isInteger(layer) && layer >= 0 && layer < LAYER_PARTS.length) || new Set(hidden).size !== hidden.length) {
        return reject('Layers must be a list of different layer numbers from 0 to 3');
      }
      const next = [...hidden].sort((a, b) => a - b);
      return next.join() === state.hiddenLayers.join() ? state : { ...state, hiddenLayers: next };
    },

    view(state, { key, value }) {
      if (!isOneOf(key, VIEW_OPTIONS) || typeof value !== 'boolean') {
        return reject('A view option needs a known name and true or false');
      }
      return state[key] === value ? state : { ...state, [key]: value };
    },

    connect(state, { on }) {
      if (typeof on !== 'boolean') {
        return reject('Connect needs true or false');
      }
      if (!on) {
        return state.connected ? { ...state, ...ISOLATED, message: 'Virtual supply disconnected.' } : state;
      }
      if (state.inspect.on) {
        return reject('Inspection keeps the virtual plant isolated. Stop the inspection to run it.');
      }
      if (state.opening > 0) {
        return reject('Assemble the model first, then connect the virtual supply.');
      }
      return state.connected ? state : { ...state, connected: true, message: 'Virtual supply connected. The cascade is still off.' };
    },

    run(state, { on }) {
      if (typeof on !== 'boolean') {
        return reject('Run needs true or false');
      }
      if (!on) {
        return state.running ? { ...state, running: false, message: 'Cascade stopped.' } : state;
      }
      if (state.inspect.on) {
        return reject('Inspection keeps the virtual plant isolated. Stop the inspection to run it.');
      }
      if (state.opening > 0 || !state.connected) {
        return reject('Assemble the model and connect the virtual supply first.');
      }
      if (state.running) {
        return state;
      }
      return {
        ...state,
        running: true,
        message: state.inputs.flowProved
          ? 'Steady staging illustration running. Only requested, available units turn their fans.'
          : 'Flow proof is absent, so no heat source is requested. Switch on "Virtual water flow proved" to see the stages start.',
      };
    },

    isolate(state) {
      return state.connected || state.running ? { ...state, ...ISOLATED, message: 'Virtual supply isolated. Real isolation needs the authorised procedure.' } : state;
    },

    input(state, { key, value }) {
      const spec = inputs.get(key);
      if (!spec) {
        return reject(`Unknown input "${key}"`);
      }
      const checked = checkInput(spec, value);
      if (!checked.ok) {
        return reject(checked.reason);
      }
      if (state.inputs[key] === value) {
        return state;
      }
      let message = '';
      if (key === 'flowProved') {
        message = value
          ? 'Flow proof restored. The controller may request heat sources again.'
          : 'Flow proof lost. The controller inhibits every heat-source request until flow is proved.';
      } else if (key === 'unavailable' && value !== 0) {
        message = `Unit ${value} is unavailable, so the controller skips it.`;
      }
      return { ...state, inputs: { ...state.inputs, [key]: value }, message };
    },

    fault(state, { id }) {
      if (id === null) {
        return state.fault === null ? state : { ...state, fault: null, message: '' };
      }
      if (!faults.has(id)) {
        return reject(`Unknown fault "${id}"`);
      }
      return { ...state, fault: id, ...ISOLATED, message: 'Virtual supply isolated. The marked part is what the check looks at.' };
    },

    'inspect/start'(state) {
      return state.inspect.on
        ? state
        : {
          ...state, opening: 0, selected: null, fault: null, ...ISOLATED, inspect: { on: true, target: 'overview', done: false }, message: 'Inspection on. The virtual plant is isolated.',
        };
    },

    'inspect/stop'(state) {
      return state.inspect.on ? { ...state, inspect: { on: false, target: null, done: false }, message: 'Inspection ended.' } : state;
    },

    'inspect/target'(state, { part }) {
      if (!state.inspect.on) {
        return reject('Start the inspection first');
      }
      if (part !== null && part !== 'overview' && !isKnownPart(part)) {
        return reject(`Unknown part "${part}"`);
      }
      return part === state.inspect.target ? state : { ...state, inspect: { ...state.inspect, target: part, done: part === null } };
    },

    'quiz/answer'(state, { selected }) {
      if (!Number.isInteger(selected) || selected < 0 || selected >= answers) {
        return reject('Choose one of the listed answers');
      }
      return { ...state, quiz: { attempts: state.quiz.attempts + 1, selected, correct: selected === machine.quiz.correct } };
    },

    'quiz/reset'(state) {
      return state.quiz.attempts === 0 && state.quiz.selected === null ? state : { ...state, quiz: { attempts: 0, selected: null, correct: null } };
    },

    'guide/start'(state, { kind }) {
      if (!isOneOf(kind, GUIDE_KINDS)) {
        return reject('Unknown guide');
      }
      const snapshot = state.guide.snapshot ?? { opening: state.opening, selected: state.selected, cutaway: state.cutaway };
      return {
        ...state, ...ISOLATED, selected: null, opening: 0, cutaway: false, fault: null, guide: { active: true, kind, snapshot }, message: 'Guide playing.',
      };
    },

    'guide/end'(state, { interacted }) {
      if (typeof interacted !== 'boolean') {
        return reject('Guide end needs interacted true or false');
      }
      if (!state.guide.active) {
        return state;
      }
      const base = { ...state, guide: { active: false, kind: null, snapshot: null } };
      const { snapshot } = state.guide;
      return interacted || !snapshot ? { ...base, message: '' } : {
        ...base, ...ISOLATED, opening: snapshot.opening, selected: snapshot.selected, cutaway: snapshot.cutaway, message: 'Guide finished. Your view is back as it was.',
      };
    },

    reset(state) {
      return { ...initial(), quiz: state.quiz, message: 'Reset. Assembled and isolated.' };
    },
  };

  return function reduceCascade(state, action) {
    if (!isPlainObject(action) || typeof action.type !== 'string') {
      return reject('An action needs a type');
    }
    const handler = Object.hasOwn(handlers, action.type) ? handlers[action.type] : null;
    if (!handler) {
      return reject(`Unknown action "${action.type}"`);
    }
    return handler(state, action);
  };
}
