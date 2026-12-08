/**
 * Constants of the multimeter page: camera, colours, layers, positions, stops, keys, durations and the lead geometry.
 * Wording that the machine data already has (parts, faults, quiz, equations) is not repeated here.
 */
export const MACHINE_ID = 'multimeter';

/** Which red-lead jack each function needs. */
export const JACK_FOR = Object.freeze({ V: 'VΩ', A: 'A', 'Ω': 'VΩ' });

/** Camera pose (azimuth and elevation in radians, distance in scene units) and its limits. */
export const CAMERA = Object.freeze({
  pose: Object.freeze({ azimuth: 0.46, elevation: 0.27, distance: 7.6, target: Object.freeze([0.9, 1.15, 0]) }),
  minDistance: 3.2,
  maxDistance: 16,
  minElevation: 0.03,
  maxElevation: 1.4,
  /** How much farther the camera stands when the meter is fully exploded. */
  explodeFraming: 0.35,
  focusDistance: 2.6,
});

/** Colours of the teaching model. */
export const COLORS = Object.freeze({
  steel: '#a7bbc0',
  dark: '#223c44',
  body: '#38464a',
  white: '#e9efec',
  copper: '#c27b41',
  board: '#327768',
  battery: '#496373',
  red: '#be4346',
  black: '#1f2b30',
  amber: '#c9852a',
  socketDark: '#343c43',
  lcd: '#b6c7ad',
  lcdInk: '#203c35',
  lampOn: '#3fab85',
  lampOff: '#6f7f78',
  hover: 0x279e8f,
  selected: 0x126b70,
  target: 0xb78138,
  fault: 0xc98a1a,
  marker: '#db873b',
  guides: 0x0a8f9c,
  flow: '#31c4b2',
});

/** Layers 0 to 3: the shell comes off first, the fuse blocks last. Same table the layer dock uses (Shared/Layers.js). */
export const LAYER_PARTS = Object.freeze([
  ['case', 'body', 'back'],
  ['screen', 'dial', 'terminals', 'leads'],
  ['pcb', 'battery'],
  ['fuses'],
]);

export const LAYER_OF = Object.freeze(Object.fromEntries(LAYER_PARTS.flatMap((ids, layer) => ids.map((id) => [id, layer]))));

/** Parts in the outer shell: the transparent cutaway makes these see-through. */
export const SHELL_PARTS = Object.freeze(['case', 'body', 'back']);

/** Parts that cannot be seen until the shell is open or hidden. */
export const INSIDE_PARTS = Object.freeze(['pcb', 'battery', 'fuses']);

/** The few parts named while the meter is assembled. */
export const HEADLINE_PARTS = Object.freeze(['screen', 'dial', 'terminals', 'case']);

/** Labels that would cover the display or each other are moved sideways by this much (scene units). */
export const LABEL_SHIFT = Object.freeze({
  screen: [1.15, 0.3, 0],
  dial: [1.15, -0.1, 0],
  case: [-1.2, 0.7, 0],
  terminals: [-1, -0.45, 0],
  body: [-1.2, -0.2, 0],
});

/** Where each part sits when assembled and how far it travels when exploded. */
export const PART_LAYOUT = Object.freeze({
  body: { at: [0, 1.43, 0], offset: [-0.8, 0.2, 0] },
  case: { at: [0, 1.43, -0.05], offset: [-1.45, 0, 0] },
  screen: { at: [0, 2.08, 0.23], offset: [0, 1.1, 0.7] },
  dial: { at: [0, 1.28, 0.26], offset: [0, 0.35, 0.9] },
  terminals: { at: [0, 0.42, 0.26], offset: [0, -0.12, 0.75] },
  // The leads start at the sockets, so they travel with them.
  leads: { at: [0, 0, 0], offset: [0, -0.12, 0.75] },
  pcb: { at: [0, 1.45, -0.01], offset: [1.05, 0.1, 0] },
  fuses: { at: [0, 1, -0.03], offset: [1.4, -0.2, 0.25] },
  battery: { at: [0, 0.6, -0.18], offset: [0, -0.1, -1] },
  back: { at: [0, 1.43, -0.24], offset: [0, 0, -1.4] },
});

/** Sockets from left to right as the learner sees them, with the jack each one is. */
export const SOCKETS = Object.freeze([
  { x: -0.48, name: 'A', ring: 'amber' },
  { x: -0.16, name: 'COM', ring: 'socketDark' },
  { x: 0.16, name: 'mA', ring: 'red' },
  { x: 0.48, name: 'VΩ', ring: 'red' },
]);

/** Socket x of the red lead for each jack, and of the common (black) lead. */
export const RED_X = Object.freeze({ 'VΩ': 0.48, A: -0.48 });
export const COM_X = -0.16;

/** The example circuit: a board with a source lamp, a load resistor, three posts and a link that the meter replaces in current mode. */
export const CIRCUIT = Object.freeze({
  at: [2.2, 0.23, 0.2],
  postY: 0.49,
  // Posts, left to right: P1 and P2 hold the resistor between them; P2 and P3 hold the link.
  posts: Object.freeze({ p1: -0.75, p2: 0.15, p3: 0.75 }),
  resistorX: -0.3,
  linkX: 0.45,
});

/** Lead geometry: where the leads start, where they rest unconnected, and where they clip on for each function. */
export const LEADS = Object.freeze({
  socketY: 0.42,
  socketZ: 0.33,
  radius: 0.025,
  parked: Object.freeze({ black: [0.8, 0.12, 1.1], red: [1.2, 0.12, 1.1] }),
  // Voltage and resistance: across the resistor. Current: in place of the link.
  across: Object.freeze({ black: 'p1', red: 'p2' }),
  series: Object.freeze({ black: 'p3', red: 'p2' }),
  /** Where the amber concern marker sits when the leads are the concern. */
  marker: Object.freeze([1.1, 0.15, 1.2]),
  dots: 6,
});

/** Rotation of the function switch (radians about z) for each function. */
export const DIAL_ANGLE = Object.freeze({ V: -0.65, A: 0.65, 'Ω': 1.4 });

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

/** Seconds and rates. */
export const MOTION = Object.freeze({
  flowSpeed: 0.18,
  pulseSpeed: 4.2,
  cutawayOpacity: 0.09,
  noteMs: 9000,
  /** How fast the function switch settles (per second); the switch snaps under reduced motion. */
  dialRate: 10,
});

/** Opening at which a part inside the shell becomes reachable, by layer. */
export const REVEAL_OPENING = Object.freeze([0, 35, 70, 70]);

/** Chart: how many points the reading curve has. */
export const CURVE_POINTS = 25;

/**
 * The page's own wording for the guide tiles over the stage and the line under it. `section` opens that part of Parts & controls,
 * `link: 'maintenance'` makes the tile a link to this machine's maintenance checklist, `start: true` marks the Start tile (the shell's button).
 */
export const LOOK = Object.freeze({
  caption: 'Conceptual geometry · motion slowed',
  tiles: Object.freeze([
    { id: 'inside', title: 'View inside', hint: 'Open it out and point to a part', target: 'inside' },
    { id: 'start', title: 'Start measuring', hint: 'Choose a function and take a reading', target: 'startup', start: true },
    { id: 'experiment', title: 'Experiment', hint: 'Change one input and see the result', target: 'experiment', section: 'experiment' },
    { id: 'maintenance', title: 'Maintenance', hint: 'Watch the checks, then practise them', target: 'maintenance', link: 'maintenance' },
  ]),
});
