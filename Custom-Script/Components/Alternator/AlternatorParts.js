import { COLORS } from './AlternatorConfig.js';

const TAU = Math.PI * 2;

/**
 * The fourteen parts of the brushless alternator as simple solids. A representative teaching model: it is not a drawing of one
 * product. Shaft axis is x. Returns what the scene needs besides the groups: the rotating field and the excitation path.
 */
export function buildParts(kit, { brand, createPlate = null }) {
  const { THREE, color } = kit;
  const {
    group, mesh, box, cyl, ring, pipe, spin, fan,
  } = kit;
  const { steel, dark, copper } = COLORS;

  // Main frame: ribbed barrel and two feet.
  const frame = group('frame');
  cyl(frame, 0.9, 2.4, color);
  for (let n = 0; n < 16; n += 1) {
    const a = (n / 16) * TAU;
    const fin = box(frame, [2.35, 0.1, 0.06], color, [0, Math.sin(a) * 0.91, Math.cos(a) * 0.91]);
    fin.rotation.x = -a;
  }
  [-0.8, 0.8].forEach((x) => box(frame, [0.55, 0.22, 1.6], color, [x, -0.92, 0]));
  const plate = createPlate ? createPlate(brand) : null;
  if (plate) {
    plate.position.set(0, 0.13, 0.97);
    frame.add(plate);
  }

  // Stator core and output windings.
  const stator = group('stator');
  mesh(stator, new THREE.CylinderGeometry(0.8, 0.8, 2.1, 48, 1, true), steel, [0, 0, 0], [0, 0, Math.PI / 2], { side: THREE.DoubleSide });
  const windings = group('windings');
  for (let n = 0; n < 8; n += 1) {
    const a = (n * Math.PI) / 4;
    pipe(windings, [
      [-1.1, Math.sin(a) * 0.67, Math.cos(a) * 0.67],
      [0, Math.sin(a) * 0.73, Math.cos(a) * 0.73],
      [1.1, Math.sin(a) * 0.67, Math.cos(a) * 0.67],
    ], copper, 0.07);
  }

  // Four-pole main rotor and its shaft.
  const rotor = group('rotor');
  const turn = spin(rotor);
  cyl(turn, 0.29, 1.8, steel);
  for (let n = 0; n < 4; n += 1) {
    const a = (n * Math.PI) / 2;
    box(turn, [1.8, 0.22, 0.33], copper, [0, Math.sin(a) * 0.35, Math.cos(a) * 0.35]);
    const pole = box(turn, [1.9, 0.12, 0.37], steel, [0, Math.sin(a) * 0.48, Math.cos(a) * 0.48]);
    pole.rotation.x = -a;
  }
  cyl(spin(group('shaft')), 0.12, 3.6, steel);

  // Drive end: coupling disc and cooling fan.
  const coupling = group('coupling');
  const disc = spin(coupling);
  cyl(disc, 0.65, 0.08, steel);
  for (let n = 0; n < 8; n += 1) {
    cyl(disc, 0.05, 0.11, dark, [0, Math.sin((n * Math.PI) / 4) * 0.5, Math.cos((n * Math.PI) / 4) * 0.5]);
  }
  fan(group('fan'), 0.75);

  // Non-drive end: bearing, exciter, rotating rectifier, air inlet screen.
  ring(group('bearing'), 0.25, 0.09, steel);
  ring(group('exciter-stator'), 0.48, 0.12, copper);
  cyl(spin(group('exciter-rotor')), 0.32, 0.22, steel);
  const rectifier = group('rectifier');
  const bridge = spin(rectifier);
  cyl(bridge, 0.34, 0.045, dark);
  for (let n = 0; n < 6; n += 1) {
    box(bridge, [0.13, 0.08, 0.08], n % 2 ? copper : steel, [0, Math.sin((n * Math.PI) / 3) * 0.25, Math.cos((n * Math.PI) / 3) * 0.25]);
  }
  const cowl = group('cowl');
  cyl(cowl, 0.8, 0.17, color);
  for (let n = 0; n < 7; n += 1) {
    box(cowl, [0.05, 0.035, 1.2], dark, [0.1, (n - 3) * 0.15, 0]);
  }

  // Controls and connections: regulator board and the output terminal box with a "running" lamp.
  const avr = group('avr');
  box(avr, [0.8, 0.09, 0.55], COLORS.board);
  box(avr, [0.25, 0.17, 0.25], dark, [0.12, 0.12, 0]);
  [-0.25, -0.1, 0.05].forEach((x) => cyl(avr, 0.045, 0.11, copper, [x, 0.09, 0.17], 'y'));
  const terminal = group('terminal-box');
  box(terminal, [1.25, 0.5, 0.9], color);
  box(terminal, [1.3, 0.05, 0.95], color, [0, 0.28, 0]);
  const lamp = mesh(terminal, new THREE.SphereGeometry(0.06, 14, 10), COLORS.dark, [0.45, 0.1, 0.46]);
  lamp.castShadow = false;

  // The rotating magnetic field: a ring and an arrow that turn with the shaft. Hidden until "flow" or the cutaway shows it.
  const field = new THREE.Group();
  field.position.set(0, 1.12, 0);
  field.visible = false;
  const fieldRing = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.012, 8, 64), new THREE.MeshBasicMaterial({ color: COLORS.field }));
  fieldRing.rotation.y = Math.PI / 2;
  field.add(fieldRing, new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -0.7, 0), 1.4, COLORS.field, 0.15, 0.12));
  kit.root.add(field);

  return { field, lamp };
}
