import { reject } from '../Shared/Store.js';
import { defaultsOf, inputProblem, isLayerList as isLayers, specOf } from '../Shared/ExperimentInput.js';
import { revealOpening } from '../Shared/Springs.js';
import { inRange, isFiniteNumber, isNonEmptyString, isPlainObject } from '../../Utils/Validation.js';
import {
  DISCHARGE, GUIDE_KINDS, INSIDE_PARTS, LAYER_COUNT, MODES, PART_LAYERS, TEXT, VIEW_KEYS,
} from './MeggerConfig.js';

/**
 * The one state of the insulation tester page, the rules that change it, and the calculation behind the experiment.
 * Everything a learner can change lives here: the chosen part, how far the model is open, hidden layers, the cutaway,
 * the three experiment inputs, the isolation, the leads and the test phase, the stored voltage, the fault, the inspection
 * and the quiz.
 *
 * The safety order is built into the rules: isolate the item first, then connect the leads, then run the test. A test
 * that ends leaves an illustrative stored voltage that must discharge (simulation time) before anything else changes.
 * A reducer is pure. A wrong action is refused with reject(reason) and the state stays as it was.
 */

const fmt = (value, digits = 2) => Number(value.toFixed(digits)).toLocaleString('en-GB');
/** One decimal place, always shown (so 500 V stored reads 500.0 V on the display). */
const fixed1 = (value) => value.toLocaleString('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// ---- the calculation ----

/**
 * inputs: { testVoltage (V), resistance (MOhm), isolated (boolean) }. Inputs must already be valid.
 * Ideal steady leakage: I [uA] = V [V] / R [MOhm]. One volt across one megohm is one microamp.
 */
export function calculateMegger(inputs, { phase = 'idle', residualV = 0 } = {}) {
  const { testVoltage, resistance, isolated } = inputs;
  const leakage = testVoltage / resistance;
  const tail = !isolated
    ? 'The virtual test is blocked until the item is isolated.'
    : phase === 'discharging'
      ? 'The separate illustrative RC path is removing stored charge; keep the virtual leads connected.'
      : 'End a virtual test to watch the separate RC discharge.';
  return {
    canTest: Boolean(isolated),
    leakage,
    stored: residualV,
    explanation: `The ideal steady leakage at ${testVoltage} V across ${resistance} MΩ is ${fmt(leakage)} µA. Lower resistance means more current. This is a calculated resistor example, not a measured insulation result or a pass or fail limit. ${tail}`,
    readouts: [
      { label: 'Assumed insulation', value: resistance, unit: 'MΩ' },
      { label: 'Calculated steady leakage', value: leakage, unit: 'µA', note: 'Ideal resistor' },
      { label: 'Illustrative stored voltage', value: residualV, unit: 'V' },
      { label: 'Discharge time constant', value: DISCHARGE.tau, unit: 's', note: 'Authored 1 MΩ × 1 µF example' },
    ],
  };
}

/** What the tester's display shows: a main reading, a small line under it and the state word. */
export function readingFor(state) {
  const { testVoltage, resistance } = state.inputs;
  if (state.phase === 'discharging') {
    return { main: `${fixed1(state.residualV)} V`, sub: 'DISCHARGING', mode: 'discharging' };
  }
  if (state.phase === 'testing') {
    return { main: `${resistance} MΩ`, sub: `${testVoltage} V · ${fmt(testVoltage / resistance)} µA`, mode: 'testing' };
  }
  const ready = state.inputs.isolated && state.connected;
  return { main: ready ? 'READY' : 'OFF', sub: `${testVoltage} V`, mode: 'idle' };
}

/** The leakage curve: current against resistance at the chosen voltage, with the chosen resistance marked. */
export function leakageChart(inputs) {
  const stops = [1, 2, 3, 5, 7, 10, 15, 20, 30, 50, 70, 100, 150, 200, 300, 400, 500];
  const { testVoltage, resistance } = inputs;
  const leakage = testVoltage / resistance;
  return {
    type: 'line',
    title: `Ideal leakage current at ${testVoltage} V`,
    xLabel: 'Insulation resistance (MΩ)',
    yLabel: 'Leakage (µA)',
    points: stops.map((x) => ({ x, y: testVoltage / x })),
    marker: { x: resistance, y: leakage, label: `${fmt(leakage)} µA` },
  };
}

/** The illustrative discharge curve V0 exp(-t / RC). The marker is the stored voltage now, once a test has run. */
export function dischargeChart(state) {
  const { testVoltage } = state.inputs;
  const { tau, chartSeconds } = DISCHARGE;
  const points = [];
  for (let t = 0; t <= chartSeconds; t += 0.5) {
    points.push({ x: t, y: testVoltage * Math.exp(-t / tau) });
  }
  let marker;
  if (state.phase === 'testing') {
    marker = { x: 0, y: testVoltage, label: `${testVoltage} V at end of test` };
  } else if (state.phase === 'discharging' && state.residualV > 0) {
    const now = tau * Math.log(testVoltage / state.residualV);
    marker = { x: Math.min(chartSeconds, now), y: state.residualV, label: `${fixed1(state.residualV)} V` };
  }
  return {
    type: 'line',
    title: 'Illustrative discharge, one-second time constant',
    xLabel: 'Time after the test ends (s)',
    yLabel: 'Stored voltage (V)',
    points,
    ...(marker ? { marker } : {}),
  };
}

// ---- input rules ----

export { inputProblem };

// ---- state ----

export function createInitialMegger(machine) {
  if (!machine || !Array.isArray(machine.inputs) || machine.inputs.length === 0) {
    throw new TypeError('The tester needs a machine with experiment inputs');
  }
  return {
    selected: null,
    opening: 0,
    hiddenLayers: [],
    xray: false,
    flow: false,
    labels: false,
    autoRotate: false,
    fault: null,
    inputs: defaultsOf(machine),
    connected: false,
    phase: 'idle',
    residualV: 0,
    runView: null,
    mode: 'explore',
    inspection: { part: null, concern: null },
    quiz: { attempts: 0, answered: false, correct: null, selected: null },
    guide: null,
    note: TEXT.idle,
  };
}

/** The layer a part sits in, and whether it is inside the case. */
export const layerOfPart = (id) => PART_LAYERS[id] ?? 0;
export const isInside = (id) => INSIDE_PARTS.includes(id);

/** Why the leads cannot be connected now, or null. */
export function connectBlock(state) {
  if (state.mode === 'inspect') {
    return TEXT.inspectOnly;
  }
  if (state.opening > 0) {
    return TEXT.needAssembly;
  }
  if (!state.inputs.isolated) {
    return TEXT.needIsolation;
  }
  return null;
}

/** Why a test cannot run now, or null. The order is the safety order: assemble, isolate, connect. */
export function runBlock(state) {
  if (state.mode === 'inspect') {
    return TEXT.inspectOnly;
  }
  if (state.opening > 0) {
    return TEXT.needAssembly;
  }
  if (!state.inputs.isolated) {
    return TEXT.needIsolation;
  }
  if (!state.connected) {
    return TEXT.needLeads;
  }
  if (state.phase === 'discharging') {
    return TEXT.dischargeBusy;
  }
  return null;
}

/** End a running test: the stored voltage starts to discharge, and the view the learner had before the test comes back. */
function endTest(state, note = TEXT.discharging) {
  if (state.phase !== 'testing') {
    return state;
  }
  return {
    ...state, phase: 'discharging', flow: state.runView ? state.runView.flow : state.flow, runView: null, note,
  };
}

/** Open or close the model. Opening is only allowed when the tester is idle; it takes the leads off first. */
function withOpening(state, value) {
  if (value === state.opening) {
    return state;
  }
  const leadsOff = value > 0 && state.connected;
  const next = { ...state, opening: value, connected: leadsOff ? false : state.connected };
  if (leadsOff) {
    return { ...next, note: TEXT.opened };
  }
  if (value === 0) {
    return { ...next, note: TEXT.assembled };
  }
  return state.opening === 0 ? { ...next, note: TEXT.revealed } : next;
}

const isLayerList = (list) => isLayers(list, LAYER_COUNT);
const isBool = (value) => typeof value === 'boolean';

/** The reducer for one machine DTO (its parts, faults, inputs and quiz decide what is allowed). */
export function createMeggerReducer(machine) {
  const partIds = new Set(machine.parts.map((part) => part.id));
  const faults = new Map((machine.faults ?? []).map((fault) => [fault.id, fault]));
  const knownPart = (id) => id === null || id === 'overview' || partIds.has(id);
  const reveal = (state, ids) => {
    if (state.phase !== 'idle') {
      return state;
    }
    const wanted = Math.max(0, ...ids.filter(isInside).map((id) => revealOpening(layerOfPart(id))));
    return wanted > state.opening ? withOpening(state, wanted) : state;
  };

  const handlers = {
    reset: () => ({ ...createInitialMegger(machine), note: TEXT.reset }),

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

    'opening/set': (state, { value }) => {
      if (!isFiniteNumber(value) || !inRange(value, 0, 100)) {
        return reject('Opening must be a number from 0 to 100');
      }
      if (value > 0 && value !== state.opening && state.phase !== 'idle') {
        return reject(TEXT.openBusy);
      }
      return withOpening(state, value);
    },

    'layers/set': (state, { hidden }) => {
      if (!isLayerList(hidden)) {
        return reject('Hidden layers must be a list of layer numbers');
      }
      const sorted = [...hidden].sort((a, b) => a - b);
      return sorted.join() === state.hiddenLayers.join() ? state : { ...state, hiddenLayers: sorted };
    },

    'view/set': (state, { key, on }) => {
      if (!VIEW_KEYS.includes(key)) {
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
      const problem = inputProblem(specOf(machine, key), value);
      if (problem) {
        return reject(problem);
      }
      if (state.inputs[key] === value) {
        return state;
      }
      if (state.phase !== 'idle') {
        return reject(TEXT.inputsBusy);
      }
      if (key === 'isolated' && value === false && state.connected) {
        return reject(TEXT.leadsOn);
      }
      const note = key === 'isolated' ? (value ? TEXT.isolated : TEXT.notIsolated) : TEXT.inputChanged;
      return { ...state, inputs: { ...state.inputs, [key]: value }, note };
    },

    'inputs/reset': (state) => {
      if (state.phase !== 'idle') {
        return reject(TEXT.inputsBusy);
      }
      if (state.connected) {
        return reject(TEXT.leadsOnReset);
      }
      return { ...state, inputs: defaultsOf(machine), note: TEXT.inputChanged };
    },

    'power/connect': (state, { on }) => {
      if (!isBool(on)) {
        return reject('Needs on or off');
      }
      if (on === state.connected) {
        return state;
      }
      if (!on) {
        if (state.phase === 'testing') {
          return reject(TEXT.testBusy);
        }
        return state.phase === 'discharging' ? reject(TEXT.dischargeBusy) : { ...state, connected: false, note: TEXT.disconnected };
      }
      const block = connectBlock(state);
      return block ? reject(block) : { ...state, connected: true, note: TEXT.connected };
    },

    'power/run': (state, { on }) => {
      if (!isBool(on)) {
        return reject('Needs on or off');
      }
      if (!on) {
        return endTest(state);
      }
      if (state.phase === 'testing') {
        return state;
      }
      const block = runBlock(state);
      if (block) {
        return reject(block);
      }
      return {
        ...state, phase: 'testing', residualV: state.inputs.testVoltage, runView: { flow: state.flow }, flow: true, note: TEXT.testing,
      };
    },

    /** Stop safely: end a test (the leads stay on while it discharges), or take the leads off an idle tester. */
    'power/isolate': (state) => {
      if (state.phase === 'testing') {
        return endTest(state);
      }
      return state.phase === 'idle' && state.connected ? { ...state, connected: false, note: TEXT.disconnectedIdle } : state;
    },

    /** One step of simulation time for the discharge. Only a discharging tester changes. */
    'sim/tick': (state, { dt }) => {
      if (!isFiniteNumber(dt) || dt < 0 || dt > DISCHARGE.maxStep) {
        return reject(`The time step must be a number from 0 to ${DISCHARGE.maxStep} seconds`);
      }
      if (state.phase !== 'discharging' || dt === 0) {
        return state;
      }
      const stored = state.residualV * Math.exp(-dt / DISCHARGE.tau);
      return stored < DISCHARGE.threshold
        ? { ...state, residualV: 0, phase: 'idle', note: TEXT.finished }
        : { ...state, residualV: stored };
    },

    'mode/set': (state, { mode }) => {
      if (!MODES.includes(mode)) {
        return reject(`Unknown mode "${mode}"`);
      }
      if (mode === state.mode) {
        return state;
      }
      if (mode === 'inspect' && state.phase !== 'idle') {
        return reject(TEXT.inspectBusy);
      }
      const clean = { ...state, mode, inspection: { part: null, concern: null } };
      if (mode === 'inspect') {
        return {
          ...clean, connected: false, opening: 0, selected: null, note: 'Inspecting. The virtual tester is idle. Isolate first, then look at each part in order.',
        };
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
      const { quiz } = machine;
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
      const before = state.guide?.before ?? { opening: state.opening, selected: state.selected, xray: state.xray };
      const ended = endTest(state);
      const clean = { ...ended, selected: null, mode: 'explore', inspection: { part: null, concern: null } };
      const next = ended.phase === 'idle' ? { ...clean, connected: false, opening: 0, xray: false } : clean;
      return { ...next, guide: { kind, before } };
    },

    'guide/end': (state, { restore }) => {
      if (!isBool(restore)) {
        return reject('Needs yes or no');
      }
      if (!state.guide) {
        return state;
      }
      const { before } = state.guide;
      if (!restore) {
        return { ...state, guide: null };
      }
      const opening = state.phase === 'idle' ? before.opening : state.opening;
      return {
        ...state, guide: null, opening, selected: before.selected, xray: before.xray, connected: opening > 0 ? false : state.connected,
      };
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
