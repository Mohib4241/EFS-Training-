import { reject } from '../Shared/Store.js';
import { inRange, isOneOf, isPlainObject } from '../../Utils/Validation.js';
import { GUIDE_KINDS, INSIDE_PARTS, LAYER_OF, LAYER_PARTS, REVEAL_OPENING, VIEW_OPTIONS } from './MultimeterConfig.js';
import { connectionIssue } from './MultimeterModel.js';

/**
 * The one authoritative state of the multimeter page, and the pure reducer that changes it.
 *
 * State: {
 *   selected, hovered            part id or null
 *   opening                      0 to 100 (assembled to exploded)
 *   hiddenLayers                 sorted layer numbers (0 shell, 1 interface and sockets, 2 board and battery, 3 fuses)
 *   cutaway, labels, guides, flow   view options (booleans)
 *   connected, running           the leads are on the example circuit; the meter is measuring
 *   inputs: { sourceVoltage, loadResistance, function, jack, isolated }   experiment inputs, checked against the machine data
 *   fault                        fault id or null
 *   inspect: { on, target, done }   isolated observation practice; target is a part id, 'overview' or null
 *   quiz: { attempts, selected, correct }
 *   guide: { active, kind, snapshot }
 *   message                      one plain sentence for the status line
 * }
 *
 * Interlocks: the leads can only be connected with the meter assembled; the meter only measures when the leads are connected and
 * the function, jack and circuit agree (a wrong jack is refused, resistance needs the circuit isolated). Opening the meter,
 * choosing a fault or starting an inspection disconnects the leads. A change that makes the set-up invalid stops the measurement.
 * Invalid input is rejected and changes nothing.
 */
export const START_MESSAGE = 'Assembled, leads not connected. Connect the virtual leads, then start measuring.';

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
  message: START_MESSAGE,
});

export const isInsidePart = (partId) => INSIDE_PARTS.includes(partId);

/** The opening at which a part can be reached (0 when it is on the outside). */
export const revealFor = (partId) => (isInsidePart(partId) ? REVEAL_OPENING[LAYER_OF[partId] ?? 0] : 0);

/** Part ids the chosen fault points at ([] when none). */
export function faultParts(machine, state) {
  return machine.faults?.find((fault) => fault.id === state.fault)?.parts ?? [];
}

const OFF = { connected: false, running: false };

const onStep = (value, spec) => {
  const steps = (value - spec.min) / spec.step;
  return Math.abs(steps - Math.round(steps)) < 1e-6;
};

export function createReducer(machine) {
  const partIds = new Set(machine.parts.map((part) => part.id));
  const faults = new Map((machine.faults ?? []).map((fault) => [fault.id, fault]));
  const inputs = new Map((machine.inputs ?? []).map((input) => [input.key, input]));
  const answers = machine.quiz?.answers?.length ?? 0;
  const initial = () => createInitialState(machine);

  const isKnownPart = (id) => typeof id === 'string' && partIds.has(id);

  function checkInput(spec, value) {
    if (spec.type === 'checkbox') {
      return typeof value === 'boolean' ? null : `${spec.label} must be on or off`;
    }
    if (spec.type === 'select') {
      return spec.options.some(([option]) => option === value) ? null : `${spec.label} must be one of the listed choices`;
    }
    return inRange(value, spec.min, spec.max) && onStep(value, spec) ? null : `${spec.label} must be between ${spec.min} and ${spec.max}`;
  }

  const handlers = {
    select(state, { id }) {
      if (id !== null && !isKnownPart(id)) {
        return reject(`Unknown part "${id}"`);
      }
      if (id === state.selected) {
        return state;
      }
      if (id !== null && !state.connected && state.opening < revealFor(id)) {
        return { ...state, selected: id, opening: revealFor(id), message: 'Opened just enough to reach that part.' };
      }
      return { ...state, selected: id };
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
      if (value > 0 && state.connected) {
        return {
          ...state, opening: value, ...OFF, message: 'Virtual leads disconnected. Opened views teach assemblies; they are not a real strip-down procedure.',
        };
      }
      return { ...state, opening: value, message: value === 0 ? START_MESSAGE : state.message };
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
        return state.connected ? { ...state, ...OFF, message: 'Virtual leads disconnected.' } : state;
      }
      if (state.inspect.on) {
        return reject('Inspection keeps the virtual leads off. Stop the inspection to measure.');
      }
      if (state.opening > 0) {
        return reject('Assemble the meter first, then connect the virtual leads.');
      }
      return state.connected ? state : { ...state, connected: true, message: 'Virtual leads connected. The meter is still off.' };
    },

    run(state, { on }) {
      if (typeof on !== 'boolean') {
        return reject('Run needs true or false');
      }
      if (!on) {
        return state.running ? { ...state, running: false, message: 'Measuring stopped.' } : state;
      }
      if (state.inspect.on) {
        return reject('Inspection keeps the virtual leads off. Stop the inspection to measure.');
      }
      if (state.opening > 0 || !state.connected) {
        return reject('Assemble the meter and connect the virtual leads first.');
      }
      const issue = connectionIssue(state.inputs);
      if (issue) {
        return reject(issue);
      }
      return state.running ? state : { ...state, running: true, message: 'Virtual DC measurement on. Compare the function, the jack and the reading.' };
    },

    /** Stop measuring and take the leads off the circuit. */
    isolate(state) {
      return state.connected || state.running ? { ...state, ...OFF, message: 'Virtual leads disconnected. A real circuit is isolated and proved dead by the authorised procedure.' } : state;
    },

    input(state, { key, value }) {
      const spec = inputs.get(key);
      if (!spec) {
        return reject(`Unknown input "${key}"`);
      }
      const problem = checkInput(spec, value);
      if (problem) {
        return reject(problem);
      }
      if (state.inputs[key] === value) {
        return state;
      }
      const next = { ...state, inputs: { ...state.inputs, [key]: value }, message: '' };
      if (state.running && connectionIssue(next.inputs)) {
        return { ...next, running: false, message: `Measuring stopped. ${connectionIssue(next.inputs)}` };
      }
      return next;
    },

    fault(state, { id }) {
      if (id === null) {
        return state.fault === null ? state : { ...state, fault: null, message: '' };
      }
      const fault = faults.get(id);
      if (!fault) {
        return reject(`Unknown fault "${id}"`);
      }
      const opening = Math.max(state.opening, ...fault.parts.map(revealFor));
      return {
        ...state, fault: id, opening, ...OFF, message: 'Virtual leads disconnected. The marked part is what the check looks at.',
      };
    },

    'inspect/start'(state) {
      return state.inspect.on
        ? state
        : {
          ...state, opening: 0, selected: null, fault: null, ...OFF, inspect: { on: true, target: 'overview', done: false }, message: 'Inspection on. The virtual leads are off.',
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
        ...state, ...OFF, selected: null, opening: 0, cutaway: false, fault: null, guide: { active: true, kind, snapshot }, message: 'Guide playing.',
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
        ...base, ...OFF, opening: snapshot.opening, selected: snapshot.selected, cutaway: snapshot.cutaway, message: 'Guide finished. Your view is back as it was.',
      };
    },

    reset(state) {
      return { ...initial(), quiz: state.quiz, message: 'Reset. Assembled, leads off, inputs back to their start values.' };
    },
  };

  return function reduceMultimeter(state, action) {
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
