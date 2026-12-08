/**
 * Constants of the alternator page: camera, colours, layers, stops, keys, durations and the teaching numbers.
 * Wording that the machine data already has (parts, faults, quiz, equations) is not repeated here.
 */
export const MACHINE_ID = 'alternator';

/** Four poles, and the reference point the open-circuit EMF is quoted against (1500 rpm, 1 pu flux). */
export const POLES = 4;
export const REFERENCE_SPEED_RPM = 1500;
export const REFERENCE_FLUX_PU = 1;

/** Camera pose (azimuth and elevation in radians, distance in scene units) and its limits. */
export const CAMERA = Object.freeze({
  pose: Object.freeze({ azimuth: -0.6, elevation: 0.25, distance: 8.8, target: Object.freeze([0, 1.15, 0]) }),
  minDistance: 3.2,
  maxDistance: 16,
  minElevation: 0.03,
  maxElevation: 1.4,
  /** How much farther the camera stands when the machine is fully exploded. */
  explodeFraming: 0.45,
  focusDistance: 2.6,
});

/** Colours of the teaching model. */
export const COLORS = Object.freeze({
  steel: '#a7bbc0',
  dark: '#223c44',
  copper: '#c27b41',
  board: '#3e7862',
  field: '#189d98',
  led: '#3fab85',
  ledOff: '#6f7f78',
  hover: 0x279e8f,
  selected: 0x126b70,
  target: 0xb78138,
  fault: 0xc98a1a,
  marker: '#db873b',
  guides: 0x0a8f9c,
  flow: '#3de0ff',
  phases: Object.freeze(['#2a9292', '#cf8751', '#6d80b4']),
});

/** Layers 0 to 3: the outer shell comes off first, the rotor and its shaft last. Same table the layer dock uses. */
export const LAYER_PARTS = Object.freeze([
  ['frame', 'cowl', 'terminal-box'],
  ['fan', 'avr', 'coupling'],
  ['stator', 'windings', 'exciter-stator', 'bearing', 'rectifier'],
  ['rotor', 'shaft', 'exciter-rotor'],
]);

export const LAYER_OF = Object.freeze(Object.fromEntries(LAYER_PARTS.flatMap((ids, layer) => ids.map((id) => [id, layer]))));

/** Parts in the outer shell: the transparent cutaway makes these see-through. */
export const SHELL_PARTS = Object.freeze(['frame', 'cowl', 'terminal-box']);

/** Parts that cannot be seen until the shell is open or hidden. */
export const INSIDE_PARTS = Object.freeze(['stator', 'windings', 'rotor', 'avr', 'exciter-rotor', 'rectifier']);

/** The few parts named while the machine is assembled (all of them are visible from outside). */
export const HEADLINE_PARTS = Object.freeze(['frame', 'terminal-box', 'coupling', 'cowl']);

/** Parts that turn with the shaft. */
export const SPINNING_PARTS = Object.freeze(['rotor', 'shaft', 'coupling', 'fan', 'exciter-rotor', 'rectifier']);

/** Where each part sits when assembled (x is along the shaft) and how far it travels when exploded. */
export const PART_LAYOUT = Object.freeze({
  frame: { at: [0, 1.12, 0], offset: [0, 1.7, 0] },
  stator: { at: [0, 1.12, 0], offset: [0, 0.7, 0] },
  windings: { at: [0, 1.12, 0], offset: [0, 1.1, 0.2] },
  rotor: { at: [0, 1.12, 0], offset: [0, 0, 1.55] },
  shaft: { at: [0, 1.12, 0], offset: [-0.6, 0, 1.55] },
  coupling: { at: [-1.5, 1.12, 0], offset: [-1.5, 0, 0] },
  bearing: { at: [1.4, 1.12, 0], offset: [1.8, 0.2, 0] },
  'exciter-stator': { at: [1.1, 1.12, 0], offset: [2, 1.2, 0] },
  'exciter-rotor': { at: [1.12, 1.12, 0], offset: [2, 0, 1] },
  rectifier: { at: [1.45, 1.12, 0], offset: [2.5, 0, 0.8] },
  avr: { at: [0.25, 2.2, 0], offset: [0, 1.4, 1] },
  'terminal-box': { at: [0, 2.22, 0], offset: [0.1, 1.9, -0.4] },
  fan: { at: [-1.2, 1.12, 0], offset: [-1.5, 0, 0] },
  cowl: { at: [1.58, 1.12, 0], offset: [3, 0, 0] },
});

/** Teardown stops shown by the slider (the same four every machine uses). */
export const STOPS = Object.freeze([
  Object.freeze({ label: 'Assembled', value: 0 }),
  Object.freeze({ label: 'Head open', value: 35 }),
  Object.freeze({ label: 'Inside', value: 70 }),
  Object.freeze({ label: 'Exploded', value: 100 }),
]);

export const STEP_PERCENT = 5;

/** The page keys. Arrow keys inside the 3D view rotate it instead (the orbit camera takes them first). */
export const KEYS = Object.freeze({
  open: 'ArrowUp',
  close: 'ArrowDown',
  assemble: 'Home',
  explode: 'End',
  reset: 'r',
  parts: 'f',
  escape: 'Escape',
});

/** Allowed values of the simple on/off view options in the state. */
export const VIEW_OPTIONS = Object.freeze(['cutaway', 'labels', 'guides', 'flow']);

export const GUIDE_KINDS = Object.freeze(['machine', 'page', 'guide']);

/** Seconds, and the slowing of the shaft so the turning can be followed (it is not a speed measurement). */
export const MOTION = Object.freeze({
  spinScale: 0.025,
  flowSpeed: 0.18,
  pulseSpeed: 4.2,
  cutawayOpacity: 0.09,
  noteMs: 9000,
});

/** Chart window: forty milliseconds of the three phases, 90 samples. */
export const TRACE = Object.freeze({ windowMs: 40, samples: 90 });

/** Opening at which a part inside the shell becomes reachable. */
export const REVEAL_OPENING = Object.freeze([0, 35, 70, 70]);

/**
 * The page's own wording for the guide tiles over the stage and the line under it. `section` opens that part of Parts & controls,
 * `link: 'maintenance'` makes the tile a link to this machine's maintenance checklist, `start: true` marks the Start tile (the shell's button).
 */
export const LOOK = Object.freeze({
  caption: 'Conceptual geometry · motion slowed',
  tiles: Object.freeze([
    { id: 'inside', title: 'View inside', hint: 'Open it out and point to a part', target: 'inside' },
    { id: 'start', title: 'Run the alternator', hint: 'Turn the shaft and watch the output', target: 'startup', start: true },
    { id: 'experiment', title: 'Experiment', hint: 'Change one input and see the result', target: 'experiment', section: 'experiment' },
    { id: 'maintenance', title: 'Maintenance', hint: 'Watch the checks, then practise them', target: 'maintenance', link: 'maintenance' },
  ]),
});
