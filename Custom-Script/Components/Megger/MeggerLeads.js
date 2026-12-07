import { namePlate } from './MeggerParts.js';

/**
 * The leads, the example item the tester is connected to, the test-current path and the concern marker.
 *
 * The two leads are one part ("leads") drawn twice: lying parked on the bench, and clipped to the item. The scene shows one
 * of the two sets. The item is not a part: it is the ideal resistor-and-capacitor example the model tests. Its lamp is green
 * when the item is marked isolated, and its capacitor glows amber while a stored voltage is still discharging.
 */
const ITEM_AT = [2.5, 0.23, 0.2];
const TERMINALS = [-0.34, 0.34];
const FLOW_DOTS = 8;

function leadSet(kit, parent, paths, colors) {
  const { cyl, pipe } = kit;
  paths.forEach((points, index) => {
    const color = index === 0 ? colors.leadBlack : colors.lead;
    pipe(parent, points, 'rubber', color, 0.025);
    const end = points.at(-1);
    cyl(parent, 0.052, 0.26, 'lacquer', color, [end[0], end[1] + 0.08, end[2]], 'y');
  });
}

/** Where the clip ends rest on the item, one per lead. */
const clipsOnItem = () => TERMINALS.map((x) => [ITEM_AT[0] + x * 1.32, 0.49, ITEM_AT[2]]);

const parkedPath = (x, index) => {
  const end = [index === 0 ? 0.3 : 0.8, 0.1, 1.3];
  return [[x, 0.42, 0.33], [x * 1.2, 0.22, 0.75], [end[0], 0.1, 1.05], end];
};

const connectedPath = (x, index, target) => [
  [x, 0.42, 0.33],
  [x - 0.1, 0.22, 0.85],
  [(x + target[0]) / 2, 0.12, index === 0 ? 0.95 : 1.2],
  [target[0] - 0.1, 0.2, 0.75],
  [target[0], target[1] + 0.01, target[2] + 0.1],
];

export function buildLeads(kit, { config }) {
  const { THREE, group } = kit;
  const { COLORS } = config;
  const leads = group('leads', [0, 0, 0], [0, 0, 0.6]);
  const parked = new THREE.Group();
  const connected = new THREE.Group();
  leads.add(parked, connected);
  connected.visible = false;
  const targets = clipsOnItem();
  leadSet(kit, parked, TERMINALS.map(parkedPath), COLORS);
  const connectedPaths = TERMINALS.map((x, index) => connectedPath(x, index, targets[index]));
  leadSet(kit, connected, connectedPaths, COLORS);
  return { parked, connected, connectedPaths };
}

export function buildItem(kit, { config, createCanvas }) {
  const { THREE, root, decor } = kit;
  const { COLORS } = config;
  const item = new THREE.Group();
  item.name = 'item-under-test';
  item.position.set(...ITEM_AT);
  root.add(item);
  decor(item, new THREE.BoxGeometry(1.5, 0.15, 1.15), 'lacquer', COLORS.white);
  const cap = decor(item, new THREE.BoxGeometry(0.6, 0.65, 0.45), 'lacquer', COLORS.item, [0, 0.4, 0]);
  const terminalGeometry = new THREE.CylinderGeometry(0.07, 0.07, 0.2, 24);
  TERMINALS.forEach((x) => decor(item, terminalGeometry, 'steel', COLORS.copper, [x * 1.32, 0.15, 0]));
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), new THREE.MeshBasicMaterial({ color: '#8d979b' }));
  lamp.position.set(0, 0.17, 0.5);
  lamp.name = 'isolation-lamp';
  item.add(lamp);
  namePlate(kit, item, 'R + C', { config, createCanvas, width: 0.5, position: [0, 0.45, 0.226] });
  return { item, cap, lamp };
}

/** The test-current path (a thin tube) and the dots that run along it while a test is on. */
export function buildFlow(kit, { config, connectedPaths }) {
  const { THREE, root } = kit;
  const [black, red] = connectedPaths;
  const across = [[black.at(-1)[0] + 0.2, 1.05, ITEM_AT[2]], [red.at(-1)[0] - 0.2, 1.05, ITEM_AT[2]]];
  const curve = kit.curveOf([...black, ...across, ...[...red].reverse()]);
  const material = new THREE.MeshBasicMaterial({ color: config.COLORS.flow, depthTest: false, transparent: true, opacity: 0.9 });
  const path = new THREE.Mesh(new THREE.TubeGeometry(curve, 80, 0.012, 6, false), material);
  path.name = 'flow-path';
  path.renderOrder = 3;
  path.visible = false;
  const dotGeometry = new THREE.SphereGeometry(0.045, 10, 8);
  const dots = Array.from({ length: FLOW_DOTS }, () => {
    const dot = new THREE.Mesh(dotGeometry, material);
    dot.renderOrder = 4;
    dot.visible = false;
    return dot;
  });
  root.add(path, ...dots);
  return { path, dots, curve };
}

/** The amber marker that points at a concern. It is not a part. */
export function buildMarker(kit, { config }) {
  const { THREE, root } = kit;
  const marker = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ color: config.COLORS.marker, depthTest: false, transparent: true, opacity: 0.95 });
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.035, 8, 32), material);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), material);
  [halo, dot].forEach((piece) => { piece.renderOrder = 5; });
  marker.add(halo, dot);
  marker.visible = false;
  marker.name = 'concern-marker';
  root.add(marker);
  return marker;
}
