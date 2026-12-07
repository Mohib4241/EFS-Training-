import { finish } from '../Shared/Materials.js';
import ResourceTracker from '../Shared/ResourceTracker.js';

/**
 * Small drawing helpers for this machine's scene: groups that are parts, and boxes, cylinders, rings and tubes inside them.
 * Every mesh belongs to the part whose group it sits in (userData.part). Geometry is shared where the shape repeats and each
 * part owns its own materials, so a highlight changes one part only. `decor` adds a plain mesh that is not a part (the
 * example item the tester is connected to). Nothing here needs WebGL.
 */
export function createKit(THREE, { layers }) {
  const tracker = new ResourceTracker();
  const root = new THREE.Group();
  root.name = 'megger';
  const parts = new Map();
  const meshes = [];
  const geometries = new Map();
  const materials = new Map();
  const materialsOf = new Map();

  const shared = (key, make) => {
    if (!geometries.has(key)) {
      geometries.set(key, make());
    }
    return geometries.get(key);
  };

  const ownerOf = (object) => {
    for (let node = object; node; node = node.parent) {
      if (node.userData?.part) {
        return node.userData.part;
      }
    }
    return null;
  };

  function materialFor(id, kind, color, extra = {}) {
    const key = `${id}|${kind}|${color}|${JSON.stringify(extra)}`;
    if (!materials.has(key)) {
      const material = finish(THREE, kind, color, extra);
      material.userData.part = id;
      materials.set(key, material);
      if (!materialsOf.has(id)) {
        materialsOf.set(id, new Set());
      }
      materialsOf.get(id).add(material);
    }
    return materials.get(key);
  }

  /** A part: a group with a rest position, the way it moves when the model opens, and its layer. */
  function group(id, position = [0, 0, 0], offset = [0, 0, 0]) {
    const node = new THREE.Group();
    node.name = id;
    node.position.set(...position);
    node.userData = { part: id, base: node.position.clone(), offset: new THREE.Vector3(...offset), layer: layers[id] ?? 0 };
    parts.set(id, node);
    root.add(node);
    return node;
  }

  function mesh(parent, geometry, kind, color, position = [0, 0, 0], rotation = [0, 0, 0], extra = {}) {
    const id = ownerOf(parent);
    const node = new THREE.Mesh(geometry, materialFor(id, kind, color, extra));
    node.position.set(...position);
    node.rotation.set(...rotation);
    node.castShadow = true;
    node.receiveShadow = true;
    node.userData.part = id;
    parent.add(node);
    meshes.push(node);
    return node;
  }

  const box = (parent, size, kind, color, position, rotation, extra) => mesh(parent, shared(`box:${size.join()}`, () => new THREE.BoxGeometry(...size)), kind, color, position, rotation, extra);

  const AXIS_CYL = { x: [0, 0, Math.PI / 2], y: [0, 0, 0], z: [Math.PI / 2, 0, 0] };
  const cyl = (parent, radius, length, kind, color, position, axis = 'x', extra) => mesh(parent, shared(`cyl:${radius},${length}`, () => new THREE.CylinderGeometry(radius, radius, length, 32)), kind, color, position, AXIS_CYL[axis], extra);

  const AXIS_RING = { x: [0, Math.PI / 2, 0], y: [Math.PI / 2, 0, 0], z: [0, 0, 0] };
  const ring = (parent, radius, tube, kind, color, position, axis = 'x', extra) => mesh(parent, shared(`ring:${radius},${tube}`, () => new THREE.TorusGeometry(radius, tube, 8, 40)), kind, color, position, AXIS_RING[axis], extra);

  const curveOf = (points) => new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(...point)));
  const pipe = (parent, points, kind, color, radius = 0.035, extra) => mesh(parent, new THREE.TubeGeometry(curveOf(points), 40, radius, 8, false), kind, color, [0, 0, 0], [0, 0, 0], extra);

  /** A mesh that is not a part: nobody can pick it and no highlight reaches it. */
  function decor(parent, geometry, kind, color, position = [0, 0, 0], extra = {}) {
    const node = new THREE.Mesh(geometry, finish(THREE, kind, color, extra));
    node.position.set(...position);
    node.castShadow = true;
    node.receiveShadow = true;
    parent.add(node);
    return node;
  }

  return {
    THREE, tracker, root, parts, meshes, materialsOf, group, mesh, box, cyl, ring, pipe, decor, curveOf, shared,
  };
}
