import { cloneFinish, finish } from '../Shared/Materials.js';
import { COLORS, LAYOUT, PART_LAYER } from './Junior429Config.js';

/**
 * The small toolbox the 429 builders share: the finishes in this machine's blue, part groups that remember their rest position and
 * exploded offset, and short helpers for boxes, cylinders, rings, lathes and tubes. Every mesh knows its part id (userData.part),
 * so picking and highlighting find the part from any mesh. Each part gets its own copy of a finish, so a highlight never leaks.
 */
function roundedRectShape(THREE, width, height, radius) {
  const r = Math.min(radius, width / 2 - 1e-4, height / 2 - 1e-4);
  const x = -width / 2;
  const y = -height / 2;
  const shape = new THREE.Shape();
  shape.moveTo(x + r, y);
  shape.lineTo(x + width - r, y);
  shape.quadraticCurveTo(x + width, y, x + width, y + r);
  shape.lineTo(x + width, y + height - r);
  shape.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  shape.lineTo(x + r, y + height);
  shape.quadraticCurveTo(x, y + height, x, y + height - r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x, y, x + r, y);
  return shape;
}

export function createKit(THREE, { tracker }) {
  const finishes = {
    dark: finish(THREE, 'lacquer', COLORS.dark),
    edge: finish(THREE, 'lacquer', COLORS.edge),
    cream: finish(THREE, 'lacquer', COLORS.cream, { clearcoat: 0.25, roughness: 0.6 }),
    teal: finish(THREE, 'lacquer', COLORS.teal),
    white: finish(THREE, 'lacquer', COLORS.white),
    orange: finish(THREE, 'lacquer', COLORS.orange),
    bag: finish(THREE, 'lacquer', COLORS.bag, { clearcoat: 0, roughness: 0.95 }),
    metal: finish(THREE, 'steel', COLORS.steel),
    rubber: finish(THREE, 'rubber'),
    smoked: finish(THREE, 'glass'),
  };
  Object.values(finishes).forEach((material) => tracker.track(material));
  const copies = new Map();
  const materialsOf = new Map();
  const groups = new Map();
  const pickables = [];

  /** The part's own copy of a finish (one per part and finish, shared by all that part's meshes). */
  function materialFor(partId, name) {
    const key = `${partId}|${name}`;
    if (!copies.has(key)) {
      const copy = tracker.track(cloneFinish(finishes[name]));
      copies.set(key, copy);
      if (!materialsOf.has(partId)) {
        materialsOf.set(partId, new Set());
      }
      materialsOf.get(partId).add(copy);
    }
    return copies.get(key);
  }

  /** A part group at its rest place, remembering where it goes when the machine opens. */
  function part(id, parent) {
    const layout = LAYOUT[id];
    if (!layout || PART_LAYER[id] === undefined) {
      throw new Error(`No layout for part "${id}"`);
    }
    const group = new THREE.Group();
    group.name = id;
    group.position.set(...layout.at);
    group.userData = {
      part: id, base: group.position.clone(), offset: new THREE.Vector3(...layout.off), layer: PART_LAYER[id],
    };
    groups.set(id, group);
    parent.add(group);
    return group;
  }

  /** A sub-group of a part (for example the wet tool), still part of that part. */
  function sub(group, name) {
    const child = new THREE.Group();
    child.name = name;
    child.userData.part = group.userData.part;
    group.add(child);
    return child;
  }

  function mesh(group, geometry, name, pos = [0, 0, 0], rot = [0, 0, 0]) {
    const partId = group.userData.part;
    tracker.track(geometry);
    const item = new THREE.Mesh(geometry, materialFor(partId, name));
    item.position.set(...pos);
    item.rotation.set(...rot);
    item.castShadow = true;
    item.receiveShadow = true;
    item.userData.part = partId;
    group.add(item);
    return item;
  }

  const box = (group, size, name, pos, radius = 0.04, rot) => {
    const [w, h, d] = size;
    const geometry = new THREE.ExtrudeGeometry(roundedRectShape(THREE, w, h, radius), { depth: d, bevelEnabled: false, curveSegments: 3 });
    geometry.translate(0, 0, -d / 2);
    return mesh(group, geometry, name, pos, rot);
  };
  const cyl = (group, r1, r2, h, name, pos, rot, segments = 40) => mesh(group, new THREE.CylinderGeometry(r1, r2, h, segments), name, pos, rot);
  const ring = (group, radius, thickness, name, pos, rot = [Math.PI / 2, 0, 0]) => mesh(group, new THREE.TorusGeometry(radius, thickness, 10, 56), name, pos, rot);
  const lathe = (group, profile, name, pos, segments = 56) => mesh(group, new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments), name, pos);
  function tube(group, points, radius, name, segments = 64) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    return { mesh: mesh(group, new THREE.TubeGeometry(curve, segments, radius, 9, false), name), curve };
  }

  return {
    finishes, groups, pickables, materialsOf, materialFor, track: (item) => tracker.track(item), part, sub, mesh, box, cyl, ring, lathe, tube,
  };
}
