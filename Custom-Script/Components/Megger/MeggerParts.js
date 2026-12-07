import { labelTexture } from '../Shared/Materials.js';
import { createDisplay } from './MeggerDisplay.js';

/**
 * The instrument itself: case, rear cover, display, selector, test control, terminals, source and measurement board, discharge
 * block and battery, drawn from simple solids. The tester stands upright and faces the viewer (+z). Every part is one group
 * with a rest position and an "opening" offset: the scene moves the group along that offset when the model opens. The shapes
 * are conceptual, not the dimensions of a real product, and the circuit is a generic block diagram.
 */
/** A name plate: a flat plane with the text drawn on it. Where there is no 2D canvas the instrument simply has no plate. */
export function namePlate(kit, parent, text, { config, createCanvas, width, position }) {
  const { THREE } = kit;
  try {
    const { width: w, height: h, background, color, font } = config.BRAND_PLATE;
    const texture = labelTexture(THREE, text, { width: w, height: h, background, color, font, createCanvas });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(width, width / texture.userData.aspect), new THREE.MeshBasicMaterial({ map: texture }));
    plate.position.set(...position);
    plate.name = 'plate';
    parent.add(plate);
    return plate;
  } catch {
    return null;
  }
}

function enclosure(kit, machine, config, createCanvas) {
  const { group, box } = kit;
  const { COLORS } = config;
  const shell = group('case', [0, 1.43, 0], [-1.6, 0.2, 0]);
  box(shell, [1.45, 2.58, 0.4], 'lacquer', machine.color);
  box(shell, [1.27, 2.4, 0.02], 'lacquer', '#d8dcd6', [0, 0, 0.205]);
  [-1, 1].forEach((sx) => [-1, 1].forEach((sy) => box(shell, [0.22, 0.22, 0.46], 'rubber', COLORS.dark, [sx * 0.67, sy * 1.2, 0])));
  const plate = namePlate(kit, shell, machine.brand ?? '', { config, createCanvas, width: 0.55, position: [-0.38, -0.59, 0.217] });

  const back = group('back', [0, 1.43, -0.24], [0, 0, -1.4]);
  box(back, [1.45, 2.58, 0.12], 'lacquer', COLORS.dark);
  box(back, [0.55, 0.9, 0.07], 'lacquer', COLORS.dark, [0, -0.5, -0.08]);
  return { plate };
}

/** The screen. The reading is drawn on a canvas by the scene; the glass sits behind it. */
function screen(kit, config, createCanvas) {
  const { group, box } = kit;
  const part = group('screen', [0, 2.08, 0.23], [0, 1.1, 0.7]);
  box(part, [1.16, 0.67, 0.07], 'glass', config.COLORS.dark);
  const display = createDisplay(kit.THREE, { colors: config.COLORS, createCanvas });
  display.mesh.position.z = 0.041;
  display.mesh.userData.part = 'screen';
  part.add(display.mesh);
  kit.meshes.push(display.mesh);
  return display;
}

/** The selector. Its pointer turns to one of five marked positions for the five test voltages. */
function selector(kit, config, steps) {
  const { THREE, group, cyl, box } = kit;
  const { COLORS, DIAL } = config;
  const part = group('dial', [0, 1.28, 0.26], [0, 0.35, 0.9]);
  const turning = new THREE.Group();
  part.add(turning);
  cyl(turning, 0.35, 0.1, 'rubber', COLORS.dark, [0, 0, 0], 'z');
  box(turning, [0.065, 0.26, 0.05], 'lacquer', COLORS.white, [0, 0.16, 0.07]);
  for (let n = 0; n < steps; n += 1) {
    const angle = steps === 1 ? 0 : DIAL.min + ((DIAL.max - DIAL.min) * n) / (steps - 1);
    box(part, [0.03, 0.09, 0.02], 'lacquer', COLORS.white, [Math.sin(angle) * 0.46, Math.cos(angle) * 0.46, 0], [0, 0, -angle]);
  }
  return turning;
}

function controls(kit, config) {
  const { THREE, group, cyl, ring } = kit;
  const { COLORS } = config;
  const key = group('test-key', [0.4, 0.84, 0.25], [0.8, 0.2, 0.6]);
  ring(key, 0.16, 0.03, 'rubber', COLORS.dark, [0, 0, 0], 'z');
  const plunger = new THREE.Group();
  key.add(plunger);
  cyl(plunger, 0.13, 0.09, 'lacquer', COLORS.white, [0, 0, 0.02], 'z');

  const terminals = group('terminals', [0, 0.42, 0.26], [0, -0.12, 0.75]);
  [-0.34, 0.34].forEach((x) => {
    ring(terminals, 0.083, 0.03, 'lacquer', x < 0 ? COLORS.leadBlack : COLORS.lead, [x, 0, 0], 'z');
    cyl(terminals, 0.056, 0.05, 'rubber', COLORS.dark, [x, 0, 0], 'z');
  });
  return { plunger };
}

function internals(kit, config) {
  const { group, box, cyl } = kit;
  const { COLORS } = config;
  const pcb = group('pcb', [0, 1.45, -0.01], [1.05, 0.1, 0]);
  box(pcb, [1.16, 2.1, 0.055], 'lacquer', COLORS.board);
  for (let n = 0; n < 8; n += 1) {
    box(pcb, [0.16, 0.2, 0.07], 'lacquer', COLORS.dark, [((n % 3) - 1) * 0.3, Math.floor(n / 3) * 0.3 - 0.5, 0.065], [0, 0, 0.008]);
  }
  box(pcb, [0.4, 0.4, 0.08], 'lacquer', COLORS.dark, [0, 0.5, 0.075], [0, 0, 0.2]);
  box(pcb, [0.46, 0.3, 0.2], 'steel', COLORS.copper, [0.25, -0.75, 0.12]);

  const block = group('discharge', [0, 1.12, -0.12], [1.4, -0.2, 0.55]);
  [-0.25, 0.25].forEach((x) => {
    cyl(block, 0.07, 0.54, 'lacquer', COLORS.copper, [x, 0, 0], 'y');
    [-0.27, 0.27].forEach((y) => cyl(block, 0.073, 0.09, 'steel', COLORS.steel, [x, y, 0], 'y'));
  });

  const battery = group('battery', [0, 0.5, -0.16], [0, -0.1, -1]);
  box(battery, [0.7, 0.62, 0.21], 'lacquer', COLORS.battery);
  [-0.2, 0.2].forEach((x) => cyl(battery, 0.05, 0.07, 'steel', COLORS.copper, [x, 0.34, 0], 'y'));
}

/**
 * Builds every part of the instrument. Returns the pieces the scene animates: the name plate, the display, the selector
 * knob and the test-control plunger.
 */
export function buildInstrument(kit, { machine, config, createCanvas }) {
  const { plate } = enclosure(kit, machine, config, createCanvas);
  const display = screen(kit, config, createCanvas);
  const spec = machine.inputs.find((input) => input.key === 'testVoltage');
  const knob = selector(kit, config, spec?.options?.length ?? 5);
  const { plunger } = controls(kit, config);
  internals(kit, config);
  return { plate, display, knob, plunger };
}
