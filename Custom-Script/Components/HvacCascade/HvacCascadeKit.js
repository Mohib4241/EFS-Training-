import { finish } from '../Shared/Materials.js';
import { COLORS } from './HvacCascadeConfig.js';

/**
 * Small building blocks for the cascade model: groups that belong to a part, and boxes, cylinders, rings and tubes inside them.
 * Every mesh gets its own material so highlights and the cutaway stay per part.
 */
export function createKit(THREE, { layerOf, layout }) {
  const groups = new Map();
  const pickables = [];
  const root = new THREE.Group();
  root.name = 'cascade';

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

  function owner(g) {
    for (let node = g; node; node = node.parent) {
      if (node.userData.part) {
        return node.userData.part;
      }
    }
    return null;
  }

  function dress(shade, extra = {}) {
    if (shade === COLORS.steel) {
      return finish(THREE, 'steel', shade, extra);
    }
    if (shade === COLORS.copper) {
      return finish(THREE, 'steel', shade, { roughness: 0.3, ...extra });
    }
    return finish(THREE, 'lacquer', shade, extra);
  }

  function mesh(g, geometry, shade, pos = [0, 0, 0], rot = [0, 0, 0], extra = {}) {
    const o = new THREE.Mesh(geometry, dress(shade, extra));
    o.position.set(...pos);
    o.rotation.set(...rot);
    o.castShadow = true;
    o.receiveShadow = true;
    o.userData.part = owner(g);
    g.add(o);
    pickables.push(o);
    return o;
  }

  const box = (g, size, shade, pos = [0, 0, 0]) => mesh(g, new THREE.BoxGeometry(...size), shade, pos);

  const cyl = (g, radius, length, shade, pos = [0, 0, 0], axis = 'x') => mesh(
    g,
    new THREE.CylinderGeometry(radius, radius, length, 32),
    shade,
    pos,
    axis === 'x' ? [0, 0, Math.PI / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0],
  );

  const ring = (g, radius, tube, shade, pos = [0, 0, 0], axis = 'x') => mesh(
    g,
    new THREE.TorusGeometry(radius, tube, 8, 40),
    shade,
    pos,
    axis === 'x' ? [0, Math.PI / 2, 0] : axis === 'y' ? [Math.PI / 2, 0, 0] : [0, 0, 0],
  );

  /** A tube along a smooth curve through the points. Returns the mesh and the curve (flow dots can follow it). */
  function pipe(g, points, shade, radius = 0.035) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    return { mesh: mesh(g, new THREE.TubeGeometry(curve, 24, radius, 8, false), shade), curve };
  }

  /** A child group that is not a part of its own (a pivot or a casing). It belongs to the part that holds it. */
  function child(g, pos = [0, 0, 0]) {
    const node = new THREE.Group();
    node.position.set(...pos);
    g.add(node);
    return node;
  }

  /** Six blades round a hub that turns about the z axis (a fan facing the viewer). */
  function fanZ(g, pos, radius) {
    const hub = child(g, pos);
    cyl(hub, 0.13, 0.15, COLORS.dark, [0, 0, 0], 'z');
    for (let n = 0; n < 6; n += 1) {
      const angle = (n * Math.PI) / 3;
      const blade = box(hub, [radius * 0.22, radius * 0.5, 0.03], COLORS.steel, [Math.cos(angle) * radius * 0.55, Math.sin(angle) * radius * 0.55, 0]);
      blade.rotation.set(0.35, 0, angle - Math.PI / 2);
    }
    return hub;
  }

  return {
    THREE, root, groups, pickables, group, mesh, box, cyl, ring, pipe, child, fanZ,
  };
}
