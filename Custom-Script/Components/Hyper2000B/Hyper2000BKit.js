import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { finish, labelTexture } from '../Shared/Materials.js';
import { COLORS, PART_LAYERS, PART_LAYOUT } from './Hyper2000BConfig.js';

/**
 * The small set of shape helpers the HYPER 2000B parts are built from: groups that know their rest place and exploded place,
 * rounded boxes, cylinders, rings, tubes, spinning groups and a name plate. Every mesh remembers which part owns it
 * (`userData.part`), which is how the picker knows what was pointed at. Materials are shared per part, so a highlight
 * glows the whole part and nothing else.
 */
export function createKit(THREE, { createCanvas = () => globalThis.document.createElement('canvas') } = {}) {
  const groups = new Map();
  const spinners = [];
  const materials = new Map();

  function dress(owner, color, kind) {
    const key = `${owner}|${color}|${kind ?? ''}`;
    if (!materials.has(key)) {
      let material;
      if (color === 'glass') {
        material = finish(THREE, 'glass');
      } else if (kind === 'rubber') {
        material = finish(THREE, 'rubber');
      } else if (color === COLORS.steel) {
        material = finish(THREE, 'steel', color);
      } else if (color === COLORS.copper) {
        material = finish(THREE, 'steel', color, { roughness: 0.3 });
      } else {
        material = finish(THREE, 'lacquer', color);
      }
      materials.set(key, material);
    }
    return materials.get(key);
  }

  /** A part's group: rests at `base`, floats to base + offset when exploded. */
  function group(id, parent) {
    const layout = PART_LAYOUT[id];
    const g = new THREE.Group();
    g.name = id;
    g.position.set(...layout.base);
    g.userData = { part: id, id, base: g.position.clone(), offset: new THREE.Vector3(...layout.offset), layer: PART_LAYERS[id] ?? 0, lift: 0 };
    groups.set(id, g);
    parent.add(g);
    return g;
  }

  function ownerOf(g) {
    for (let node = g; node; node = node.parent) {
      if (node.userData?.part) {
        return node.userData.part;
      }
    }
    return null;
  }

  function mesh(g, geometry, color, pos = [0, 0, 0], rot = [0, 0, 0], kind) {
    const owner = ownerOf(g);
    const object = new THREE.Mesh(geometry, dress(owner, color, kind ?? (owner === 'wheels' && color === COLORS.dark ? 'rubber' : undefined)));
    object.position.set(...pos);
    object.rotation.set(...rot);
    object.castShadow = true;
    object.receiveShadow = true;
    object.userData.part = owner;
    g.add(object);
    return object;
  }

  const box = (g, size, color, pos = [0, 0, 0], radius = 0.035) => mesh(g, new RoundedBoxGeometry(...size, 2, radius), color, pos);
  const AXIS = { x: [0, 0, Math.PI / 2], z: [Math.PI / 2, 0, 0], y: [0, 0, 0] };
  const cyl = (g, r, length, color, pos = [0, 0, 0], axis = 'x') => mesh(g, new THREE.CylinderGeometry(r, r, length, 32), color, pos, AXIS[axis]);
  const RING_AXIS = { x: [0, Math.PI / 2, 0], y: [Math.PI / 2, 0, 0], z: [0, 0, 0] };
  const ring = (g, r, tube, color, pos = [0, 0, 0], axis = 'x') => mesh(g, new THREE.TorusGeometry(r, tube, 8, 40), color, pos, RING_AXIS[axis]);

  function pipe(g, points, color, radius = 0.035) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    return { object: mesh(g, new THREE.TubeGeometry(curve, 40, radius, 8, false), color, [0, 0, 0], [0, 0, 0], color === COLORS.dark ? 'rubber' : undefined), curve };
  }

  /** A group that turns while its unit ('brush' or 'suction') is on. */
  function spin(g, axis, unit) {
    const object = new THREE.Group();
    g.add(object);
    spinners.push({ object, axis, unit });
    return object;
  }

  /** A fan wheel of six blades on a hub, turning about x. */
  function fan(g, position, radius, unit) {
    const hub = spin(g, 'x', unit);
    hub.position.set(...position);
    cyl(hub, 0.13, 0.15, COLORS.dark, [0, 0, 0], 'x');
    for (let n = 0; n < 6; n += 1) {
      const blade = box(hub, [0.07, radius * 0.5, radius * 0.22], COLORS.steel, [0, Math.sin((n * Math.PI) / 3) * radius * 0.55, Math.cos((n * Math.PI) / 3) * radius * 0.55], 0.02);
      blade.rotation.x = -(n * Math.PI) / 3 + 0.35;
    }
    return hub;
  }

  /** The name plate on the tank. If no canvas is available it is a plain plate, so the scene still builds. */
  function plate(g, text, pos) {
    let material;
    let aspect = 3.2;
    try {
      if (!createCanvas) {
        throw new Error('no canvas');
      }
      const texture = labelTexture(THREE, text, { width: 512, height: 160, font: 'bold 64px sans-serif', color: '#254b53', background: '#e7eee9', createCanvas });
      aspect = texture.userData.aspect;
      material = new THREE.MeshBasicMaterial({ map: texture });
    } catch {
      material = new THREE.MeshBasicMaterial({ color: '#e7eee9' });
    }
    const object = new THREE.Mesh(new THREE.PlaneGeometry(0.25 * aspect, 0.25), material);
    object.position.set(...pos);
    object.userData.part = ownerOf(g);
    g.add(object);
    return object;
  }

  return { groups, spinners, group, mesh, box, cyl, ring, pipe, spin, fan, plate };
}
