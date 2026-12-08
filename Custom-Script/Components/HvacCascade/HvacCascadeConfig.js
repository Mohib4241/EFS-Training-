/**
 * Constants of the HVAC cascade page: camera, colours, layers, stops, keys, durations and the teaching numbers.
 * Wording that the machine data already has (parts, faults, quiz, equations) is not repeated here.
 */
export const MACHINE_ID = 'cascade';

/** Three equal teaching stages of 40 kW each, and the example accumulated run-hours the "hours" sequence sorts by. */
export const UNIT_COUNT = 3;
export const STAGE_KW = 40;
export const RUN_HOURS = Object.freeze([120, 70, 95]);
/** Specific heat of water, kJ/(kg K). */
export const WATER_CP = 4.18;

export const STRATEGIES = Object.freeze(['fixed', 'hours']);

/** Chart: the demand axis, in kW, from zero to the top of the demand slider. */
export const CHART = Object.freeze({ step: 5, max: 150 });

/** Camera pose (azimuth and elevation in radians, distance in scene units) and its limits. The plant is wide, so it stands well back. */
export const CAMERA = Object.freeze({
  pose: Object.freeze({ azimuth: 0.5, elevation: 0.3, distance: 10.8, target: Object.freeze([0.2, 1.05, 0.4]) }),
  minDistance: 3.6,
  maxDistance: 22,
  minElevation: 0.03,
  maxElevation: 1.4,
  /** How much farther the camera stands when the plant is fully exploded. */
  explodeFraming: 0.35,
  focusDistance: 3.4,
});

/** The shadow box of the studio, wide enough for the whole plant. */
export const SHADOW_BOUNDS = Object.freeze({ l: -9, r: 9, t: 9, b: -6 });

/** Colours of the teaching model. */
export const COLORS = Object.freeze({
  steel: '#a7bbc0',
  dark: '#223c44',
  copper: '#c27b41',
  white: '#edf0e8',
  teal: '#178d8d',
  pump: '#388b70',
  hot: '#ce6d55',
  cold: '#527ea5',
  ledOff: '#7c8d86',
  ledOn: '#3fab85',
  ledAway: '#c17b40',
  proved: '#3fab85',
  hover: 0x279e8f,
  selected: 0x126b70,
  target: 0xb78138,
  fault: 0xc98a1a,
  marker: '#db873b',
  guides: 0x0a8f9c,
  flowSupply: '#31c4b2',
  flowLoad: '#eeaf7e',
  flowReturn: '#6aa5d6',
  linkOn: 0x1fb3a2,
  linkIdle: 0x8a9a96,
  linkAway: 0xc98a1a,
});

/** Layers 0 to 3: the heat pumps lift first, the base and the load last. Same table the layer dock uses (Shared/Layers.js). */
export const LAYER_PARTS = Object.freeze([
  ['unit-1', 'unit-2', 'unit-3'],
  ['buffer', 'pumps', 'valves', 'sensors', 'flow-switch'],
  ['headers', 'controls'],
  ['base', 'load'],
]);

export const LAYER_OF = Object.freeze(Object.fromEntries(LAYER_PARTS.flatMap((ids, layer) => ids.map((id) => [id, layer]))));

/** The few parts named while the plant is assembled. */
export const HEADLINE_PARTS = Object.freeze(['unit-1', 'unit-2', 'unit-3', 'buffer', 'controls']);

/** Where each part sits when assembled and how far it travels when exploded. */
export const PART_LAYOUT = Object.freeze({
  base: { at: [0, 0.12, 0], offset: [0, 0, 0] },
  'unit-1': { at: [-1.75, 1.12, -0.45], offset: [-0.35, 0.7, -1] },
  'unit-2': { at: [0, 1.12, -0.45], offset: [0, 0.7, -1] },
  'unit-3': { at: [1.75, 1.12, -0.45], offset: [0.35, 0.7, -1] },
  headers: { at: [0, 0, 0], offset: [0, 0, 1] },
  pumps: { at: [-2.45, 0.62, 0.8], offset: [-0.8, 0.5, 0.9] },
  valves: { at: [0, 0, 0], offset: [0, 0.3, 0.6] },
  buffer: { at: [3, 0.95, 0.2], offset: [0.65, 0.3, 0] },
  sensors: { at: [1.8, 0.85, 0.83], offset: [0, 0.9, 0.7] },
  'flow-switch': { at: [-1, 0.53, 1], offset: [0, 0.5, 1] },
  controls: { at: [-3, 0.98, 0.1], offset: [-0.65, 1, 0.5] },
  load: { at: [2.6, 0.12, 1.85], offset: [0, 0.4, 1] },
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

/** Allowed names of the simple on/off view options in the state. */
export const VIEW_OPTIONS = Object.freeze(['cutaway', 'labels', 'guides', 'flow']);

export const GUIDE_KINDS = Object.freeze(['machine', 'page', 'guide']);

/** Seconds. The fan and pump turning is slowed so it can be followed; it is not an airflow or speed measurement. */
export const MOTION = Object.freeze({
  fanSpeed: 3.2,
  pumpSpeed: 4,
  flowSpeed: 0.12,
  pulseSpeed: 4.2,
  cutawayOpacity: 0.09,
  noteMs: 9000,
});

/**
 * The page's own wording for the guide tiles over the stage and the line under it. `section` opens that part of Parts & controls,
 * `link: 'maintenance'` makes the tile a link to this machine's maintenance checklist, `start: true` marks the Start tile (the shell's button).
 */
export const LOOK = Object.freeze({
  caption: 'Conceptual geometry · motion slowed',
  tiles: Object.freeze([
    { id: 'inside', title: 'View inside', hint: 'Open it out and point to a part', target: 'inside' },
    { id: 'start', title: 'Start the cascade', hint: 'Raise the demand and watch the units stage in', target: 'startup', start: true },
    { id: 'experiment', title: 'Experiment', hint: 'Change one input and see the result', target: 'experiment', section: 'experiment' },
    { id: 'maintenance', title: 'Maintenance', hint: 'Watch the checks, then practise them', target: 'maintenance', link: 'maintenance' },
  ]),
});
