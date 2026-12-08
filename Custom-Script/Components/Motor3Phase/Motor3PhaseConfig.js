/**
 * Motor3Phase config: every constant of this machine in one place (camera, colours, layers, positions, keys, wording of the
 * interlocks). No logic here. The machine data (names, inputs, quiz) comes from Data/Machines/motor-3ph.json.
 */
export const MACHINE_ID = 'motor-3ph';

export const PART_IDS = Object.freeze([
  'frame', 'stator', 'windings', 'rotor', 'shaft', 'de-bearing', 'nde-bearing', 'endshields', 'fan', 'cowl', 'terminal-box', 'terminal-board', 'earth', 'feet',
]);

/** Which of the four teardown layers each part belongs to (0 shell ... 3 innermost). It matches Shared/Layers.js. */
export const PART_LAYERS = Object.freeze({
  frame: 0, cowl: 0, 'terminal-box': 0, endshields: 0,
  fan: 1, 'terminal-board': 1, earth: 1,
  stator: 2, windings: 2, 'de-bearing': 2, 'nde-bearing': 2,
  rotor: 3, shaft: 3, feet: 3,
});
export const LAYER_COUNT = 4;

/** Parts that are inside the shell: they cannot be seen until the head is open (35), the shell is see-through or hidden. */
export const INSIDE_PARTS = Object.freeze(['stator', 'windings', 'rotor', 'terminal-board']);
export const HEAD_OPEN_AT = 35;
/** The shell parts (the outer layer). */
export const SHELL_PARTS = Object.freeze(['frame', 'cowl', 'terminal-box', 'endshields']);
/** What turns see-through in the cutaway: the shell and the stator core, so the coils, rotor and field show. */
export const CUTAWAY_PARTS = Object.freeze([...SHELL_PARTS, 'stator']);
export const CUTAWAY_OPACITY = 0.09;

export const OPENING = Object.freeze({ min: 0, max: 100, assembled: 0, inside: 70, exploded: 100, keyStep: 10 });

export const CAMERA = Object.freeze({
  pose: Object.freeze({ azimuth: -0.6, elevation: 0.25, distance: 7.4, target: Object.freeze([0, 1.15, 0]) }),
  minDistance: 3.3,
  maxDistance: 13,
  minElevation: 0.03,
  maxElevation: 1.45,
  keyStep: 0.12,
  keyZoom: 1.15,
  flyDistance: 5.2,
  flySeconds: 0.6,
});

/**
 * Keeping the whole motor in the picture as it opens: the size it needs (assembled and exploded, in model units), the margin,
 * and how high the camera looks. Until the learner zooms by hand, the camera backs away as the model opens.
 */
export const FIT = Object.freeze({ assembled: { x: 4.6, y: 2.4 }, exploded: { x: 8.6, y: 4.4 }, margin: 1.15, targetY: [1.15, 2.0], seconds: 0.5 });

export const COLORS = Object.freeze({
  body: '#49719a', steel: '#a7bbc0', dark: '#223c44', copper: '#c27b41', plate: '#e7eee9', earth: '#7ab46d',
  phaseA: '#c57542', phaseB: '#aaa955', phaseC: '#527d9e', idle: '#394a52', lampOff: '#7c8d86', lampReady: '#d9a13f', lampOn: '#3fab85',
  poleNorth: '#e0803a', poleSouth: '#2aa6c4', marker: '#e8b13a', field: '#189d98',
});

/** Glow colours of the highlight kinds. The strongest kind that applies to a part wins. */
export const HIGHLIGHT = Object.freeze({
  priority: ['fault', 'select', 'next', 'hover'],
  fault: { color: '#e0903a', intensity: 0.55 },
  select: { color: '#3de0ff', intensity: 0.42 },
  next: { color: '#7fe08c', intensity: 0.4 },
  hover: { color: '#3de0ff', intensity: 0.22 },
});

/** Where each part sits when assembled (group position) and how far its layer moves it when opened. */
export const LAYOUT = Object.freeze({
  frame: { at: [0, 1.05, 0], offset: [0, 1.8, 0] },
  stator: { at: [0, 1.05, 0], offset: [0, 0.6, 0] },
  windings: { at: [0, 1.05, 0], offset: [0, 1.05, 0.1] },
  rotor: { at: [0, 1.05, 0], offset: [0, 0, 1.35] },
  shaft: { at: [0, 1.05, 0], offset: [-0.7, 0, 1.35] },
  'de-bearing': { at: [-1.02, 1.05, 0], offset: [-1.2, 0.2, 0] },
  'nde-bearing': { at: [1.02, 1.05, 0], offset: [1.4, 0.2, 0] },
  endshields: { at: [0, 1.05, 0], offset: [0, 0, 0] },
  fan: { at: [1.4, 1.05, 0], offset: [2.05, 0, 0] },
  cowl: { at: [1.7, 1.05, 0], offset: [2.7, 0, 0] },
  'terminal-box': { at: [-0.25, 1.98, 0], offset: [-0.45, 1.65, -0.2] },
  'terminal-board': { at: [-0.25, 1.98, 0], offset: [0.3, 1.05, 0.9] },
  earth: { at: [-0.6, 1.78, 0.35], offset: [-1, 1, 0.8] },
  feet: { at: [0, 0.18, 0], offset: [0, 0, 0] },
});
/** How far each end shield moves outward along the shaft when exploded. */
export const END_SHIELD_SPREAD = 0.9;

/** Where a name label sits, in the part's own space. */
export const LABEL_ANCHORS = Object.freeze({
  frame: [0.45, 0.8, 0], stator: [-0.6, 0.7, 0], windings: [0.5, 0.2, 0.6], rotor: [0.2, 0.2, 0.42], shaft: [-1.5, 0.14, 0],
  'de-bearing': [0, 0.26, 0.1], 'nde-bearing': [0, 0.26, 0.1], endshields: [-1.1, 0.62, 0], fan: [0, 0.62, 0.2], cowl: [0.15, 0.72, 0],
  'terminal-box': [0, 0.25, 0.3], 'terminal-board': [0, 0.14, 0.3], earth: [0, 0.08, 0.05], feet: [0.65, -0.1, 0.62],
});

/** Shown turning is slowed to this share of the real speed, so 1500 rpm turns less than once a second on screen. */
export const MOTION = Object.freeze({ visualScale: 0.025, poleSlots: 8 });

export const KEYS = Object.freeze({ step: OPENING.keyStep });

export const DURATIONS = Object.freeze({ noteMs: 10000, noteMax: 3 });

export const SECTIONS = Object.freeze([
  { id: 'parts', title: 'Parts', open: true },
  { id: 'experiment', title: 'Experiment', open: false },
  { id: 'faults', title: 'Fault finder', open: false },
  { id: 'inspect', title: 'Inspect', open: false },
  { id: 'quiz', title: 'Quiz', open: false },
]);

export const MESSAGES = Object.freeze({
  opened: 'Opening the model switches the virtual supply off and stops the motor.',
  assembleFirst: 'Assemble the model first. Use Home or the slider.',
  connectFirst: 'Connect the virtual supply first.',
  tripped: 'The phase-loss protection tripped, so the motor stopped.',
  inhibited: 'The virtual phase-loss protection has tripped. No fault current or coast-down is predicted.',
  inspecting: 'Finish or close the inspection before you connect or start the motor.',
  connected: 'Virtual supply connected. The motor is still off.',
  disconnected: 'Virtual supply disconnected.',
  started: 'Running. Shaft turning is slowed down so you can follow it.',
  stopped: 'Motor stopped.',
  inputChanged: 'Teaching input changed. Read the result below.',
  inputsReset: 'Inputs are back to the documented example.',
  inspectionStarted: 'Inspection started. The motor is isolated. This is not a real isolation procedure.',
  none: '',
});

/**
 * The page's own wording for the guide tiles over the stage and the line under it. `section` opens that part of Parts & controls,
 * `link: 'maintenance'` makes the tile a link to this machine's maintenance checklist, `start: true` marks the Start tile (the shell's button).
 */
export const LOOK = Object.freeze({
  caption: 'Conceptual geometry · motion slowed',
  tiles: Object.freeze([
    { id: 'inside', title: 'View inside', hint: 'Open it out and point to a part', target: 'inside' },
    { id: 'start', title: 'Start the machine', hint: 'Connect the supply, then start the motor', target: 'startup', start: true },
    { id: 'experiment', title: 'Experiment', hint: 'Change one input and see the result', target: 'experiment', section: 'experiment' },
    { id: 'maintenance', title: 'Maintenance', hint: 'Watch the checks, then practise them', target: 'maintenance', link: 'maintenance' },
  ]),
});
