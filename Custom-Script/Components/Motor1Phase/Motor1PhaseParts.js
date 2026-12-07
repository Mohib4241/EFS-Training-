import { labelTexture } from '../Shared/Materials.js';

/**
 * The seventeen parts of the single-phase induction motor, drawn from simple solids. The motor lies along the x axis, the
 * shaft end (drive end) on the left. Every part is one group with a rest position and an "opening" offset: the scene moves
 * the group along that offset when the model opens. The shapes are conceptual, not the dimensions of a real product.
 */
const TAU = Math.PI * 2;

function brandPlate(kit, parent, text, config, createCanvas) {
  const { THREE } = kit;
  try {
    const { width, height, background, color, font } = config.BRAND_PLATE;
    const texture = labelTexture(THREE, text, { width, height, background, color, font, createCanvas });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.8 / texture.userData.aspect), new THREE.MeshBasicMaterial({ map: texture }));
    plate.position.set(0, 0.13, 0.84);
    plate.name = 'plate';
    parent.add(plate);
    return plate;
  } catch {
    return null; // no 2D canvas here (tests, old device): the frame simply has no name plate
  }
}

function frameAndCore(kit, machine, config, createCanvas) {
  const { group, cyl, box, ring, pipe, THREE } = kit;
  const { COLORS } = config;
  const body = machine.color;
  const frame = group('frame', [0, 1.05, 0], [0, 1.8, 0]);
  cyl(frame, 0.78, 1.9, 'lacquer', body);
  for (let n = 0; n < 28; n += 1) {
    const a = (n / 28) * TAU;
    box(frame, [1.88, 0.08, 0.055], 'lacquer', body, [0, Math.sin(a) * 0.79, Math.cos(a) * 0.79], [-a, 0, 0]);
  }
  const plate = brandPlate(kit, frame, machine.brand ?? '', config, createCanvas);

  const stator = group('stator', [0, 1.05, 0], [0, 0.6, 0]);
  kit.mesh(stator, new THREE.CylinderGeometry(0.69, 0.69, 1.76, 48, 1, true), 'steel', COLORS.steel, [0, 0, 0], [0, 0, Math.PI / 2], { side: THREE.DoubleSide });
  [-0.88, 0.88].forEach((x) => ring(stator, 0.58, 0.085, 'steel', COLORS.steel, [x, 0, 0]));

  const windings = group('windings', [0, 1.05, 0], [0, 1.05, 0.1]);
  for (let n = 0; n < 6; n += 1) {
    const a = (n / 6) * TAU;
    const y = Math.sin(a) * 0.54;
    const z = Math.cos(a) * 0.54;
    pipe(windings, [[-1, y, z], [-0.85, y * 1.17, z * 1.17], [0.85, y * 1.17, z * 1.17], [1, y, z], [0.85, y * 0.92, z * 0.92], [-0.85, y * 0.92, z * 0.92], [-1, y, z]], 'steel', COLORS.copper, 0.055, { roughness: 0.3 });
  }
  return { plate };
}

function driveTrain(kit, config) {
  const { group, cyl, box, ring, spin, mesh, THREE } = kit;
  const { COLORS } = config;
  const rotor = group('rotor', [0, 1.05, 0], [0, 0, 1.35]);
  const turning = spin(rotor);
  cyl(turning, 0.4, 1.7, 'steel', COLORS.steel);
  for (let n = 0; n < 18; n += 1) {
    const a = (n / 18) * TAU;
    box(turning, [1.62, 0.045, 0.055], 'lacquer', COLORS.dark, [0, Math.sin(a) * 0.405, Math.cos(a) * 0.405], [-a + 0.08, 0, 0]);
  }
  [-0.84, 0.84].forEach((x) => ring(turning, 0.37, 0.045, 'steel', COLORS.steel, [x, 0, 0]));

  const shaft = group('shaft', [0, 1.05, 0], [-0.7, 0, 1.35]);
  const shaftSpin = spin(shaft);
  cyl(shaftSpin, 0.13, 3.45, 'steel', COLORS.steel);
  box(shaftSpin, [0.48, 0.055, 0.065], 'lacquer', COLORS.dark, [-1.42, 0.13, 0]);

  [['de-bearing', -1.02, -1.2], ['nde-bearing', 1.02, 1.4]].forEach(([id, x, lift]) => {
    const bearing = group(id, [x, 1.05, 0], [lift, 0.2, 0]);
    ring(bearing, 0.24, 0.085, 'steel', COLORS.steel);
    ring(bearing, 0.24, 0.028, 'lacquer', COLORS.dark);
    const ball = new THREE.SphereGeometry(0.044, 10, 8);
    for (let n = 0; n < 8; n += 1) {
      mesh(bearing, ball, 'steel', COLORS.steel, [0, Math.sin((n * Math.PI) / 4) * 0.24, Math.cos((n * Math.PI) / 4) * 0.24]);
    }
  });
}

function shellParts(kit, machine, config) {
  const { group, cyl, box, ring, spin, mesh, THREE } = kit;
  const { COLORS, STAGGER } = config;
  const body = machine.color;
  const ends = group('endshields', [0, 1.05, 0], [0, 0, 0]);
  ends.userData.spread = true;
  [-STAGGER.spreadEnd, STAGGER.spreadEnd].forEach((x) => {
    const half = new THREE.Group();
    half.position.x = x;
    half.userData.homeX = x;
    ends.add(half);
    ring(half, 0.58, 0.13, 'lacquer', body);
    for (let n = 0; n < 4; n += 1) {
      const a = (n * Math.PI) / 2 + 0.7;
      box(half, [0.15, 0.15, 0.15], 'lacquer', body, [0, Math.sin(a) * 0.48, Math.cos(a) * 0.48]);
    }
  });

  const cooling = group('fan', [1.4, 1.05, 0], [2.05, 0, 0]);
  const hub = spin(cooling);
  cyl(hub, 0.13, 0.15, 'lacquer', COLORS.dark);
  for (let n = 0; n < 6; n += 1) {
    const a = (n * Math.PI) / 3;
    box(hub, [0.07, 0.3, 0.132], 'steel', COLORS.steel, [0, Math.sin(a) * 0.33, Math.cos(a) * 0.33], [-a + 0.35, 0, 0]);
  }

  const cowl = group('cowl', [1.7, 1.05, 0], [2.7, 0, 0]);
  mesh(cowl, new THREE.CylinderGeometry(0.7, 0.7, 0.38, 32, 1, true), 'lacquer', body, [0, 0, 0], [0, 0, Math.PI / 2], { side: THREE.DoubleSide });
  for (let n = 0; n < 7; n += 1) {
    box(cowl, [0.04, 0.035, 1.15 - (n % 2) * 0.1], 'lacquer', COLORS.dark, [0.2, (n - 3) * 0.15, 0]);
  }

  const terminal = group('terminal-box', [-0.25, 1.98, 0], [-0.45, 1.65, -0.2]);
  box(terminal, [0.85, 0.38, 0.7], 'lacquer', body);
  box(terminal, [0.91, 0.06, 0.76], 'lacquer', body, [0, 0.22, 0]);

  const board = group('terminal-board', [-0.25, 1.98, 0], [0.3, 1.05, 0.9]);
  box(board, [0.65, 0.07, 0.47], 'lacquer', COLORS.dark);
  for (let x = 0; x < 3; x += 1) {
    [-0.13, 0.13].forEach((z) => cyl(board, 0.045, 0.13, 'steel', COLORS.copper, [(x - 1) * 0.21, 0.09, z], 'y', { roughness: 0.3 }));
  }

  const earth = group('earth', [-0.6, 1.78, 0.35], [-1, 1, 0.8]);
  cyl(earth, 0.055, 0.07, 'lacquer', COLORS.earth, [0, 0, 0], 'z');

  const feet = group('feet', [0, 0.18, 0], [0, 0, 0]);
  [-0.65, 0.65].forEach((x) => [-0.58, 0.58].forEach((z) => {
    box(feet, [0.5, 0.18, 0.33], 'lacquer', body, [x, 0, z]);
    cyl(feet, 0.045, 0.2, 'lacquer', COLORS.dark, [x, 0, z], 'y');
  }));
}

/** The starting circuit: the auxiliary winding, the capacitors and the centrifugal switch. */
function startingCircuit(kit, config) {
  const { group, cyl, box, ring, pipe } = kit;
  const { COLORS } = config;
  const aux = group('auxiliary', [0, 1.05, 0], [0, 1.2, -0.75]);
  [Math.PI / 2, Math.PI * 1.5].forEach((a) => {
    pipe(aux, [[-0.98, Math.sin(a) * 0.56, 0], [-0.8, Math.sin(a) * 0.68, 0.2], [0.8, Math.sin(a) * 0.68, 0.2], [0.98, Math.sin(a) * 0.56, 0]], 'steel', COLORS.auxiliary, 0.065, { roughness: 0.3 });
  });
  const caps = group('capacitors', [0.1, 1.15, -0.85], [0.3, 1.4, -1.1]);
  [-0.25, 0.25].forEach((x) => cyl(caps, 0.2, 0.5, 'lacquer', COLORS.white, [x, 0, 0], 'y'));
  const start = group('start-switch', [1.08, 1.05, 0], [1.8, 0.7, 0.6]);
  ring(start, 0.3, 0.03, 'steel', COLORS.copper, [0, 0, 0], 'x', { roughness: 0.3 });
  return [-0.2, 0.2].map((y) => box(start, [0.1, 0.16, 0.08], 'steel', COLORS.steel, [0, y, 0]));
}

/** The rotating-field ring with its arrow, and the amber marker that points at a concern. Neither is a part. */
function helpers(kit, config) {
  const { THREE, root } = kit;
  const { COLORS } = config;
  const field = new THREE.Group();
  field.position.set(0, 1.05, 0);
  const loop = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.012, 8, 64), new THREE.MeshBasicMaterial({ color: COLORS.teal }));
  loop.rotation.y = Math.PI / 2;
  field.add(loop, new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -0.65, 0), 1.3, '#189d98', 0.15, 0.12));
  field.visible = false;
  field.name = 'field';
  root.add(field);

  const marker = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ color: COLORS.marker, depthTest: false, transparent: true, opacity: 0.95 });
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.035, 8, 32), material);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), material);
  [halo, dot].forEach((piece) => { piece.renderOrder = 5; });
  marker.add(halo, dot);
  marker.visible = false;
  marker.name = 'concern-marker';
  root.add(marker);
  return { field, marker };
}

export function buildParts(kit, { machine, config, createCanvas }) {
  const { plate } = frameAndCore(kit, machine, config, createCanvas);
  driveTrain(kit, config);
  shellParts(kit, machine, config);
  const arms = startingCircuit(kit, config);
  const { field, marker } = helpers(kit, config);
  return { plate, arms, field, marker };
}
