import { finish } from '../Shared/Materials.js';

/**
 * The small building blocks of the motor scene: part groups and the box, cylinder, ring, tube and sphere that make the parts.
 * Geometry and materials are cached, so one part shares one material (which makes highlighting a part one change) and
 * identical shapes share one geometry. Pure construction: no renderer, no DOM.
 */
const AXES = { x: [0, 0, Math.PI / 2], y: [0, 0, 0], z: [Math.PI / 2, 0, 0] };
const RING_AXES = { x: [0, Math.PI / 2, 0], y: [Math.PI / 2, 0, 0], z: [0, 0, 0] };

export function createKit(THREE, config) {
  const { LAYOUT, PART_LAYERS } = config;
  const root = new THREE.Group();
  root.name = 'motor-3ph';
  const groups = new Map();
  const pickables = [];
  const turning = [];
  const geometries = new Map();
  const materials = new Map();

  const geometry = (key, make) => {
    if (!geometries.has(key)) {
      geometries.set(key, make());
    }
    return geometries.get(key);
  };

  const owner = (node) => {
    for (let current = node; current; current = current.parent) {
      if (current.userData.part) {
        return current.userData.part;
      }
    }
    return null;
  };

  const material = (part, color, kind = 'steel', extra = {}) => {
    const key = `${part}|${kind}|${color}|${extra.side ?? ''}|${extra.roughness ?? ''}`;
    if (!materials.has(key)) {
      materials.set(key, finish(THREE, kind, color, extra));
    }
    return materials.get(key);
  };

  /** A part group: userData.part is the id, base the assembled position, offset the move that opening applies. */
  function group(id) {
    const layout = LAYOUT[id];
    const node = new THREE.Group();
    node.name = id;
    node.position.set(...layout.at);
    node.userData = { part: id, base: node.position.clone(), offset: new THREE.Vector3(...layout.offset), layer: PART_LAYERS[id] };
    groups.set(id, node);
    root.add(node);
    return node;
  }

  /** A plain child group inside a part (for spinning or spreading). */
  function child(parent, position = [0, 0, 0]) {
    const node = new THREE.Group();
    node.position.set(...position);
    parent.add(node);
    return node;
  }

  /** A child group that turns with the shaft (the scene turns every one of them together). */
  function spin(parent, position = [0, 0, 0]) {
    const node = child(parent, position);
    turning.push(node);
    return node;
  }

  function mesh(parent, geo, color, position, rotation, { kind = 'steel', side, roughness } = {}) {
    const part = owner(parent);
    const extra = {};
    if (side) {
      extra.side = side;
    }
    if (roughness !== undefined) {
      extra.roughness = roughness;
    }
    const node = new THREE.Mesh(geo, material(part, color, kind, extra));
    node.position.set(...position);
    node.rotation.set(...rotation);
    node.castShadow = true;
    node.receiveShadow = true;
    node.userData.part = part;
    parent.add(node);
    pickables.push(node);
    return node;
  }

  const box = (parent, size, color, position = [0, 0, 0], options = {}) => mesh(parent, geometry(`box${size}`, () => new THREE.BoxGeometry(...size)), color, position, options.rotation ?? [0, 0, 0], options);

  const cylinder = (parent, radius, length, color, position = [0, 0, 0], axis = 'x', options = {}) => mesh(
    parent,
    geometry(`cyl${radius},${length},${options.open}`, () => new THREE.CylinderGeometry(radius, radius, length, 32, 1, Boolean(options.open))),
    color,
    position,
    AXES[axis],
    options,
  );

  const ring = (parent, radius, thickness, color, position = [0, 0, 0], axis = 'x', options = {}) => mesh(
    parent,
    geometry(`ring${radius},${thickness}`, () => new THREE.TorusGeometry(radius, thickness, 8, 40)),
    color,
    position,
    RING_AXES[axis],
    options,
  );

  const sphere = (parent, radius, color, position = [0, 0, 0], options = {}) => mesh(parent, geometry(`ball${radius}`, () => new THREE.SphereGeometry(radius, 10, 8)), color, position, [0, 0, 0], options);

  /** A tube along a smooth curve through the points (used for winding coils and supply leads). */
  function tube(parent, points, color, radius = 0.05, options = {}) {
    const curve = new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(...point)));
    return mesh(parent, new THREE.TubeGeometry(curve, 40, radius, 8, false), color, [0, 0, 0], [0, 0, 0], options);
  }

  return {
    root, groups, pickables, turning, group, child, spin, mesh, box, cylinder, ring, sphere, tube, material,
  };
}
