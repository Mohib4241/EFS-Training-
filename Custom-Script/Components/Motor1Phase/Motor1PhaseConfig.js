/**
 * Constants of the single-phase motor lab: camera, colours, the part-to-layer table, stops, keys and wording.
 * Nothing here runs. The numbers are teaching values for a conceptual model, not dimensions of a real product.
 */

/** Which layer (0 to 3) each part sits in. The outer shell comes off first, the rotor and shaft last. */
export const PART_LAYERS = Object.freeze({
  frame: 0, cowl: 0, 'terminal-box': 0, endshields: 0,
  fan: 1, 'terminal-board': 1, earth: 1, capacitors: 1, 'start-switch': 1,
  stator: 2, windings: 2, auxiliary: 2, 'de-bearing': 2, 'nde-bearing': 2,
  rotor: 3, shaft: 3, feet: 3,
});

/** Parts inside the shell: they cannot be seen or reached until the model is opened (or the shell is see-through). */
export const INSIDE_PARTS = Object.freeze(['fan', 'stator', 'windings', 'rotor', 'auxiliary', 'terminal-board']);

/** The shell parts that turn see-through for the cutaway. */
export const SHELL_PARTS = Object.freeze(['frame', 'cowl', 'terminal-box']);

export const CAMERA = Object.freeze({
  pose: Object.freeze({ azimuth: 0.6, elevation: 0.35, distance: 7.5, target: Object.freeze([0, 1.2, 0]) }),
  minDistance: 3.3,
  maxDistance: 13,
  /** The camera backs away by this share of the opening, so the exploded model stays in view. */
  framing: 0.45,
  flyDistance: 5.2,
  bounds: Object.freeze({ l: -7, r: 7, t: 7, b: -5 }),
});

export const COLORS = Object.freeze({
  steel: '#a7bbc0',
  dark: '#223c44',
  copper: '#c27b41',
  white: '#edf0e8',
  teal: '#178d8d',
  earth: '#7ab46d',
  auxiliary: '#c99d58',
  amber: '#f0a030',
  marker: '#e8941a',
});

/** Highlight kinds: colour and glow strength. */
export const HIGHLIGHTS = Object.freeze({
  select: { color: '#3de0ff', intensity: 0.5 },
  hover: { color: '#9fe8f5', intensity: 0.32 },
  fault: { color: '#f0a030', intensity: 0.6 },
  next: { color: '#3fab85', intensity: 0.55 },
});
export const HIGHLIGHT_KINDS = Object.freeze(Object.keys(HIGHLIGHTS));

/** The cutaway: how see-through the shell becomes. */
export const CUTAWAY_OPACITY = 0.09;

/** Displayed rotation is slowed so a learner can follow it; it is not a speed measurement. */
export const SPIN = Object.freeze({ slow: 0.025, idleRate: 1200 });

export const OPENING_STEP = 5;
export const STAGGER = Object.freeze({ spreadEnd: 1.1 });

export const SHORTCUTS = Object.freeze({
  open: 'ArrowUp', close: 'ArrowDown', assemble: 'Home', explode: 'End', reset: 'r', parts: 'f',
});

export const LAYER_COUNT = 4;

/** Wording of this machine. Plain, short English. */
export const TEXT = Object.freeze({
  idle: 'Assembled, disconnected and stopped. Press Start the machine to try it.',
  reset: 'Model reset to its starting conditions.',
  connected: 'Virtual supply connected. The motor is still off.',
  disconnected: 'Virtual supply disconnected.',
  running: 'The motor is running. The rotor turns slower than the field. Shaft rotation is slowed to be easy to follow.',
  stopped: 'The motor is stopped.',
  isolated: 'Virtual supply isolated. Real isolation needs the authorised site procedure.',
  opened: 'Supply isolated while the model is open. Exploded parts teach the assemblies; this is not a repair procedure.',
  revealed: 'The model is open. Exploded parts teach the assemblies; this is not a repair procedure.',
  assembled: 'Model assembled. Connect the virtual supply before running.',
  needAssembly: 'Assemble the model before connecting or starting it.',
  needSupply: 'Connect the virtual supply first.',
  inspectOnly: 'While you inspect, the virtual motor stays isolated. Stop inspecting to run it.',
  inputChanged: 'Input changed. Read the result below.',
  startBlocked: 'The start branch is open: this motor cannot start from rest. A steady slip value does not fix a starting fault.',
  startOpened: 'The start branch is now open, so the running motor is stopped.',
  noChart: 'No steady result while the start branch is open.',
  fallback: '3D is not available on this device. The parts list, calculation, quiz and inspection still work.',
});

export const MODES = Object.freeze(['explore', 'inspect']);
export const GUIDE_KINDS = Object.freeze(['machine', 'page', 'guide']);

export const BRAND_PLATE = Object.freeze({ width: 512, height: 160, background: '#e7eee9', color: '#254b53', font: 'bold 64px sans-serif' });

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
