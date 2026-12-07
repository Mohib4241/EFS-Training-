import { COLORS, SOCKETS, CIRCUIT } from './MultimeterConfig.js';

/**
 * The ten parts of the multimeter as simple solids (a representative teaching model, not a drawing of one product), and the
 * example circuit beside it. Returns what the scene updates each frame: the display, the dial, the example's lamp and link.
 * `createPlate(text, width, height)` makes a printed label, or null where a canvas cannot draw (labels are then left out).
 */
export function buildParts(kit, { brand, createPlate = null, createDisplay = null }) {
  const { THREE, color } = kit;
  const {
    group, mesh, box, cyl, ring,
  } = kit;
  const {
    steel, dark, copper, white,
  } = COLORS;

  const plate = (parent, text, size, pos) => {
    const label = createPlate ? createPlate(text, ...size) : null;
    if (label) {
      label.position.set(...pos);
      parent.add(label);
    }
    return label;
  };

  // Instrument body, with the printed model name and the marks round the function switch.
  const body = group('body');
  box(body, [1.45, 2.58, 0.4], COLORS.body);
  const brandPlate = plate(body, brand, [1, 0.2], [0, 1.14, 0.205]);
  for (let n = 0; n < 8; n += 1) {
    const a = (n / 8) * Math.PI * 2;
    const mark = box(body, [0.027, 0.075, 0.02], white, [Math.sin(a) * 0.45, -0.15 + Math.cos(a) * 0.45, 0.205]);
    mark.rotation.z = -a;
  }

  // Protective holster: a slightly larger frame round the body.
  const holster = group('case');
  box(holster, [1.63, 2.76, 0.44], color);

  // Display: a dark glass pane with the reading on a plane just in front.
  const screen = group('screen');
  box(screen, [1.16, 0.67, 0.07], 'glass');
  const lcd = createDisplay ? createDisplay() : null;
  if (lcd) {
    lcd.mesh.position.z = 0.041;
    lcd.mesh.userData.part = 'screen';
    screen.add(lcd.mesh);
    kit.pickables.push(lcd.mesh);
  }

  // Rotary function switch with its pointer.
  const dial = group('dial');
  cyl(dial, 0.35, 0.1, dark, [0, 0, 0], 'z');
  box(dial, [0.065, 0.26, 0.05], white, [0, 0.16, 0.07]);

  // Input sockets: four rings, the common one dark, the current one amber, the others red; each named underneath where a label can be drawn.
  const terminals = group('terminals');
  SOCKETS.forEach((socket) => {
    ring(terminals, 0.083, 0.03, COLORS[socket.ring], [socket.x, 0, 0], 'z');
    cyl(terminals, 0.056, 0.05, dark, [socket.x, 0, 0], 'z');
    plate(terminals, socket.name, [0.3, 0.14], [socket.x, -0.17, 0.02]);
  });

  // Measurement circuit board.
  const pcb = group('pcb');
  box(pcb, [1.16, 2.1, 0.055], COLORS.board);
  for (let n = 0; n < 8; n += 1) {
    box(pcb, [0.16, 0.2, 0.07], dark, [((n % 3) - 1) * 0.3, Math.floor(n / 3) * 0.3 - 0.5, 0.065]);
  }
  box(pcb, [0.4, 0.4, 0.08], dark, [0, 0.5, 0.075]).rotation.z = 0.2;

  // Two current-input fuse blocks: glass tubes with steel caps.
  const fuses = group('fuses');
  [-0.25, 0.25].forEach((x) => {
    cyl(fuses, 0.07, 0.54, white, [x, 0, 0]);
    [-0.27, 0.27].forEach((y) => cyl(fuses, 0.073, 0.09, steel, [x, y, 0]));
  });

  // Battery with two terminals.
  const battery = group('battery');
  box(battery, [0.7, 0.62, 0.21], COLORS.battery);
  [-0.2, 0.2].forEach((x) => cyl(battery, 0.05, 0.07, copper, [x, 0.34, 0]));

  // Rear cover with the stand.
  const back = group('back');
  box(back, [1.45, 2.58, 0.12], dark);
  box(back, [0.55, 0.9, 0.07], dark, [0, -0.5, -0.08]);

  // Leads: built by MultimeterLeads.js, because they change with the jack and the connection.
  group('leads');

  // Example circuit: not a part. Source lamp, load resistor, three posts and a link that the meter replaces in current mode.
  const example = new THREE.Group();
  example.name = 'example-circuit';
  example.position.set(...CIRCUIT.at);
  kit.root.add(example);
  const exampleMesh = (geometry, shade, pos) => {
    const o = mesh(example, geometry, shade, pos);
    kit.pickables.pop();
    o.userData.part = null;
    return o;
  };
  exampleMesh(new THREE.BoxGeometry(2.2, 0.15, 1.15), white, [0, 0, 0]);
  exampleMesh(new THREE.BoxGeometry(0.7, 0.2, 0.25), copper, [CIRCUIT.resistorX, 0.14, 0]);
  Object.values(CIRCUIT.posts).forEach((x) => exampleMesh(new THREE.CylinderGeometry(0.07, 0.07, 0.15, 24), steel, [x, 0.12, 0]));
  const link = exampleMesh(new THREE.BoxGeometry(0.5, 0.06, 0.1), copper, [CIRCUIT.linkX, 0.17, 0]);
  const lamp = exampleMesh(new THREE.SphereGeometry(0.07, 16, 12), COLORS.lampOn, [-0.95, 0.17, 0.4]);
  const sign = createPlate ? createPlate('IDEAL DC', 0.9, 0.2) : null;
  if (sign) {
    sign.position.set(-0.2, 0.09, 0.5);
    sign.rotation.x = -Math.PI / 2;
    example.add(sign);
  }

  return {
    lcd, example, link, lamp, brandPlate,
  };
}
