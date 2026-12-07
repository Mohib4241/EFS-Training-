import { reject } from '../Shared/Store.js';
import { inRange, isFiniteNumber } from '../../Utils/Validation.js';
import {
  FAULT_IDS, FLOOR_MODES, GUIDE_KINDS, LAYER_COUNT, MESSAGES, OPERATOR_CHECKS, PART_IDS, SHELL_LAYER, TOOL, WHOLE,
} from './Junior103Config.js';
import { collectDust, countCollected, createDust } from './Junior103Cleaning.js';

/**
 * The single authoritative state of the Junior 103 page, and the pure reducer that changes it.
 * Rules (the interlocks): the plug can only go in an assembled machine; power needs the plug in AND the machine fully assembled;
 * opening the machine switches it off, unplugs it and stops the airflow and the floor tool; dust is only picked up by a powered,
 * assembled machine with a clear air path. Every action is validated: a bad action returns reject() and nothing changes.
 */
export const createInitialState = () => ({
  selected: null,        // part id, or null for the whole machine
  opening: 0,            // 0 assembled .. 100 exploded
  hiddenLayers: [],      // layers 0-3 the learner hid; layer 0 hidden means "show inside" (see-through shell)
  fault: null,           // 'clear' | 'hose' | 'filter' | null (the air-path condition being studied)
  guide: null,           // 'machine' | 'page' | 'guide' while a guide is playing
  connected: false,      // plug in the wall socket
  running: false,        // motor switched on
  floor: 'hard',         // floor tool setting
  airflow: false,        // air-path dots are shown
  stroke: false,         // the floor tool is moving
  passes: 0,             // number of single pickup passes asked for
  dust: createDust(),    // the virtual debris on the floor
  autoTurn: false,       // the camera turns slowly by itself
  labels: false,         // names beside every visible part
  checks: 0,             // operator checks done, in order
  notice: MESSAGES.start,
});

// ---- selectors ----
export const condition = (state) => state.fault ?? 'clear';
export const canPower = (state) => state.connected && state.opening === 0;
export const canPick = (state) => state.connected && state.running && state.opening === 0 && condition(state) === 'clear';
export const isCutaway = (state) => state.hiddenLayers.includes(SHELL_LAYER);
export const collected = (state) => countCollected(state.dust);
export const powerStatus = (state) => (state.running ? 'Running' : state.connected ? 'Connected · off' : 'Unplugged');

const isBool = (value) => typeof value === 'boolean';
const isInt = (value) => Number.isInteger(value);
const same = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]);
const withNotice = (state, changes, notice) => ({ ...state, ...changes, notice: notice ?? state.notice });

/** What opening the machine does to anything that was on. */
function openTo(state, value) {
  if (value === state.opening) {
    return state;
  }
  if (value === 0) {
    return { ...state, opening: 0, notice: MESSAGES.assembled };
  }
  const live = state.connected || state.running || state.stroke || state.airflow;
  return {
    ...state, opening: value, connected: false, running: false, stroke: false, airflow: false, notice: live ? MESSAGES.isolated : state.notice,
  };
}

const ACTIONS = {
  'part/select': (state, { id }) => {
    if (id !== null && id !== WHOLE && !PART_IDS.includes(id)) {
      return reject(`Unknown part "${String(id)}"`);
    }
    const selected = id === WHOLE ? null : id;
    return selected === state.selected ? state : { ...state, selected };
  },

  'opening/set': (state, { value }) => (inRange(value, 0, 100) ? openTo(state, value) : reject('Opening must be a number from 0 to 100')),

  'layers/set': (state, { hidden }) => {
    if (!Array.isArray(hidden) || !hidden.every((layer) => isInt(layer) && layer >= 0 && layer < LAYER_COUNT)) {
      return reject('Layers must be whole numbers from 0 to 3');
    }
    const next = [...new Set(hidden)].sort((a, b) => a - b);
    return same(next, state.hiddenLayers) ? state : { ...state, hiddenLayers: next };
  },

  'fault/set': (state, { id }) => {
    if (id !== null && !FAULT_IDS.includes(id)) {
      return reject(`Unknown condition "${String(id)}"`);
    }
    if (id === state.fault) {
      return state;
    }
    if (id === null) {
      return { ...state, fault: null };
    }
    // the air-path lesson is taught on an assembled machine, with the air shown
    const assembled = state.opening === 0 ? state : openTo(state, 0);
    return { ...assembled, fault: id, airflow: true, notice: state.opening > 0 ? MESSAGES.faultAssembled : state.notice };
  },

  'guide/set': (state, { kind }) => {
    if (kind !== null && !GUIDE_KINDS.includes(kind)) {
      return reject('Unknown guide');
    }
    return kind === state.guide ? state : { ...state, guide: kind };
  },

  'plug/set': (state, { on }) => {
    if (!isBool(on)) {
      return reject('Plug must be on or off');
    }
    if (on === state.connected) {
      return state;
    }
    if (on && state.opening > 0) {
      return reject(MESSAGES.needAssembly);
    }
    return on
      ? withNotice(state, { connected: true, running: false }, MESSAGES.plugged)
      : withNotice(state, { connected: false, running: false, stroke: false }, MESSAGES.unplugged);
  },

  'power/set': (state, { on }) => {
    if (!isBool(on)) {
      return reject('Power must be on or off');
    }
    if (on === state.running) {
      return state;
    }
    if (on && !canPower(state)) {
      return reject(MESSAGES.needPower);
    }
    if (!on) {
      return withNotice(state, { running: false, stroke: false }, MESSAGES.stopped);
    }
    // switching on starts the floor tool sweeping and makes the shell see-through, so the motor and fan can be watched
    const hiddenLayers = [...new Set([...state.hiddenLayers, SHELL_LAYER])].sort((a, b) => a - b);
    return withNotice(state, { running: true, stroke: true, hiddenLayers }, MESSAGES.running);
  },

  'stroke/set': (state, { on }) => {
    if (!isBool(on)) {
      return reject('Stroke must be on or off');
    }
    if (on === state.stroke) {
      return state;
    }
    if (on && state.opening > 0) {
      return reject(MESSAGES.needStroke);
    }
    return withNotice(state, { stroke: on }, on && !state.running ? MESSAGES.byHand : null);
  },

  'floor/set': (state, { mode }) => {
    if (!FLOOR_MODES.includes(mode)) {
      return reject('Floor must be hard or soft');
    }
    if (mode === state.floor) {
      return state;
    }
    const next = { ...state, floor: mode, dust: createDust() };
    const picking = canPick(next);
    const notice = mode === 'hard' ? (picking ? MESSAGES.hardFloorPicking : MESSAGES.hardFloor) : (picking ? MESSAGES.softFloorPicking : MESSAGES.softFloor);
    return { ...next, notice };
  },

  'airflow/set': (state, { on }) => {
    if (!isBool(on)) {
      return reject('Airflow must be on or off');
    }
    if (on === state.airflow) {
      return state;
    }
    return on && state.opening > 0 ? reject(MESSAGES.needAirPath) : { ...state, airflow: on };
  },

  'autoTurn/set': (state, { on }) => {
    if (!isBool(on)) {
      return reject('Auto turn must be on or off');
    }
    return on === state.autoTurn ? state : { ...state, autoTurn: on };
  },

  'labels/set': (state, { on }) => {
    if (!isBool(on)) {
      return reject('Labels must be on or off');
    }
    return on === state.labels ? state : { ...state, labels: on };
  },

  'check/set': (state, { index, checked }) => {
    if (!isInt(index) || index < 0 || index >= OPERATOR_CHECKS.length || !isBool(checked)) {
      return reject('Unknown check');
    }
    if (checked) {
      if (index > state.checks) {
        return reject(`See the checklist: ${OPERATOR_CHECKS[state.checks].name} comes first.`);
      }
      return index < state.checks ? state : { ...state, checks: index + 1 };
    }
    return index >= state.checks ? state : { ...state, checks: index };
  },

  'pickup/sweep': (state, { x, z, width = TOOL.nozzleWidth, depth = TOOL.nozzleDepth }) => {
    if (![x, z, width, depth].every(isFiniteNumber) || width <= 0 || depth <= 0) {
      return reject('Invalid tool footprint');
    }
    if (!canPick(state)) {
      return reject('Dust is picked up only by an assembled, powered machine with a clear air path');
    }
    const dust = collectDust(state.dust, { x, z, width, depth, active: true });
    if (dust === state.dust) {
      return state;
    }
    return { ...state, dust, notice: countCollected(dust) === dust.length ? MESSAGES.allPicked : state.notice };
  },

  'pickup/reset': (state) => (collected(state) === 0 ? state : { ...state, dust: createDust() }),

  'pass/start': (state) => {
    if (!canPick(state)) {
      return reject(state.connected && state.running && state.opening === 0 ? MESSAGES.notClear : MESSAGES.noPick);
    }
    return { ...state, stroke: false, passes: state.passes + 1, notice: MESSAGES.pass };
  },

  reset: () => ({ ...createInitialState(), notice: MESSAGES.reset }),
};

export function reduceJunior103(state, action) {
  const handler = Object.hasOwn(ACTIONS, action?.type) ? ACTIONS[action.type] : null;
  return handler ? handler(state, action) : reject(`Unknown action "${String(action?.type)}"`);
}
