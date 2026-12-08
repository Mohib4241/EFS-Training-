import { layerOf } from '../Shared/Layers.js';
import { STOPS } from '../Shared/Springs.js';

/**
 * Junior 103 constants: camera, colours, which part sits in which layer, how fast things move and the wording that is not in the
 * machine data. Teaching numbers only: positions and speeds are illustrative, not measured.
 */
export const MACHINE_ID = 'junior-103';
export const WHOLE = 'overview';

// Every part of the machine data (except "overview"), in the order the parts list shows them.
export const PART_IDS = Object.freeze(['cover', 'handle', 'switch', 'motor', 'fan', 'clips', 'filter', 'collector', 'tank', 'inlet', 'hose', 'wand', 'tool', 'cable', 'plug', 'base', 'wheels']);
export const FAULT_IDS = Object.freeze(['clear', 'hose', 'filter']);
export const FLOOR_MODES = Object.freeze(['hard', 'soft']);
export const GUIDE_KINDS = Object.freeze(['machine', 'page', 'guide']);

/**
 * The page's own wording for the guide tiles over the stage and the line under it. `link: 'maintenance'` makes the tile a link to this
 * machine's maintenance checklist; `body: true` gives a tile room for its steps; `start: true` marks the Start tile (the shell's button).
 */
export const LOOK = Object.freeze({
  caption: 'Schematic model · not a service drawing',
  tiles: Object.freeze([
    { id: 'inside', title: 'View inside', hint: 'Open it out and point to a part', target: 'inside' },
    { id: 'start', title: 'Start the machine', hint: 'Connect the plug, then switch on', target: 'startup', body: true, start: true },
    { id: 'maintenance', title: 'Maintenance checklist', hint: 'Practise this machine’s tasks in 3D', target: 'maintenance', link: 'maintenance' },
    { id: 'settings', title: 'Settings & facts', hint: 'Hard or soft floor, reset, supplier links', target: 'settings', body: true },
  ]),
});

export const LAYER_COUNT = 4;
export const SHELL_LAYER = 0;
/** "Show inside" turns these see-through (the outer shell layer and the tank that hides the collector and filter). */
export const SHELL_PARTS = Object.freeze(['cover', 'handle', 'clips', 'switch', 'tank']);
export const partLayer = (id) => layerOf(MACHINE_ID, id);

export const TEARDOWN_STOPS = STOPS;
export const SHORTCUT_STEP = 5;
export const SHORTCUTS = Object.freeze({ open: 'ArrowUp', close: 'ArrowDown', assemble: 'Home', explode: 'End', reset: 'r', parts: 'f', escape: 'Escape' });

export const CAMERA = Object.freeze({
  pose: { azimuth: 0.58, elevation: 0.28, distance: 9, target: [0, 1.25, 0] },
  floorPoint: [0.65, 0.75, 0.7],
  floorDistance: 6.7,
  limits: { minDistance: 3.3, maxDistance: 17, minElevation: 0.04, maxElevation: 1.4 },
  // As the machine opens the camera pulls back a little and lifts, so the lifted parts stay in view.
  framing: { zoom: 0.42, lift: 0.55 },
  autoSpeed: 0.09,
});

export const COLOURS = Object.freeze({
  dark: '#103f47', edge: '#2f6870', cream: '#e7e1c8', teal: '#148e91', white: '#f3f3ea', orange: '#f67a25', steel: '#c9d3d6', matte: '#d1dcd7',
  hover: 0x249c8f, selected: 0x12635d, fault: 0xc98a1a, flow: 0x16aba2, restriction: 0xe0791f, dust: 0x8c6845, paper: 0xd7bd83, dustStream: 0x7a5a3a,
});

export const TOOL = Object.freeze({ strokeRange: 0.55, strokeSpeed: 0.9, passSeconds: 1.8, restZ: 1.5, restX: 1.28, nozzleWidth: 0.65, nozzleDepth: 0.3 });
export const DUST = Object.freeze({ count: 40, refillMs: 3000, suckSeconds: 1.6 });
export const FLOW = Object.freeze({
  dots: 28,
  speed: { clear: 0.16, hose: 0.07, filter: 0.1 },
  keepEvery: { clear: 1, hose: 3, filter: 4 },
});
export const SPIN = Object.freeze({ rotor: 6, blades: 9 });
export const NOTE_MS = 9000;

/** The learner's pre-use walk-round, in order. */
export const OPERATOR_CHECKS = Object.freeze([
  { id: 'isolate', name: 'Switch off and disconnect', text: 'Confirm the machine is off and unplugged before inspection.' },
  { id: 'cable', name: 'Inspect the cable and plug', text: 'Look for visible damage. Remove damaged equipment from use and report it.' },
  { id: 'body', name: 'Check the body, handle and clips', text: 'Check for visible damage and a secure head-to-tank connection.' },
  { id: 'path', name: 'Check the hose and floor tool', text: 'With power isolated, check for visible damage, loose connections or obvious obstructions.' },
  { id: 'filter', name: 'Check the collector and filter', text: 'Follow the correct manual to check the fitted collector/filter and its service condition.' },
  { id: 'wheels', name: 'Check the base and wheels', text: 'Check the base is sound and the wheels move freely.' },
]);

export const MESSAGES = Object.freeze({
  start: 'Assembled, switched off and unplugged. Press Start the machine to see it work.',
  assembled: 'Machine assembled. Connect the plug to try operation.',
  isolated: 'Model isolated: switched off and unplugged for the opened view.',
  needAssembly: 'Assemble the machine before connecting the plug.',
  needPower: 'Assemble the machine and connect the plug before switching on.',
  needAirPath: 'Assemble the machine to show the air path.',
  needStroke: 'Assemble the machine before moving the floor tool.',
  plugged: 'Plug connected. The motor is still off.',
  unplugged: 'Switched off and unplugged.',
  running: 'Motor and fan running. The shell is see-through so you can watch them. The floor tool sweeps and the dust travels up the hose into the bag.',
  stopped: 'Motor switched off. The plug is still connected.',
  hardFloor: 'Hard-floor setting: bristles extended. Fresh dust on the floor. Connect the plug and switch on to pick it up.',
  softFloor: 'Soft-floor setting: bristles retracted. Fresh dust on the floor. Connect the plug and switch on to pick it up.',
  hardFloorPicking: 'Hard-floor setting: bristles extended. The floor tool is picking up the dust.',
  softFloorPicking: 'Soft-floor setting: bristles retracted. The floor tool is picking up the dust.',
  byHand: 'The tool can move by hand. Connect the plug and switch on for dust pickup.',
  faultAssembled: 'Machine assembled for the air-path lesson. Connect the plug, then switch on.',
  noPick: 'Assemble the machine, connect the plug and switch on before a pickup pass.',
  notClear: 'Choose Clear air path for the pickup practice. Fault-specific pickup rates are not modelled.',
  pass: 'The tool is making a full practice pass. Markers are counted, not cleaning efficiency.',
  allPicked: 'All virtual debris markers collected. Reset dust to practise again.',
  reset: 'View reset. Machine assembled, switched off and unplugged.',
});
