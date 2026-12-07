import { cloneFinish, finish } from '../Shared/Materials.js';
import { COLOURS, partLayer } from './Junior103Config.js';

/** A box with softened edges, built from one extruded rounded rectangle (no addon files needed). Falls back to a plain box when tiny. */
export function roundedBoxGeometry(THREE, width, height, depth, radius = 0.04) {
  const r = Math.min(radius, width / 2.001, height / 2.001);
  const bevel = Math.min(0.012, r * 0.5, depth / 4);
  if (r < 0.006 || bevel < 0.002) {
    return new THREE.BoxGeometry(width, height, depth);
  }
  const hw = width / 2;
  const hh = height / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  const thickness = depth - 2 * bevel;
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: thickness, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 4,
  });
  geometry.translate(0, 0, -thickness / 2);
  return geometry;
}

/**
 * Small construction kit for the machine: finishes (lacquer, glass, rubber, steel), part groups and meshes.
 * Each part group has userData { part, base (resting position), offset (how far it travels when exploded), layer }.
 * Every mesh gets a material copy that belongs to its part, so highlighting one part never lights another.
 */
export function createKit(THREE, root) {
  const lacquer = (color, extra) => finish(THREE, 'lacquer', color, extra);
  const base = {
    dark: lacquer(COLOURS.dark),
    edge: lacquer(COLOURS.edge),
    metal: finish(THREE, 'steel', COLOURS.steel),
    orange: lacquer(COLOURS.orange),
    rubber: finish(THREE, 'rubber'),
    cream: lacquer(COLOURS.cream, { clearcoat: 0.25, roughness: 0.6 }),
    smoked: finish(THREE, 'glass'),
    teal: lacquer(COLOURS.teal),
    white: lacquer(COLOURS.white),
    matte: lacquer(COLOURS.matte, { clearcoat: 0, roughness: 0.92 }),
  };
  const groups = new Map();
  const copies = new Map();   // group -> Map(base material -> copy)

  function part(id, position, offset) {
    const group = new THREE.Group();
    group.name = id;
    group.position.set(...position);
    group.userData = { part: id, base: group.position.clone(), offset: new THREE.Vector3(...offset), layer: partLayer(id) };
    groups.set(id, group);
    root.add(group);
    return group;
  }
  function materialFor(group, material) {
    if (!copies.has(group)) {
      copies.set(group, new Map());
    }
    const own = copies.get(group);
    if (!own.has(material)) {
      own.set(material, cloneFinish(material));
    }
    return own.get(material);
  }
  function mesh(group, geometry, material, position = [0, 0, 0], rotation = [0, 0, 0]) {
    const item = new THREE.Mesh(geometry, group.userData.part ? materialFor(group, material) : cloneFinish(material));
    item.position.set(...position);
    item.rotation.set(...rotation);
    item.castShadow = true;
    item.receiveShadow = true;
    item.userData.part = group.userData.part;
    group.add(item);
    return item;
  }
  const box = (group, size, material, position, radius = 0.04, rotation) => mesh(group, roundedBoxGeometry(THREE, ...size, radius), material, position, rotation);
  const cyl = (group, r1, r2, height, material, position, rotation, segments = 48) => mesh(group, new THREE.CylinderGeometry(r1, r2, height, segments), material, position, rotation);
  const ring = (group, radius, tube, material, position, rotation = [Math.PI / 2, 0, 0]) => mesh(group, new THREE.TorusGeometry(radius, tube, 10, 64), material, position, rotation);
  const tube = (group, points, radius, material, segments = 64) => {
    const curve = new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(...point)));
    return { mesh: mesh(group, new THREE.TubeGeometry(curve, segments, radius, 9, false), material), curve };
  };
  return { THREE, root, base, groups, part, mesh, box, cyl, ring, tube };
}
