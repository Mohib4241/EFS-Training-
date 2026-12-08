/**
 * Junior 429 constants: camera, colours, layers, stops, keys, durations, the shape of the two working paths and the plain-English
 * messages. No logic and no 3D code here, so the state, the scene and the page all read one set of numbers.
 * Distances are scene units (about one metre per three units). They teach the layout; they are not measured dimensions.
 */
export const MACHINE_ID = 'junior-429';

/** The page's own wording for the guide tiles over the stage and the line under it (see MachineShell for the tile fields). */
export const LOOK = Object.freeze({
  caption: 'Schematic model · not a service drawing',
  tiles: Object.freeze([
    { id: 'inside', title: 'View inside', hint: 'Open it out and point to a part', target: 'inside' },
    { id: 'start', title: 'Start the machine', hint: 'Connect the plug, then switch on', target: 'startup', body: true, start: true },
    { id: 'maintenance', title: 'Maintenance checklist', hint: 'Practise this machine’s tasks in 3D', target: 'maintenance', link: 'maintenance' },
    { id: 'settings', title: 'Settings & facts', hint: 'Wet or dry, floor setting, reset, facts', target: 'settings', body: true },
  ]),
});
export const PICKUP_MODES = Object.freeze(['wet', 'dry']);
export const FLOOR_MODES = Object.freeze(['hard', 'soft']);
export const GUIDE_KINDS = Object.freeze(['machine', 'page', 'guide']);
export const FAULT_IDS = Object.freeze(['clear', 'hose', 'filter', 'full']);

// ---- layers (0 shell, 1 tank and air path, 2 motor and fan, 3 base) ----
export const PART_LAYER = Object.freeze({
  cover: 0, handle: 0, clips: 0, switch: 0,
  tank: 1, collector: 1, filter: 1, float: 1, inlet: 1, hose: 1, wand: 1, tool: 1, cable: 1, plug: 1,
  motor: 2, fan: 2,
  base: 3, wheels: 3,
});
export const LAYER_COUNT = 4;
/** Parts that cannot be seen until the shell is open (or see-through). */
export const INSIDE_PARTS = Object.freeze(['motor', 'fan', 'filter', 'collector', 'float']);
/** Parts that exist in only one pickup mode. */
export const DRY_ONLY = Object.freeze(['filter', 'collector']);
export const WET_ONLY = Object.freeze(['float']);
/** Slider value at which a part of this layer is clear of the shell. */
export const REVEAL_OPENING = Object.freeze([0, 35, 70, 70]);

// ---- teardown ----
export const STEP_OPENING = 10;           // ArrowUp / ArrowDown move the slider by this much
export const KEY_STEP = STEP_OPENING;

// ---- the camera (OrbitCamera pose and limits) ----
export const CAMERA = Object.freeze({
  pose: Object.freeze({ azimuth: 0.62, elevation: 0.34, distance: 7.4, target: Object.freeze([0.45, 1.45, 0.35]) }),
  floorPose: Object.freeze({ azimuth: 0.5, elevation: 0.85, distance: 6.4, target: Object.freeze([1.1, 0.4, 1.1]) }),
  minDistance: 3.6,
  maxDistance: 15,
  minElevation: 0.04,
  maxElevation: 1.42,
  /** While the machine opens the camera backs off and aims higher, so the stacked parts stay in view. */
  framing: Object.freeze({ distance: 0.62, targetY: 1.5 }),
  flyDistance: 4.2,
});

// ---- colours (this machine's blue lacquer) ----
export const COLORS = Object.freeze({
  dark: '#1d3862', edge: '#46618f', cream: '#e1e6ec', teal: '#2b7fb8', white: '#f1f4f8', steel: '#c9d3d6', orange: '#f67a25',
  water: '#4aaed0', dust: '#7a5a3a', bag: '#e8dfc4', floorHard: '#dfe7e3', floorSoft: '#8b9bb3', wall: '#d1dcd7',
  flowAir: '#16aba2', hover: '#249c8f', selected: '#12635d', fault: '#c98a1a',
});

// ---- where each part rests, and where it goes in the exploded view (group origin, scene units) ----
export const LAYOUT = Object.freeze({
  base: { at: [0, 0.22, 0], off: [0, 0, 0] },
  wheels: { at: [0, 0.13, 0], off: [0, -0.01, 0] },
  tank: { at: [0, 0.33, 0], off: [0, 0.2, 0] },
  collector: { at: [0, 1.2, 0], off: [0, 1.25, 0] },
  filter: { at: [0, 1.78, 0], off: [0, 1.57, 0] },
  float: { at: [0, 1.7, 0], off: [0.9, 1.0, 0] },
  clips: { at: [0, 1.78, 0], off: [0, 0.15, 0] },
  inlet: { at: [0.5, 1.5, 0.5], off: [0.17, 0.2, 0.18] },
  hose: { at: [0, 0, 0], off: [0.67, 0.32, 0] },
  wand: { at: [1.42, 1.15, 0.8], off: [1, 0.32, 0.1] },
  tool: { at: [1.28, 0.11, 1.5], off: [1.28, 0, 0.25] },
  fan: { at: [0, 1.84, 0], off: [0, 1.91, 0] },
  motor: { at: [0, 2.0, 0], off: [0, 2.2, 0] },
  cover: { at: [0, 2.0, 0], off: [0, 2.9, 0] },
  handle: { at: [0, 2.34, 0], off: [0, 3.2, 0] },
  switch: { at: [0.36, 2.25, 0.35], off: [0.7, 3.0, 0.25] },
  cable: { at: [0, 0, 0], off: [0, 0, 0] },
  plug: { at: [-2, 0.12, 0.5], off: [0, 0, 0] },
});
export const PLUG = Object.freeze({ away: [-2, 0.12, 0.5], socket: [-2.15, 0.76, -0.33], socketBody: [-2.15, 0.76, -0.48], cableStart: [0, -0.07, -0.63] });

// ---- the working paths (scene coordinates; the hose end follows the floor tool) ----
export const HOSE_POINTS = Object.freeze([
  [0.62, 1.5, 0.62], [0.95, 1.5, 0.95], [1.45, 0.75, 0.7], [1.95, 0.5, -0.05], [2.0, 1.5, -0.25], [1.68, 1.7, 0.15], [1.42, 1.15, 0.75],
]);
/** Liquid or dust: from the tool, up the tube and hose, into the tank (wet) or the bag (dry). */
export const LOAD_PATH = Object.freeze({
  wet: [[1.29, 0.16, 1.53], [1.3, 0.5, 1.14], [1.42, 1.15, 0.75], [1.68, 1.7, 0.15], [2.0, 1.5, -0.25], [1.95, 0.5, -0.05], [1.45, 0.75, 0.7], [0.95, 1.5, 0.95], [0.62, 1.5, 0.62], [0.2, 1.35, 0.3], [0, 1.05, 0.05], [0, 0.7, 0]],
  dry: [[1.29, 0.16, 1.53], [1.3, 0.5, 1.14], [1.42, 1.15, 0.75], [1.68, 1.7, 0.15], [2.0, 1.5, -0.25], [1.95, 0.5, -0.05], [1.45, 0.75, 0.7], [0.95, 1.5, 0.95], [0.62, 1.5, 0.62], [0.22, 1.4, 0.38], [0, 1.2, 0.1], [0, 1.0, 0]],
});
/** The air: the same route to the tank, then on (separated from the liquid) toward the suction head and out. */
export const AIR_PATH = Object.freeze({
  wet: [[1.29, 0.16, 1.53], [1.3, 0.5, 1.14], [1.42, 1.15, 0.75], [1.68, 1.7, 0.15], [2.0, 1.5, -0.25], [1.95, 0.5, -0.05], [1.45, 0.75, 0.7], [0.95, 1.5, 0.95], [0.62, 1.5, 0.62], [0.15, 1.5, 0.25], [0, 1.72, 0], [0, 1.9, 0], [0, 2.1, 0], [0, 2.55, -0.5]],
  dry: [[1.29, 0.16, 1.53], [1.3, 0.5, 1.14], [1.42, 1.15, 0.75], [1.68, 1.7, 0.15], [2.0, 1.5, -0.25], [1.95, 0.5, -0.05], [1.45, 0.75, 0.7], [0.95, 1.5, 0.95], [0.62, 1.5, 0.62], [0.15, 1.35, 0.25], [0, 1.2, 0], [0, 1.6, 0], [0, 1.95, 0], [0, 2.55, -0.5]],
});
/** Air speed as a share of normal for each condition. A full tank closes the air path (0). */
export const AIR_SPEED = Object.freeze({ clear: 1, hose: 0.3, filter: 0.45, full: 0 });

// ---- pickup practice (virtual markers, not measured performance) ----
export const MARKERS = Object.freeze({ count: 40, wetWidth: 1.03, dryWidth: 0.65, depth: 0.3, columns: 5 });
export const SWEEP = Object.freeze({ amplitude: 0.55, rate: 0.9, passSeconds: 1.8 });

// ---- timing and keys ----
export const NOTE_MS = 9000;
export const MAX_NOTES = 3;
export const HOVER_CARD = Object.freeze({ offsetX: 15, offsetY: 16, margin: 10 });
export const ROTOR_SPEED = Object.freeze({ motor: 6, fan: 9 });

// ---- messages (plain, short; none claims a measured result) ----
export const MESSAGES = Object.freeze({
  ready: 'Machine assembled, switched off and unplugged.',
  assembled: 'Machine assembled. Connect the plug to try operation.',
  isolated: 'Model isolated: switched off and unplugged for the opened view.',
  plugOpen: 'Assemble the machine before connecting the plug.',
  plugged: 'Plug connected. The motor is still off.',
  unplugged: 'Switched off and unplugged.',
  powerBlocked: 'Assemble the machine and connect the plug before switching on.',
  runningWet: 'Motor and fan running. The squeegee gathers liquid, the hose carries it to the tank and the separated air goes on to the suction head.',
  runningDry: 'Motor and fan running. The floor tool picks up dust, the hose carries it to the bag and the air passes the dry filter.',
  stopped: 'Motor switched off. The plug is still connected.',
  mode: 'Virtual machine isolated for a configuration change. Confirm the correct fitted media and the wet or dry setup in the exact unit manual.',
  floorWet: 'The floor setting belongs to the dry tool. The wet squeegee has no brush setting.',
  floorHard: 'Hard-floor setting: bristles extended.',
  floorSoft: 'Soft-floor setting: bristles retracted.',
  faultNeedsDry: 'The loaded-filter condition needs the dry setup. Choose Dry pickup first.',
  faultNeedsWet: 'The full-tank float condition needs the wet setup. Choose Wet pickup first.',
  faultAssembled: 'Machine assembled for the airflow lesson. Connect the plug, then switch on.',
  faultOnly: 'Choose Clear air path for the pickup practice. Fault-specific pickup rates are not modelled.',
  switchedMode: 'Setup changed to match the part you chose. The machine is isolated again.',
  pickupBlocked: 'Assemble the machine, connect the plug and switch on before a pickup pass.',
  done: 'All virtual markers collected. Reset the markers to practise again.',
  reset: 'View reset. Machine assembled, switched off and unplugged.',
});

export const TEXT = Object.freeze({
  configWet: 'Wet setup: wide rubber squeegee, float guard and tank. The dry bag and filter are not fitted in this illustration. The exact fitted setup follows the unit manual.',
  configDry: 'Dry setup: combination tool, dry filter and bag. Clean, dry media only.',
  instruction: 'Connect the plug, switch on, then watch the floor tool pick up the virtual markers.',
  instructionWet: 'Assemble, connect and switch on. The squeegee sweeps over the virtual liquid markers. No recovery rate is predicted.',
  instructionFault: 'Choose Clear air path for this pickup exercise. Fault-specific cleaning performance is not modelled.',
  cutawayOn: 'See through the shell',
  cutawayOff: 'Close the shell',
});

export const SAFETY = 'Switch off and unplug before opening the machine or removing a part.';
export const SOURCE_NOTE = 'Conceptual teaching model, not a service drawing. Exact fitted parts and usable collection limits are unverified.';
