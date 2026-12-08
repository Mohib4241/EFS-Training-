/**
 * Constants of the insulation tester lab: camera, colours, the part-to-layer table, stops, keys, the authored discharge
 * numbers and the wording. Nothing here runs. The numbers are teaching values for a conceptual model, not the internal
 * values or dimensions of a real product.
 */

/** Which layer (0 to 3) each part sits in. The case and rear cover come off first, the discharge block last. */
export const PART_LAYERS = Object.freeze({
  case: 0, back: 0,
  screen: 1, dial: 1, 'test-key': 1, terminals: 1, leads: 1,
  pcb: 2, battery: 2,
  discharge: 3,
});

/** Parts inside the case: they cannot be seen or reached until the model is opened (or the case is see-through). */
export const INSIDE_PARTS = Object.freeze(['pcb', 'battery', 'discharge']);

/** The parts that turn see-through for the cutaway. */
export const SHELL_PARTS = Object.freeze(['case', 'back']);

export const CAMERA = Object.freeze({
  pose: Object.freeze({ azimuth: 0.5, elevation: 0.28, distance: 7.6, target: Object.freeze([1.15, 1.25, 0]) }),
  minDistance: 3.3,
  maxDistance: 13,
  /** The camera backs away by this share of the opening, so the exploded model stays in view. */
  framing: 0.5,
  bounds: Object.freeze({ l: -7, r: 7, t: 7, b: -5 }),
});

export const COLORS = Object.freeze({
  steel: '#a7bbc0',
  dark: '#2a3236',
  copper: '#c27b41',
  white: '#edf0e8',
  board: '#327768',
  battery: '#496373',
  lead: '#be4346',
  leadBlack: '#2b3135',
  item: '#a4b6c5',
  lcd: '#c9dcc2',
  lcdInk: '#1f3a2c',
  flow: '#31c4b2',
  amber: '#f0a030',
  safe: '#3fab85',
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

/** The cutaway: how see-through the case becomes. */
export const CUTAWAY_OPACITY = 0.09;

/**
 * The authored discharge example: 1 megohm and 1 microfarad give a time constant of 1 second. The stored voltage is
 * shown as zero below `threshold` volts to end the exercise. This is not a real safe-voltage criterion.
 */
export const DISCHARGE = Object.freeze({
  resistance: 1e6,
  capacitance: 1e-6,
  tau: 1,
  threshold: 0.1,
  /** Longest simulation step one tick may take (seconds). */
  maxStep: 1,
  chartSeconds: 8,
});

/** The dial turns to one of these angles (radians) for the five fixed test voltages, in the order of the data. */
export const DIAL = Object.freeze({ min: -1.7, max: 1.7 });

/** How far the Test control moves in when it is pressed, and how fast things settle (per second). */
export const KEY_TRAVEL = 0.045;
export const EASE = 14;

export const OPENING_STEP = 5;
export const LAYER_COUNT = 4;

export const SHORTCUTS = Object.freeze({
  open: 'ArrowUp', close: 'ArrowDown', assemble: 'Home', explode: 'End', reset: 'r', parts: 'f',
});

export const MODES = Object.freeze(['explore', 'inspect']);
export const GUIDE_KINDS = Object.freeze(['machine', 'page', 'guide']);
export const VIEW_KEYS = Object.freeze(['xray', 'flow', 'labels', 'autoRotate']);
export const PHASES = Object.freeze(['idle', 'testing', 'discharging']);

export const BRAND_PLATE = Object.freeze({ width: 512, height: 160, background: '#f0e6e3', color: '#8a1f27', font: 'bold 72px sans-serif' });
export const DISPLAY = Object.freeze({ width: 512, height: 224 });

/** Wording of this machine. Plain, short English. */
export const TEXT = Object.freeze({
  idle: 'Leads parked and the item not yet proved dead. Isolate the item first, then connect the leads.',
  reset: 'Model reset to its starting conditions.',
  needIsolation: 'Isolate the item and prove it dead first. A test may not run on a live circuit.',
  needLeads: 'Connect the virtual leads first.',
  needAssembly: 'Assemble the model before connecting the leads or running a test.',
  testBusy: 'A test is running. End it and wait for the stored voltage to discharge first.',
  dischargeBusy: 'The stored voltage is still discharging. Keep the leads connected until it reaches zero.',
  openBusy: 'End the test and wait for the stored voltage to discharge before opening the model.',
  inputsBusy: 'End the test and wait for the discharge before changing the settings.',
  leadsOn: 'Disconnect the leads before you take the item out of isolation.',
  leadsOnReset: 'Disconnect the leads before you reset the settings.',
  inspectOnly: 'While you inspect, the virtual tester stays idle. Stop inspecting to run a test.',
  inspectBusy: 'Wait for the stored voltage to discharge before you inspect.',
  isolated: 'Item isolated and proved dead in the model. Real isolation needs the authorised site procedure.',
  notIsolated: 'Item no longer marked as isolated.',
  connected: 'Virtual leads connected. The test is still off.',
  disconnected: 'Virtual leads disconnected.',
  testing: 'Virtual test running. End the test to watch the separate, illustrative discharge.',
  discharging: 'Test ended. The illustrative stored voltage is discharging. Keep the leads connected.',
  finished: 'Illustrative discharge finished. This display threshold is not a real safety criterion.',
  opened: 'Leads removed while the model is open. Exploded parts teach the assemblies; this is not a repair procedure.',
  revealed: 'The model is open. Exploded parts teach the assemblies; this is not a repair procedure.',
  assembled: 'Model assembled. Isolate the item and connect the leads before running.',
  inputChanged: 'Setting changed. Read the result below.',
  disconnectedIdle: 'Virtual leads disconnected. Real isolation needs the authorised procedure.',
  fallback: '3D is not available on this device. The parts list, calculation, quiz and inspection still work.',
});

/**
 * The page's own wording for the guide tiles over the stage and the line under it. `section` opens that part of Parts & controls,
 * `link: 'maintenance'` makes the tile a link to this machine's maintenance checklist, `start: true` marks the Start tile (the shell's button).
 */
export const LOOK = Object.freeze({
  caption: 'Conceptual geometry · motion slowed',
  tiles: Object.freeze([
    { id: 'inside', title: 'View inside', hint: 'Open it out and point to a part', target: 'inside' },
    { id: 'start', title: 'Run virtual test', hint: 'Connect the leads, then run the test', target: 'startup', start: true },
    { id: 'experiment', title: 'Experiment', hint: 'Change one input and see the result', target: 'experiment', section: 'experiment' },
    { id: 'maintenance', title: 'Maintenance', hint: 'Watch the checks, then practise them', target: 'maintenance', link: 'maintenance' },
  ]),
});
