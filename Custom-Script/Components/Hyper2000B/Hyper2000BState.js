import { reject } from '../Shared/Store.js';
import { revealOpening } from '../Shared/Springs.js';
import { isFiniteNumber } from '../../Utils/Validation.js';
import { HIDDEN_PARTS, LAYER_NAMES, OPENING, PART_LAYERS } from './Hyper2000BConfig.js';

/**
 * The one authoritative state of the HYPER 2000B page, and the pure rules that change it.
 *
 * Rules a learner can notice:
 *  - Power needs the machine assembled: opening it (even a little) isolates the virtual battery and stops it.
 *  - The machine runs only when the virtual battery is enabled. "Connected" is not "running".
 *  - Brush, solution and suction are three separate jobs. Each has a switch.
 *  - A lifted brush shuts the solution valve and cannot scrub. A lifted squeegee leaves the dirty water on the floor.
 *  - Choosing a part that is inside the shell opens the machine to show it (or shows the cutaway while it runs).
 * Nothing here predicts cleaning coverage, water use, runtime or battery charge.
 */
export const FUNCTION_KEYS = Object.freeze(['solution', 'brush', 'suction']);
export const CONTACT_PARTS = Object.freeze(['brush', 'squeegee']);

export const createInitialState = () => ({
  selected: null,
  opening: 0,
  hiddenLayers: [],
  seeInside: false,
  fault: null,
  labels: false,
  flow: false,
  autoOrbit: false,
  connected: false,
  running: false,
  functions: { solution: true, brush: true, suction: true },
  brushDown: true,
  squeegeeDown: true,
});

const isBoolean = (value) => typeof value === 'boolean';
const layerOfPart = (id) => PART_LAYERS[id] ?? 0;
const isInside = (id) => HIDDEN_PARTS.includes(id);

/** What the machine is doing right now, worked out from the state. Used by the scene, the panel and the words under the machine. */
export function operatingResult(state) {
  const { running, connected, functions, brushDown, squeegeeDown } = state;
  const scrubbing = running && functions.brush && brushDown;
  const wetting = running && functions.solution && brushDown;
  const recovering = running && functions.suction && squeegeeDown;
  let explanation;
  if (!running) {
    explanation = connected ? 'The virtual battery is on and the machine is stopped. Run the parked demonstration.' : 'Enable virtual battery power, then run the parked demonstration.';
  } else if (!functions.suction) {
    explanation = 'Suction is off: brush agitation alone does not recover the dirty liquid.';
  } else if (!functions.brush) {
    explanation = 'Brush is off: the recovery path can work, but mechanical agitation is absent.';
  } else if (!functions.solution) {
    explanation = 'Solution is off: no cleaning liquid is being fed in this illustration.';
  } else if (!brushDown) {
    explanation = 'The brush is lifted off the floor: it cannot scrub, and the solution valve stays shut.';
  } else if (!squeegeeDown) {
    explanation = 'The squeegee is lifted: suction has nothing to recover and the dirty water stays on the floor.';
  } else {
    explanation = 'Solution reaches the brush; the brush agitates soil; the rear squeegee and suction recover dirty liquid into a separate tank. No measured cleaning result is predicted.';
  }
  return {
    scrubbing, wetting, recovering, travelling: running,
    flows: { solution: wetting, recovery: recovering },
    status: running ? 'Running' : connected ? 'Battery on · stopped' : 'Battery isolated',
    explanation,
  };
}

/** A short sentence about what a change did, for the line under the machine. Empty when nothing worth saying. */
export function feedbackFor(previous, next) {
  if (previous === next) {
    return '';
  }
  if (previous.running && !next.running && next.opening > previous.opening) {
    return 'Opened for the schematic view: the virtual machine is isolated and stopped.';
  }
  if (next.opening !== previous.opening) {
    return next.opening === 0 ? 'Machine assembled.' : `Opening ${Math.round(next.opening)}%.`;
  }
  if (next.running !== previous.running) {
    return next.running ? 'Demonstration running. Brush, solution and suction follow your switches.' : 'Demonstration stopped.';
  }
  if (next.connected !== previous.connected) {
    return next.connected ? 'Virtual battery enabled. The machine remains stopped.' : 'Virtual battery isolated.';
  }
  if (next.fault !== previous.fault) {
    return next.fault ? 'Fault chosen. The parts to check are marked.' : 'Fault cleared.';
  }
  const changed = FUNCTION_KEYS.find((key) => next.functions[key] !== previous.functions[key]);
  if (changed) {
    return 'Brush, solution and suction are separate jobs. Compare what each one does.';
  }
  if (next.brushDown !== previous.brushDown) {
    return next.brushDown ? 'Brush lowered onto the floor.' : 'Brush lifted. It stops scrubbing and the solution valve shuts.';
  }
  if (next.squeegeeDown !== previous.squeegeeDown) {
    return next.squeegeeDown ? 'Squeegee lowered onto the floor.' : 'Squeegee lifted. Dirty water stays on the floor.';
  }
  return '';
}

/**
 * Builds the reducer for one machine. `machine` is the MachineDto: its part and fault ids are the only ones accepted.
 * Every action is checked; a bad one returns reject(reason) and the state stays exactly as it was.
 */
export function createReducer(machine) {
  const partIds = new Set(machine.parts.map((part) => part.id));
  const faults = new Map(machine.faults.map((fault) => [fault.id, fault]));

  const isolated = (state) => ({ ...state, connected: false, running: false });
  const withOpening = (state, value) => (value > 0 ? { ...isolated(state), opening: value } : { ...state, opening: value });

  return function reduceHyper2000B(state, action) {
    switch (action.type) {
      case 'reset':
        return createInitialState();

      case 'select': {
        const id = action.id === 'overview' ? null : action.id;
        if (id !== null && !partIds.has(id)) {
          return reject(`Unknown part "${String(action.id)}"`);
        }
        if (id === null || !isInside(id)) {
          return { ...state, selected: id };
        }
        // A part inside the shell: show it. A running machine cannot be opened, so it turns see-through instead.
        if (state.running) {
          return { ...state, selected: id, seeInside: true };
        }
        const wanted = Math.max(state.opening, revealOpening(layerOfPart(id)));
        return { ...withOpening(state, wanted), selected: id, seeInside: true };
      }

      case 'open': {
        if (!isFiniteNumber(action.value) || action.value < OPENING.min || action.value > OPENING.max) {
          return reject('Opening must be a number from 0 to 100');
        }
        return action.value === state.opening ? state : withOpening(state, action.value);
      }

      case 'layers': {
        const list = action.hidden;
        if (!Array.isArray(list) || !list.every((layer) => Number.isInteger(layer) && layer >= 0 && layer < LAYER_NAMES.length)) {
          return reject('Unknown layer');
        }
        const hidden = [...new Set(list)].sort((a, b) => a - b);
        return hidden.join() === state.hiddenLayers.join() ? state : { ...state, hiddenLayers: hidden };
      }

      case 'inside':
      case 'labels':
      case 'flow':
      case 'autoOrbit': {
        const key = action.type === 'inside' ? 'seeInside' : action.type;
        const value = action.value === undefined ? !state[key] : action.value;
        if (!isBoolean(value)) {
          return reject('That switch is on or off');
        }
        return value === state[key] ? state : { ...state, [key]: value };
      }

      case 'fault': {
        if (action.id !== null && !faults.has(action.id)) {
          return reject(`Unknown fault "${String(action.id)}"`);
        }
        if (action.id === null) {
          return { ...state, fault: null };
        }
        // A fault that points inside the shell turns the cutaway on, so the marked part can be seen.
        const inside = faults.get(action.id).parts.some(isInside);
        return { ...state, fault: action.id, seeInside: state.seeInside || (inside && state.opening === 0) };
      }

      case 'isolate':
        return state.connected || state.running ? isolated(state) : state;

      case 'connect': {
        const value = action.value === undefined ? !state.connected : action.value;
        if (!isBoolean(value)) {
          return reject('Battery is on or off');
        }
        if (value && state.opening > 0) {
          return reject('Assemble the model before enabling virtual battery power.');
        }
        return value === state.connected ? state : { ...state, connected: value, running: false };
      }

      case 'run': {
        const value = action.value === undefined ? !state.running : action.value;
        if (!isBoolean(value)) {
          return reject('Running is on or off');
        }
        if (value && (!state.connected || state.opening > 0)) {
          return reject('Assemble the machine and enable virtual battery power first.');
        }
        return value === state.running ? state : { ...state, running: value };
      }

      case 'function': {
        if (!FUNCTION_KEYS.includes(action.key) || !isBoolean(action.value)) {
          return reject('Brush, solution and suction are the only switches, and each is on or off');
        }
        return state.functions[action.key] === action.value ? state : { ...state, functions: { ...state.functions, [action.key]: action.value } };
      }

      case 'contact': {
        if (!CONTACT_PARTS.includes(action.part) || !isBoolean(action.down)) {
          return reject('Only the brush and the squeegee touch the floor, and each is down or up');
        }
        const key = action.part === 'brush' ? 'brushDown' : 'squeegeeDown';
        return state[key] === action.down ? state : { ...state, [key]: action.down };
      }

      default:
        return reject(`Unknown action "${String(action.type)}"`);
    }
  };
}
