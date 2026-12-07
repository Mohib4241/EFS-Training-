import { COLORS, UNIT_COUNT } from './HvacCascadeConfig.js';

const unitX = (n) => (n - 1) * 1.75;

/**
 * The twelve parts of the cascade as simple solids. A representative teaching plant of three equal heat pumps on common headers:
 * it is not a drawing of one product or one schematic.
 *
 * Returns what the scene animates besides the groups:
 *   units[n]     { casing, fan, led }   casing is the see-through shell of a heat pump, fan turns when the unit is requested
 *   impeller     the circulation pump impeller
 *   handles[n]   branch isolation valve handles (in line with the pipe = open, across it = isolated)
 *   paddle, proofLamp   the flow-proof switch
 *   lamps[n]     request lamps on the controller
 *   curves       water paths: supply[n] (one per unit), load (flow to the heating circuit) and back (return)
 */
export function buildParts(kit, { names = {}, createPlate = null }) {
  const {
    THREE, group, box, cyl, ring, pipe, child, fanZ,
  } = kit;
  const {
    steel, dark, copper, white, teal, pump: pumpGreen, hot, cold,
  } = COLORS;
  const curves = { supply: [], load: null, back: null };

  // Plant supports: a low steel frame the pipework and units stand on.
  const base = group('base');
  box(base, [6, 0.22, 2.5], steel);

  // Heat pumps: a casing (the see-through shell) with a grille, a fan, and the parts you see inside when it is ghosted.
  const units = [];
  for (let n = 1; n <= UNIT_COUNT; n += 1) {
    const unit = group(`unit-${n}`);
    const casing = child(unit);
    box(casing, [1.45, 1.8, 0.75], white);
    box(casing, [1.25, 1.22, 0.05], dark, [0, 0.18, 0.41]);
    for (let y = 0; y < 14; y += 1) {
      box(casing, [1.19, 0.025, 0.035], steel, [0, -0.37 + y * 0.08, 0.45]);
    }
    const fan = fanZ(unit, [0, 0.25, 0.49], 0.68);
    ring(unit, 0.55, 0.025, dark, [0, 0.25, 0.52], 'z');
    const led = cyl(unit, 0.05, 0.04, COLORS.ledOff, [0.52, -0.64, 0.42], 'z');
    // Inside: compressor, plate heat exchanger and the refrigerant tubes between them and the coil.
    cyl(unit, 0.2, 0.5, steel, [-0.38, -0.5, -0.12], 'y');
    cyl(unit, 0.06, 0.1, dark, [-0.38, -0.22, -0.12], 'y');
    box(unit, [0.34, 0.55, 0.2], steel, [0.38, -0.45, -0.12]);
    pipe(unit, [[-0.38, -0.25, -0.12], [-0.38, 0.1, -0.2], [0.1, 0.55, -0.22], [0.5, 0.2, -0.22], [0.38, -0.16, -0.12]], copper, 0.025);
    pipe(unit, [[-0.55, 0.62, -0.25], [0.55, 0.62, -0.25], [0.55, 0.5, -0.25], [-0.55, 0.5, -0.25]], copper, 0.02);
    const plate = createPlate ? createPlate(names[`unit-${n}`] ?? `Heat pump ${n}`) : null;
    if (plate) {
      plate.position.set(0, -0.66, 0.405);
      unit.add(plate);
    }
    units.push({ casing, fan, led });
  }

  // Headers: the red flow (hot) and blue return (cold) pipes, the branches to each unit, and the pipes out to the heating circuit.
  const headers = group('headers');
  pipe(headers, [[-2.6, 0.65, 0.85], [2.8, 0.65, 0.85], [3.1, 0.65, 0.2]], hot, 0.065);
  pipe(headers, [[-2.6, 0.35, 1.15], [2.8, 0.35, 1.15], [3.1, 0.35, 0.2]], cold, 0.065);
  for (let n = 1; n <= UNIT_COUNT; n += 1) {
    const x = unitX(n);
    pipe(headers, [[x - 0.22, 0.35, 1.15], [x - 0.22, 0.35, -0.15], [x - 0.22, 0.6, -0.15]], cold, 0.035);
    pipe(headers, [[x + 0.22, 0.65, -0.15], [x + 0.22, 0.65, 0.85]], hot, 0.035);
    curves.supply.push(new THREE.CatmullRomCurve3([[x - 0.22, 0.35, 1.15], [x - 0.22, 0.35, -0.15], [x, 0.65, -0.15], [x + 0.22, 0.65, 0.85]].map((p) => new THREE.Vector3(...p))));
  }
  pipe(headers, [[3, 0.65, 0.2], [3.4, 0.65, 1.85], [2.6, 0.32, 1.85]], hot, 0.065);
  pipe(headers, [[2.2, 0.32, 1.85], [2.2, 0.35, 1.15]], cold, 0.065);
  curves.load = new THREE.CatmullRomCurve3([[-2.5, 0.65, 0.85], [2.8, 0.65, 0.85], [3, 0.65, 0.2], [3.4, 0.65, 1.85], [2.6, 0.32, 1.85]].map((p) => new THREE.Vector3(...p)));
  curves.back = new THREE.CatmullRomCurve3([[2.2, 0.32, 1.85], [2.2, 0.35, 1.15], [-2.5, 0.35, 1.15]].map((p) => new THREE.Vector3(...p)));

  // Circulation pump: a body, a motor head and an impeller that turns while water is being moved.
  const pumps = group('pumps');
  cyl(pumps, 0.22, 0.3, pumpGreen, [0, 0, 0], 'y');
  const impeller = child(pumps);
  box(impeller, [0.3, 0.03, 0.06], steel);
  box(impeller, [0.06, 0.03, 0.3], steel);
  box(pumps, [0.18, 0.25, 0.2], dark, [0, 0.21, 0]);

  // Branch valves: one on each unit's flow pipe. The handle lies along the pipe when the branch is open.
  const valves = group('valves');
  const handles = [];
  for (let n = 1; n <= UNIT_COUNT; n += 1) {
    const x = unitX(n) + 0.22;
    cyl(valves, 0.08, 0.15, copper, [x, 0.65, 0.63], 'z');
    const pivot = child(valves, [x, 0.77, 0.63]);
    box(pivot, [0.22, 0.04, 0.05], dark);
    pivot.rotation.y = Math.PI / 2;
    handles.push(pivot);
  }

  // Buffer vessel with two bands and four connections.
  const buffer = group('buffer');
  cyl(buffer, 0.39, 1.55, white, [0, 0, 0], 'y');
  [-0.6, 0.6].forEach((y) => ring(buffer, 0.38, 0.02, steel, [0, y, 0], 'y'));
  [-0.55, 0.55].forEach((y) => cyl(buffer, 0.05, 0.22, steel, [-0.42, y, 0.05], 'x'));

  // Common temperature sensors.
  const sensors = group('sensors');
  [0, 0.25].forEach((x) => {
    cyl(sensors, 0.06, 0.18, steel, [x, 0, 0], 'y');
    box(sensors, [0.13, 0.12, 0.12], dark, [x, 0.1, 0]);
  });

  // Flow-proof switch: a body, a paddle that the moving water pushes over, and a lamp.
  const proof = group('flow-switch');
  box(proof, [0.18, 0.18, 0.18], teal);
  const paddle = child(proof, [0, -0.09, 0]);
  box(paddle, [0.02, 0.22, 0.12], steel, [0, -0.11, 0]);
  const proofLamp = cyl(proof, 0.045, 0.04, COLORS.ledOff, [0, 0.11, 0], 'y');

  // Controller: a steel cabinet, a small display and one request lamp per unit.
  const controls = group('controls');
  box(controls, [0.5, 0.8, 0.3], steel);
  box(controls, [0.34, 0.22, 0.035], dark, [0, 0.15, 0.18]);
  const lamps = [-0.12, 0, 0.12].map((x) => cyl(controls, 0.04, 0.03, COLORS.ledOff, [x, -0.1, 0.17], 'z'));

  // Building heating circuit: a panel of radiator rods.
  const load = group('load');
  box(load, [1.7, 0.15, 0.5], white);
  for (let n = 0; n < 8; n += 1) {
    cyl(load, 0.03, 0.8, steel, [(n - 3.5) * 0.17, 0.17, 0], 'z');
  }

  return {
    units, impeller, handles, paddle, proofLamp, lamps, curves,
  };
}
