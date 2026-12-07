import { reject } from '../Shared/Store.js';
import { describeId, inRange, isOneOf, isPlainObject, onStep } from '../../Utils/Validation.js';
import { GUIDE_KINDS, INSIDE_PARTS, LAYER_OF, LAYER_PARTS, REVEAL_OPENING, VIEW_OPTIONS } from './AlternatorConfig.js';

/**
 * The one authoritative state of the alternator page, and the pure reducer that changes it.
 *
 * State: {
 *   selected, hovered            part id or null
 *   opening                      0 to 100 (assembled to exploded)
 *   hiddenLayers                 sorted layer numbers (0 shell, 1 covers and drive, 2 inner parts, 3 rotor)
 *   cutaway, labels, guides, flow   view options (booleans)
 *   connected, running           the virtual prime mover and the demonstration
 *   inputs: { speed, flux }      experiment inputs, checked against the machine data
 *   fault                        fault id or null
 *   inspect: { on, target, done }   isolated observation practice; target is a part id, 'overview' or null
 *   quiz: { attempts, selected, correct }
 *   guide: { active, kind, snapshot }
 *   message                      one plain sentence for the status line
 * }
 *
 * Interlocks: the machine can only run assembled and connected; opening it, choosing a fault or starting an inspection isolates it;
 * while an inspection is on it cannot be connected or run. Invalid input is rejected and changes nothing.
 */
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
  message: 'Assembled. Connect the virtual prime mover, then run the demonstration.',
});

export const isInsidePart = (partId) => INSIDE_PARTS.includes(partId);

/** The opening at which a part can be reached (0 when it is on the outside). */
export const revealFor = (partId) => (isInsidePart(partId) ? REVEAL_OPENING[LAYER_OF[partId] ?? 0] : 0);

/** Part ids the chosen fault points at ([] when none). */
export function faultParts(machine, state) {
  return machine.faults?.find((fault) => fault.id === state.fault)?.parts ?? [];
}

const ISOLATED = { connected: false, running: false };

export function createReducer(machine) {
  const partIds = new Set(machine.parts.map((part) => part.id));
  const faults = new Map((machine.faults ?? []).map((fault) => [fault.id, fault]));
  const inputs = new Map((machine.inputs ?? []).map((input) => [input.key, input]));
  const answers = machine.quiz?.answers?.length ?? 0;
  const initial = () => createInitialState(machine);

  const isKnownPart = (id) => typeof id === 'string' && partIds.has(id);

  function withOpening(state, value, message) {
    const wasLive = state.connected || state.running;
    if (value > 0 && wasLive) {
      return { ...state, opening: value, ...ISOLATED, message: 'Virtual supply isolated. Exploded views teach assemblies; they are not a real strip-down procedure.' };
    }
    return { ...state, opening: value, message: message ?? (value === 0 ? 'Assembled. Connect the virtual prime mover, then run the demonstration.' : state.message) };
  }

  const handlers = {
    select(state, { id }) {
      if (id !== null && !isKnownPart(id)) {
        return reject(`Unknown part "${describeId(id)}"`);
      }
      if (id === state.selected) {
        return state;
      }
      if (id !== null && !state.running && state.opening < revealFor(id)) {
        return { ...state, selected: id, opening: revealFor(id), message: 'Opened just enough to reach that part.' };
      }
      return { ...state, selected: id };
    },

    hover(state, { id }) {
      if (id !== null && !isKnownPart(id)) {
        return reject(`Unknown part "${describeId(id)}"`);
      }
      return id === state.hovered ? state : { ...state, hovered: id };
    },

    opening(state, { value }) {
      if (!inRange(value, 0, 100)) {
        return reject('Opening must be a number from 0 to 100');
      }
      return value === state.opening ? state : withOpening(state, value);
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
        return state.connected ? { ...state, ...ISOLATED, message: 'Virtual prime mover disconnected.' } : state;
      }
      if (state.inspect.on) {
        return reject('Inspection keeps the virtual equipment isolated. Stop the inspection to run it.');
      }
      if (state.opening > 0) {
        return reject('Assemble the model first, then connect the virtual prime mover.');
      }
      return state.connected ? state : { ...state, connected: true, message: 'Virtual prime mover connected. The demonstration is still off.' };
    },

    run(state, { on }) {
      if (typeof on !== 'boolean') {
        return reject('Run needs true or false');
      }
      if (!on) {
        return state.running ? { ...state, running: false, message: 'Demonstration stopped.' } : state;
      }
      if (state.inspect.on) {
        return reject('Inspection keeps the virtual equipment isolated. Stop the inspection to run it.');
      }
      if (state.opening > 0 || !state.connected) {
        return reject('Assemble the model and connect the virtual prime mover first.');
      }
      return state.running ? state : { ...state, running: true, message: 'Shaft turning is slowed so you can follow it. It is not a speed measurement.' };
    },

    isolate(state) {
      return state.connected || state.running ? { ...state, ...ISOLATED, message: 'Virtual energy source isolated. Real isolation needs the authorised procedure.' } : state;
    },

    input(state, { key, value }) {
      const spec = inputs.get(key);
      if (!spec) {
        return reject(`Unknown input "${describeId(key)}"`);
      }
      if (!inRange(value, spec.min, spec.max) || !onStep(value, spec.min, spec.step)) {
        return reject(`${spec.label ?? key} must be between ${spec.min} and ${spec.max}`);
      }
      return state.inputs[key] === value ? state : { ...state, inputs: { ...state.inputs, [key]: value }, message: '' };
    },

    fault(state, { id }) {
      if (id === null) {
        return state.fault === null ? state : { ...state, fault: null, message: '' };
      }
      const fault = faults.get(id);
      if (!fault) {
        return reject(`Unknown fault "${describeId(id)}"`);
      }
      const opening = Math.max(state.opening, ...fault.parts.map(revealFor));
      return {
        ...state, fault: id, opening, ...ISOLATED, message: 'Virtual equipment isolated. The marked part is what the check looks at.',
      };
    },

    'inspect/start'(state) {
      return state.inspect.on
        ? state
        : {
          ...state, opening: 0, selected: null, fault: null, ...ISOLATED, inspect: { on: true, target: 'overview', done: false }, message: 'Inspection on. The virtual equipment is isolated.',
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
        return reject(`Unknown part "${describeId(part)}"`);
      }
      if (part === state.inspect.target) {
        return state;
      }
      const opening = part && part !== 'overview' ? Math.max(state.opening, revealFor(part)) : state.opening;
      return { ...state, opening, inspect: { ...state.inspect, target: part, done: part === null } };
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

    reset() {
      return { ...initial(), message: 'Reset. Assembled and isolated.' };
    },
  };

  return function reduceAlternator(state, action) {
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

export const isOpenEnough = (state, partId) => state.opening >= revealFor(partId);
