/**
 * HYPER 2000B: every constant this machine uses. Geometry positions, camera limits, colours, the part-to-layer table, the
 * floor and the key map live here, so the scene, the state and the page read the same numbers.
 * These numbers draw a teaching model. They are not manufacturer dimensions or measured performance.
 */
export const MACHINE_ID = 'hyper-2000b';

/** The page's own wording for the guide tiles over the stage and the line under it (see MachineShell for the tile fields). */
export const LOOK = Object.freeze({
  caption: 'Conceptual geometry · motion slowed',
  tiles: Object.freeze([
    { id: 'inside', title: 'View inside', hint: 'Open it out and point to a part', target: 'inside' },
    { id: 'start', title: 'Start the machine', hint: 'Enable the virtual battery, run the demonstration', target: 'startup', body: true, start: true },
    { id: 'maintenance', title: 'Maintenance checklist', hint: 'Practise this machine’s tasks in 3D', target: 'maintenance', link: 'maintenance' },
  ]),
});

export const LAYER_NAMES = Object.freeze(['Outer shell', 'Filters and sensors', 'Inner parts', 'Base and innermost']);

// Which layer of the staged teardown each part belongs to (0 comes off first, 3 is the base).
export const PART_LAYERS = Object.freeze({
  handle: 0, controls: 0, recovery: 0,
  solution: 1, filter: 1, 'solution-filter': 1, valve: 1,
  vacuum: 2, 'brush-motor': 2, battery: 2, 'recovery-hose': 2, drain: 2,
  body: 3, wheels: 3, brush: 3, squeegee: 3,
});

// Parts that sit inside the shell: they cannot be seen until the machine is opened or the cutaway is on.
export const HIDDEN_PARTS = Object.freeze(['vacuum', 'brush-motor', 'solution-filter', 'valve', 'filter', 'battery']);

// The outer parts that turn see-through in the cutaway.
export const SHELL_PARTS = Object.freeze(['body', 'solution', 'recovery']);

// Where each part rests (base) and how far it travels when fully exploded (offset). Metres of the teaching model.
export const PART_LAYOUT = Object.freeze({
  body: { base: [0, 0.44, 0], offset: [0, 0, 0] },
  solution: { base: [0, 1, 0.06], offset: [0, 0.4, 0.5] },
  recovery: { base: [0, 1.67, -0.05], offset: [0, 1.35, -0.1] },
  handle: { base: [0, 1.65, -1.01], offset: [0, 0.5, -0.6] },
  controls: { base: [0, 1.99, -0.95], offset: [0, 0.9, -0.55] },
  battery: { base: [0, 0.84, -0.4], offset: [-1.05, 0.55, -0.2] },
  brush: { base: [0, 0.24, 0.7], offset: [0, 0.06, 1.05] },
  'brush-motor': { base: [0, 0.53, 0.7], offset: [0, 0.75, 0.9] },
  'solution-filter': { base: [-0.49, 0.54, 0.22], offset: [-0.8, 0.4, 0.5] },
  valve: { base: [-0.33, 0.4, 0.55], offset: [-0.8, 0.25, 0.9] },
  squeegee: { base: [0, 0.19, -1.25], offset: [0, 0.1, -0.9] },
  'recovery-hose': { base: [0, 0, 0], offset: [0.8, 0.3, -0.4] },
  vacuum: { base: [0.3, 1.31, -0.38], offset: [1, 0.65, -0.2] },
  filter: { base: [-0.25, 1.56, -0.36], offset: [-0.7, 1, -0.1] },
  drain: { base: [0, 0, 0], offset: [-0.6, 0.15, -0.6] },
  wheels: { base: [0, 0.25, -0.45], offset: [0, 0, 0] },
});

export const COLORS = Object.freeze({
  steel: '#a7bbc0', dark: '#223c44', copper: '#c27b41', white: '#edf0e8', teal: '#178d8d', amber: '#c98a1a',
  brushDisc: '#c8aa75', bristle: '#49645a', recoveryTank: '#536b71', hose: '#223c44',
  solutionFlow: '#2fa8d8', recoveryFlow: '#8f6f45',
  hover: '#279e8f', selected: '#126b70', fault: '#c98a1a', target: '#b78138',
  freshWater: '#3aa9d6', dirtyWater: '#3f3322',
});

export const CAMERA = Object.freeze({
  pose: { azimuth: -0.6, elevation: 0.32, distance: 7, target: [0, 1.15, 0] },
  minDistance: 3, maxDistance: 16, minElevation: 0.03, maxElevation: 1.3,
  // The machine is stood back from by this much more when it opens, and when it drives across the floor.
  openingFraming: 0.45, travelFraming: 0.3,
  // A tall, narrow stage sees less to the sides: stand back so the whole machine fits.
  wideAspect: 1.25, maxStandBack: 2,
  flyDistance: { min: 2.6, perRadius: 2.2 },
});

// Opening stops, the keys and how far one arrow press opens.
export const OPENING = Object.freeze({ min: 0, max: 100, step: 5, parked: 0.05 });

export const KEYS = Object.freeze({
  open: 'ArrowUp', close: 'ArrowDown', assemble: 'Home', explode: 'End', reset: 'r', parts: 'f',
});

// The floor the machine cleans and how it drives over it.
export const FLOOR = Object.freeze({ width: 4.6, depth: 4.8, pixelsPerMetre: 64, seed: 11, tile: 0.6 });
export const TRAVEL = Object.freeze({
  speed: 0.32, // metres of path per second; slow on purpose
  brushReach: 0.7, brushRadius: 0.54, squeegeeReach: 1.25, squeegeeHalf: 0.94, squeegeeThickness: 0.08,
  follow: 6, park: 2.5, roamEase: 1.5,
});
export const LANES = Object.freeze({ x: [-1.05, -0.35, 0.35, 1.05], end: 0.95, turn: 0.35 });

// Spin speed of the brush and the suction fan for teaching (radians per second). It is not a measured speed.
export const SPIN = Object.freeze({ brush: 3.2, fan: 11 });

// Dashed flow paths (points are in the machine's own space).
export const FLOWS = Object.freeze({
  solution: {
    unit: 'solution', color: COLORS.solutionFlow, count: 14,
    points: [[-0.3, 0.62, 0.3], [-0.49, 0.65, 0.22], [-0.33, 0.4, 0.55], [0, 0.22, 0.8], [0, 0.03, 0.86]],
  },
  recovery: {
    unit: 'suction', color: COLORS.recoveryFlow, count: 16,
    points: [[0, 0.02, -1.27], [0, 0.21, -1.2], [0.55, 0.45, -1.15], [0.6, 1.21, -0.9], [0.38, 1.78, -0.45], [0.15, 1.6, -0.1]],
  },
  speed: 0.18,
});

// How high a lifted brush or squeegee rides above the floor, and how fast it moves.
export const CONTACT = Object.freeze({ brushLift: 0.14, squeegeeLift: 0.11, ease: 8 });

// The water in the two tanks while the machine works: clean solution goes down, dirty water comes up.
export const TANKS = Object.freeze({ solutionFull: 0.78, solutionUsed: 0.65, recoveryBase: 0.05, recoveryGain: 0.2, recoveryShowAbove: 0.06 });

export const TIMING = Object.freeze({ noteMs: 10000, pulse: 4.2 });
