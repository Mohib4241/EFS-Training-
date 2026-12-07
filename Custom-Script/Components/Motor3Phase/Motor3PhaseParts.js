import { labelTexture } from '../Shared/Materials.js';

/**
 * The fourteen parts of the three-phase motor, built from the kit. The motor axis runs along x, so the drive end is on the left
 * and the fan end on the right. Proportions are a teaching model, not a drawing of one real motor. Also builds the things that
 * are not parts: the rotating field pattern, the supply leads and the status lamp.
 */
const TAU = Math.PI * 2;
const around = (count, radius, make) => {
  for (let n = 0; n < count; n += 1) {
    const angle = (n / count) * TAU;
    make(n, angle, Math.sin(angle) * radius, Math.cos(angle) * radius);
  }
};

function nameplate(THREE, frame, brand, createCanvas, plateColor) {
  let map = null;
  try {
    map = labelTexture(THREE, brand, { width: 512, height: 160, font: 'bold 64px sans-serif', background: plateColor, createCanvas });
  } catch {
    map = null; // no 2D canvas (tests, very old browsers): the plate is shown without its lettering
  }
  const material = new THREE.MeshBasicMaterial(map ? { map } : { color: plateColor });
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.25), material);
  plate.position.set(0, 0.13, 0.84);
  frame.add(plate);
  return plate;
}

function buildFrame(THREE, kit, { machine, config, createCanvas }) {
  const { COLORS } = config;
  const frame = kit.group('frame');
  kit.cylinder(frame, 0.78, 1.9, COLORS.body, [0, 0, 0], 'x', { kind: 'lacquer' });
  around(28, 0.79, (_n, angle, y, z) => kit.box(frame, [1.88, 0.08, 0.055], COLORS.body, [0, y, z], { kind: 'lacquer', rotation: [-angle, 0, 0] }));
  return nameplate(THREE, frame, machine.brand ?? '', createCanvas, COLORS.plate);
}

function buildStatorAndWindings(THREE, kit, { config }) {
  const { COLORS } = config;
  const stator = kit.group('stator');
  kit.cylinder(stator, 0.69, 1.76, COLORS.steel, [0, 0, 0], 'x', { open: true, side: THREE.DoubleSide });
  [-0.88, 0.88].forEach((x) => kit.ring(stator, 0.58, 0.085, COLORS.steel, [x, 0, 0]));
  const windings = kit.group('windings');
  const phases = [COLORS.phaseA, COLORS.phaseB, COLORS.phaseC];
  around(6, 0.54, (n, _angle, y, z) => {
    kit.tube(windings, [[-1, y, z], [-0.85, y * 1.17, z * 1.17], [0.85, y * 1.17, z * 1.17], [1, y, z], [0.85, y * 0.92, z * 0.92], [-0.85, y * 0.92, z * 0.92], [-1, y, z]], phases[n % 3], 0.055, { roughness: 0.3 });
  });
}

function buildRotorAndShaft(kit, { config }) {
  const { COLORS } = config;
  const rotor = kit.group('rotor');
  const cage = kit.spin(rotor);
  kit.cylinder(cage, 0.4, 1.7, COLORS.steel);
  around(18, 0.405, (_n, angle, y, z) => kit.box(cage, [1.62, 0.045, 0.055], COLORS.dark, [0, y, z], { rotation: [-angle + 0.08, 0, 0] }));
  [-0.84, 0.84].forEach((x) => kit.ring(cage, 0.37, 0.045, COLORS.steel, [x, 0, 0]));
  // one amber bar shows how far the rotor falls behind the field
  kit.box(cage, [1.7, 0.07, 0.08], COLORS.marker, [0, 0, 0.43], { rotation: [0, 0, 0] });
  const shaft = kit.group('shaft');
  const turning = kit.spin(shaft);
  kit.cylinder(turning, 0.13, 3.45, COLORS.steel);
  kit.box(turning, [0.48, 0.055, 0.065], COLORS.dark, [-1.42, 0.13, 0]);
}

function buildBearings(kit, { config }) {
  const { COLORS } = config;
  ['de-bearing', 'nde-bearing'].forEach((id) => {
    const bearing = kit.group(id);
    kit.ring(bearing, 0.24, 0.085, COLORS.steel);
    kit.ring(kit.spin(bearing), 0.2, 0.04, COLORS.dark);
    around(8, 0.24, (_n, _angle, y, z) => kit.sphere(bearing, 0.044, COLORS.steel, [0, y, z]));
  });
}

function buildEndShields(kit, { config }) {
  const { COLORS } = config;
  const shields = kit.group('endshields');
  const halves = [-1.1, 1.1].map((x) => {
    const half = kit.child(shields, [x, 0, 0]);
    half.userData.homeX = x;
    kit.ring(half, 0.58, 0.13, COLORS.body, [0, 0, 0], 'x', { kind: 'lacquer' });
    around(4, 0.48, (_n, angle, y, z) => kit.box(half, [0.15, 0.15, 0.15], COLORS.body, [0, y, z], { kind: 'lacquer', rotation: [angle + 0.7, 0, 0] }));
    return half;
  });
  return halves;
}

function buildCooling(THREE, kit, { config }) {
  const { COLORS } = config;
  const fan = kit.group('fan');
  const hub = kit.spin(fan);
  kit.cylinder(hub, 0.13, 0.15, COLORS.dark);
  kit.cylinder(hub, 0.24, 0.03, COLORS.dark, [0.04, 0, 0]);
  around(6, 0.33, (_n, angle, y, z) => kit.box(hub, [0.07, 0.3, 0.13], COLORS.steel, [0, y, z], { rotation: [Math.PI / 2 - angle, 0, 0] }));
  const cowl = kit.group('cowl');
  kit.cylinder(cowl, 0.7, 0.38, COLORS.body, [0, 0, 0], 'x', { kind: 'lacquer', open: true, side: THREE.DoubleSide });
  for (let n = 0; n < 7; n += 1) {
    kit.box(cowl, [0.04, 0.035, 1.15 - (n % 2) * 0.1], COLORS.dark, [0.2, (n - 3) * 0.15, 0]);
  }
}

function buildTerminals(THREE, kit, { config }) {
  const { COLORS } = config;
  const terminal = kit.group('terminal-box');
  kit.box(terminal, [0.85, 0.38, 0.7], COLORS.body, [0, 0, 0], { kind: 'lacquer' });
  kit.box(terminal, [0.91, 0.06, 0.76], COLORS.body, [0, 0.22, 0], { kind: 'lacquer' });
  kit.cylinder(terminal, 0.07, 0.12, COLORS.dark, [0, 0, 0.38], 'z');
  const leads = [COLORS.phaseA, COLORS.phaseB, COLORS.phaseC].map((color, n) => {
    const x = (n - 1) * 0.045;
    const lead = kit.tube(terminal, [[x, 0, 0.4], [x, -0.04, 0.7], [x * 3, -0.2, 1], [x * 3, -0.42, 1.2]], COLORS.idle, 0.022, { kind: 'lacquer' });
    lead.material = lead.material.clone(); // each lead changes colour on its own
    return { color, mesh: lead };
  });
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 10), new THREE.MeshBasicMaterial({ color: COLORS.lampOff }));
  lamp.position.set(0.3, 0.3, 0.1);
  terminal.add(lamp);

  const board = kit.group('terminal-board');
  kit.box(board, [0.65, 0.07, 0.47], COLORS.dark);
  for (let x = 0; x < 3; x += 1) {
    [-0.13, 0.13].forEach((z) => kit.cylinder(board, 0.045, 0.13, COLORS.copper, [(x - 1) * 0.21, 0.09, z], 'y'));
    kit.box(board, [0.05, 0.015, 0.27], COLORS.copper, [(x - 1) * 0.21, 0.165, 0]);
  }
  kit.cylinder(kit.group('earth'), 0.055, 0.07, COLORS.earth, [0, 0, 0], 'z');
  return { leads, lamp };
}

function buildFeet(kit, { config }) {
  const { COLORS } = config;
  const feet = kit.group('feet');
  [-0.65, 0.65].forEach((x) => [-0.58, 0.58].forEach((z) => {
    kit.box(feet, [0.5, 0.18, 0.33], COLORS.body, [x, 0, z], { kind: 'lacquer' });
    kit.cylinder(feet, 0.045, 0.2, COLORS.dark, [x, 0, z], 'y');
  }));
}

/**
 * The rotating magnetic field: alternate north and south pole markers in the air gap (as many as the poles input), and an
 * arrow along the field axis. It turns at the synchronous speed; the rotor turns a little slower.
 */
function buildField(THREE, kit, { config }) {
  const { COLORS, MOTION } = config;
  const field = new THREE.Group();
  field.name = 'rotating-field';
  field.position.set(...config.LAYOUT.rotor.at);
  field.visible = false;
  const colors = [COLORS.poleNorth, COLORS.poleSouth];
  const materials = colors.map((color) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8 }));
  const bar = new THREE.BoxGeometry(1.3, 0.07, 0.12);
  const poles = Array.from({ length: MOTION.poleSlots }, (_, n) => {
    const node = new THREE.Mesh(bar, materials[n % 2]);
    field.add(node);
    return node;
  });
  field.add(new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, 0), 0.38, COLORS.field, 0.1, 0.08));
  kit.root.add(field);
  return { field, poles };
}

export function buildParts(THREE, kit, options) {
  const plate = buildFrame(THREE, kit, options);
  buildStatorAndWindings(THREE, kit, options);
  buildRotorAndShaft(kit, options);
  buildBearings(kit, options);
  const endShields = buildEndShields(kit, options);
  buildCooling(THREE, kit, options);
  const { leads, lamp } = buildTerminals(THREE, kit, options);
  buildFeet(kit, options);
  const { field, poles } = buildField(THREE, kit, options);
  return { endShields, leads, lamp, field, poles, plate };
}
