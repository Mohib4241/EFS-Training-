import { reject } from '../Shared/Store.js';
import { isFiniteNumber } from '../../Utils/Validation.js';
import {
  DRY_ONLY, FAULT_IDS, FLOOR_MODES, GUIDE_KINDS, INSIDE_PARTS, LAYER_COUNT, MARKERS, MESSAGES, PART_LAYER, PICKUP_MODES, REVEAL_OPENING, WET_ONLY,
} from './Junior429Config.js';

/**
 * The single authoritative state of the Junior 429 page, and the one pure reducer that changes it.
 *
 * Rules (the learner would notice these):
 *  - The plug goes in only while the machine is assembled; power needs the machine assembled AND plugged in.
 *  - Opening the machine, changing wet or dry, or unplugging switches it off. Nothing stays powered while parts are open.
 *  - Wet mode shows the wide squeegee, the float guard and the tank; dry mode shows the dry filter and bag.
 *  - Pickup practice counts only with the machine assembled, plugged in, running and with no fault chosen (or Clear air path).
 *  - Any bad value (not a number, out of range, an unknown id) is refused with a reason and changes nothing.
 */
export const initialJunior429 = () => ({
  selected: null,
  hovered: null,
  opening: 0,
  hiddenLayers: [],
  fault: null,
  guide: null,
  connected: false,
  running: false,
  pickupMode: 'wet',
  floorMode: 'hard',
  airflow: false,
  cutaway: false,
  labels: false,
  stroke: false,
  autoOrbit: false,
  picked: 0,
  total: MARKERS.count,
  epoch: 0,
  pass: 0,
  runView: null,
  message: MESSAGES.ready,
});

const known = (id) => Object.hasOwn(PART_LAYER, id);
const isBool = (value) => typeof value === 'boolean';
const faultOk = (fault, mode) => fault === null || fault === 'clear' || fault === 'hose' || (fault === 'filter' && mode === 'dry') || (fault === 'full' && mode === 'wet');

/** True when the floor tool is allowed to pick up: assembled, plugged in, running, and no fault (or Clear air path) chosen. */
export const canPickup = (state) => state.connected && state.running && state.opening === 0 && (state.fault === null || state.fault === 'clear');

/** The badge beside the power button. */
export function statusText(state) {
  if (state.running) {
    return 'Running';
  }
  if (state.connected) {
    return 'Connected · off';
  }
  return state.opening > 0 ? 'Opened · isolated' : 'Unplugged';
}

/** Whether a part is fitted in this pickup mode (the dry filter and bag are not fitted for wet pickup; the float is wet only). */
export function isFitted(state, id) {
  if (!known(id)) {
    return false;
  }
  return state.pickupMode === 'wet' ? !DRY_ONLY.includes(id) : !WET_ONLY.includes(id);
}

/** The slider value that clears the shell for this part. */
export const revealFor = (id) => REVEAL_OPENING[PART_LAYER[id]] ?? 0;

/** The part ids to highlight as selected or hovered, in this order: fault parts are passed in by the page. */
export const isInside = (id) => INSIDE_PARTS.includes(id);

// ---- helpers that return the next state ----
function stopped(state) {
  if (!state.running && !state.runView) {
    return state;
  }
  const saved = state.runView;
  return { ...state, running: false, stroke: false, runView: null, ...(saved ? { airflow: saved.airflow, cutaway: saved.cutaway } : {}) };
}

function isolate(state) {
  const next = stopped(state);
  return next.connected || next.stroke ? { ...next, connected: false, stroke: false } : next;
}

function assembled(state, message) {
  return state.opening === 0 ? { ...state, message } : { ...isolate(state), opening: 0, message };
}

function opened(state, value, message) {
  return { ...isolate(state), opening: value, message };
}

function resetMarkers(state) {
  return { ...state, picked: 0, epoch: state.epoch + 1 };
}

function select(state, action) {
  const id = action.part === undefined || action.part === 'overview' ? null : action.part;
  if (id !== null && !known(id)) {
    return reject(`Unknown part "${String(action.part)}"`);
  }
  let next = { ...state, selected: id };
  if (id === null) {
    return next.selected === state.selected ? state : next;
  }
  // choosing a part that belongs to the other setup switches the setup, which isolates the machine
  const needs = DRY_ONLY.includes(id) ? 'dry' : WET_ONLY.includes(id) ? 'wet' : null;
  if (needs && needs !== state.pickupMode) {
    next = { ...resetMarkers(isolate(next)), pickupMode: needs, message: MESSAGES.switchedMode };
    if (!faultOk(next.fault, needs)) {
      next.fault = null;
    }
  }
  if (isInside(id)) {
    if (next.running) {
      next = next.cutaway ? next : { ...next, cutaway: true };
    } else if (next.opening < revealFor(id)) {
      next = opened(next, revealFor(id), MESSAGES.isolated);
    }
  }
  return next;
}

function setOpening(state, action) {
  if (!isFiniteNumber(action.value) || action.value < 0 || action.value > 100) {
    return reject('Opening must be a number from 0 to 100');
  }
  if (action.value === state.opening) {
    return state;
  }
  return action.value > 0 ? opened(state, action.value, MESSAGES.isolated) : assembled(state, MESSAGES.assembled);
}

function layersOk(list) {
  return Array.isArray(list) && list.every((layer) => Number.isInteger(layer) && layer >= 0 && layer < LAYER_COUNT) && new Set(list).size === list.length;
}

function setFault(state, action) {
  const fault = action.fault ?? null;
  if (fault !== null && !FAULT_IDS.includes(fault)) {
    return reject(`Unknown condition "${String(fault)}"`);
  }
  if (!faultOk(fault, state.pickupMode)) {
    return reject(fault === 'filter' ? MESSAGES.faultNeedsDry : MESSAGES.faultNeedsWet);
  }
  if (fault === state.fault) {
    return state;
  }
  if (fault === null) {
    return { ...state, fault };
  }
  const next = { ...state, fault, airflow: true };
  return state.opening > 0 ? assembled(next, MESSAGES.faultAssembled) : next;
}

function togglePlug(state) {
  if (state.opening > 0) {
    return reject(MESSAGES.plugOpen);
  }
  if (state.connected) {
    return { ...stopped(state), connected: false, message: MESSAGES.unplugged };
  }
  return { ...state, connected: true, message: MESSAGES.plugged };
}

function togglePower(state) {
  if (!state.connected || state.opening > 0) {
    return reject(MESSAGES.powerBlocked);
  }
  if (state.running) {
    return { ...stopped(state), message: MESSAGES.stopped };
  }
  // while it runs the shell turns see-through and the air path shows; stopping puts both back as they were
  return {
    ...state,
    running: true,
    stroke: true,
    runView: { airflow: state.airflow, cutaway: state.cutaway },
    airflow: true,
    cutaway: true,
    message: state.pickupMode === 'wet' ? MESSAGES.runningWet : MESSAGES.runningDry,
  };
}

function setPickup(state, action) {
  if (!PICKUP_MODES.includes(action.mode)) {
    return reject('Pickup mode must be wet or dry');
  }
  if (action.mode === state.pickupMode) {
    return state;
  }
  const next = { ...resetMarkers(isolate(state)), pickupMode: action.mode, message: MESSAGES.mode };
  return faultOk(next.fault, action.mode) ? next : { ...next, fault: null };
}

function setFloor(state, action) {
  if (!FLOOR_MODES.includes(action.mode)) {
    return reject('Floor setting must be hard or soft');
  }
  if (state.pickupMode === 'wet') {
    return reject(MESSAGES.floorWet);
  }
  return action.mode === state.floorMode ? state : { ...state, floorMode: action.mode, message: action.mode === 'hard' ? MESSAGES.floorHard : MESSAGES.floorSoft };
}

/** A boolean flag. Turning airflow or the floor tool on while the machine is open puts it back together first. */
function flag(key, { assemble = false } = {}) {
  return (state, action) => {
    if (!isBool(action.on)) {
      return reject(`${key} must be true or false`);
    }
    if (action.on === state[key]) {
      return state;
    }
    const next = { ...state, [key]: action.on };
    return action.on && assemble && state.opening > 0 ? assembled(next, MESSAGES.assembled) : next;
  };
}

function progress(state, action) {
  if (!Number.isInteger(action.picked) || action.picked < 0 || action.picked > state.total) {
    return reject('Picked markers must be a whole number from 0 to the total');
  }
  if (action.picked === state.picked) {
    return state;
  }
  return { ...state, picked: action.picked, message: action.picked === state.total ? MESSAGES.done : state.message };
}

function pass(state) {
  if (!state.connected || !state.running || state.opening > 0) {
    return reject(MESSAGES.pickupBlocked);
  }
  if (!canPickup(state)) {
    return reject(MESSAGES.faultOnly);
  }
  return { ...state, stroke: false, pass: state.pass + 1 };
}

const HANDLERS = {
  select,
  hover: (state, action) => {
    const id = action.part ?? null;
    if (id !== null && !known(id)) {
      return reject(`Unknown part "${String(id)}"`);
    }
    return id === state.hovered ? state : { ...state, hovered: id };
  },
  'opening/set': setOpening,
  'layers/set': (state, action) => {
    if (!layersOk(action.hidden)) {
      return reject('Layers must be whole numbers from 0 to 3, each once');
    }
    return { ...state, hiddenLayers: [...action.hidden].sort((a, b) => a - b) };
  },
  'layers/toggle': (state, action) => {
    if (!Number.isInteger(action.layer) || action.layer < 0 || action.layer >= LAYER_COUNT) {
      return reject('Unknown layer');
    }
    const hidden = state.hiddenLayers.includes(action.layer) ? state.hiddenLayers.filter((layer) => layer !== action.layer) : [...state.hiddenLayers, action.layer];
    return { ...state, hiddenLayers: hidden.sort((a, b) => a - b) };
  },
  'fault/set': setFault,
  'plug/toggle': togglePlug,
  'power/toggle': togglePower,
  'pickup/set': setPickup,
  'floor/set': setFloor,
  'airflow/set': flag('airflow', { assemble: true }),
  'cutaway/set': flag('cutaway'),
  'labels/set': flag('labels'),
  'autoOrbit/set': flag('autoOrbit'),
  'stroke/set': flag('stroke', { assemble: true }),
  'pickup/progress': progress,
  'pickup/reset': (state) => (state.picked === 0 ? { ...state, epoch: state.epoch + 1 } : resetMarkers(state)),
  'pickup/pass': pass,
  'guide/start': (state, action) => (GUIDE_KINDS.includes(action.kind) ? { ...state, guide: action.kind } : reject('Unknown guide')),
  'guide/end': (state) => (state.guide === null ? state : { ...state, guide: null }),
  'message/set': (state, action) => (typeof action.text === 'string' ? { ...state, message: action.text } : reject('A message must be text')),
  reset: (state) => ({ ...initialJunior429(), epoch: state.epoch + 1, message: MESSAGES.reset }),
};

export function reduceJunior429(state, action) {
  const handler = Object.hasOwn(HANDLERS, action.type) ? HANDLERS[action.type] : null;
  if (!handler) {
    return reject(`Unsupported action "${action.type}"`);
  }
  return handler(state, action);
}
