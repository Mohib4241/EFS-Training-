import { finish } from '../Shared/Materials.js';
import { COLORS } from './MultimeterConfig.js';

/**
 * Small building blocks for the multimeter model: groups that belong to a part, and boxes, cylinders, rings and tubes inside
 * them. Every mesh gets its own material so highlights and the cutaway stay per part. The meter faces +z.
 */
export function createKit(THREE, { color, layerOf, layout }) {
  const groups = new Map();
  const pickables = [];
  const root = new THREE.Group();
  root.name = 'multimeter';

  function group(id) {
    const place = layout[id];
    const g = new THREE.Group();
    g.name = id;
    g.position.set(...place.at);
    g.userData = {
      part: id, base: g.position.clone(), offset: new THREE.Vector3(...place.offset), layer: layerOf(id),
    };
    groups.set(id, g);
    root.add(g);
    return g;
  }

  function dress(shade, extra = {}) {
    if (shade === 'glass') {
      return finish(THREE, 'glass', null, extra);
    }
    if (shade === COLORS.steel) {
      return finish(THREE, 'steel', shade, extra);
    }
    if (shade === COLORS.copper) {
      return finish(THREE, 'steel', shade, { roughness: 0.3, ...extra });
    }
    return finish(THREE, 'lacquer', shade, extra);
  }

  function owner(g) {
    for (let node = g; node; node = node.parent) {
      if (node.userData.part) {
        return node.userData.part;
      }
    }
    return null;
  }

  function mesh(g, geometry, shade, pos = [0, 0, 0], rot = [0, 0, 0], extra = {}) {
    const o = new THREE.Mesh(geometry, dress(shade, extra));
    o.position.set(...pos);
    o.rotation.set(...rot);
    o.castShadow = shade !== 'glass';
    o.receiveShadow = true;
    o.userData.part = owner(g);
    g.add(o);
    pickables.push(o);
    return o;
  }

  const box = (g, size, shade, pos = [0, 0, 0]) => mesh(g, new THREE.BoxGeometry(...size), shade, pos);

  const cyl = (g, radius, length, shade, pos = [0, 0, 0], axis = 'y') => mesh(
    g,
    new THREE.CylinderGeometry(radius, radius, length, 32),
    shade,
    pos,
    axis === 'x' ? [0, 0, Math.PI / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0],
  );

  const ring = (g, radius, tube, shade, pos = [0, 0, 0], axis = 'z') => mesh(
    g,
    new THREE.TorusGeometry(radius, tube, 8, 40),
    shade,
    pos,
    axis === 'x' ? [0, Math.PI / 2, 0] : axis === 'y' ? [Math.PI / 2, 0, 0] : [0, 0, 0],
  );

  /** A tube along a smooth curve through the points. Returns the mesh and the curve. */
  function pipe(g, points, shade, radius = 0.035) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    const tube = mesh(g, new THREE.TubeGeometry(curve, 28, radius, 8, false), shade);
    return { mesh: tube, curve };
  }

  return {
    THREE, root, groups, pickables, color, group, mesh, box, cyl, ring, pipe, owner,
  };
}
