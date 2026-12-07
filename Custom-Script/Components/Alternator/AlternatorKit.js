import { finish } from '../Shared/Materials.js';
import { COLORS } from './AlternatorConfig.js';

/**
 * Small building blocks for the alternator model: groups that belong to a part, and boxes, cylinders, rings and tubes inside
 * them. Every mesh gets its own material so highlights and the cutaway stay per part. Shaft axis is x.
 */
export function createKit(THREE, { color, layerOf, layout }) {
  const groups = new Map();
  const spinners = [];
  const pickables = [];
  const root = new THREE.Group();
  root.name = 'alternator';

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

  function owner(g) {
    for (let node = g; node; node = node.parent) {
      if (node.userData.part) {
        return node.userData.part;
      }
    }
    return null;
  }

  const box = (g, size, shade, pos = [0, 0, 0]) => mesh(g, new THREE.BoxGeometry(...size), shade, pos);

  const cyl = (g, radius, length, shade, pos = [0, 0, 0], axis = 'x', extra = {}) => mesh(
    g,
    new THREE.CylinderGeometry(radius, radius, length, 32, 1, Boolean(extra.openEnded)),
    shade,
    pos,
    axis === 'x' ? [0, 0, Math.PI / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0],
    extra.openEnded ? { side: THREE.DoubleSide } : {},
  );

  const ring = (g, radius, tube, shade, pos = [0, 0, 0], axis = 'x') => mesh(
    g,
    new THREE.TorusGeometry(radius, tube, 8, 40),
    shade,
    pos,
    axis === 'x' ? [0, Math.PI / 2, 0] : axis === 'y' ? [Math.PI / 2, 0, 0] : [0, 0, 0],
  );

  function pipe(g, points, shade, radius = 0.035) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    return mesh(g, new THREE.TubeGeometry(curve, 24, radius, 8, false), shade);
  }

  /** A child group that turns about the shaft axis while the machine runs. */
  function spin(g) {
    const turning = new THREE.Group();
    g.add(turning);
    spinners.push(turning);
    return turning;
  }

  /** Six blades round a hub, turning with the shaft. */
  function fan(g, radius) {
    const hub = spin(g);
    cyl(hub, 0.13, 0.15, COLORS.dark);
    for (let n = 0; n < 6; n += 1) {
      const angle = (n * Math.PI) / 3;
      const blade = box(hub, [0.07, radius * 0.5, radius * 0.22], COLORS.steel, [0, Math.sin(angle) * radius * 0.55, Math.cos(angle) * radius * 0.55]);
      blade.rotation.x = -angle + 0.35;
    }
    return hub;
  }

  return {
    THREE, root, groups, spinners, pickables, color, group, mesh, box, cyl, ring, pipe, spin, fan,
  };
}
