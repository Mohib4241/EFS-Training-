import { finish } from '../../../Shared/Materials.js';

// The geometry of the wet-filter wash: the filter, the tray, the sink, the rack, the airflow, the stream and the drips. Pure builders
// (THREE in, objects out); the scene in WetFilterTask.js decides when and where they move.
export const DRY_COLOR = '#f4f2e8';
const approach = (value, goal, step) => (Math.abs(goal - value) <= step ? goal : value + Math.sign(goal - value) * step);
export const TAU = Math.PI * 2;
export const TRAY = Object.freeze({ x: -0.5, z: 0.2, w: 0.38, d: 0.32 });
export const SINK = Object.freeze({ x: -1.05, y: 0.46, z: -0.55, w: 0.44, d: 0.36, h: 0.19 });
export const SINK_FLOOR = SINK.y - SINK.h + 0.006;
export const TAP_RISE = Object.freeze([0.27, 0.23]);
export const LEVER = Object.freeze([SINK.x, SINK.y + TAP_RISE[0] + 0.03, -0.71]);
export const RACK = Object.freeze({ x: -0.38, y: 0.52, z: -0.6, w: 0.36, d: 0.22 });
export const RACK_TRAY_Y = RACK.y - 0.057;
export const WALL = -0.744;
export const DEPTH = 0.242; // rim (where it is held) to the base of the filter
export const RIM = 0.12; // radius of the rim, so the grip point is the front of the rim
export const LIFT = Object.freeze({ remove: 0.14, wash: 0.28, rack: 0.12, fit: 0.14 });
/** A number that glides toward a goal (rate is "units per second"); under reduced motion it jumps. */
export function level(value = 0) {
  return {
    value,
    goal: value,
    step(amount) {
      this.value = approach(this.value, this.goal, amount);
      return this.value !== this.goal;
    },
    snap() {
      this.value = this.goal;
    },
  };
}

export function mesh(THREE, geometry, material, parent, [x, y, z] = [0, 0, 0], [rx, ry, rz] = [0, 0, 0]) {
  const item = new THREE.Mesh(geometry, material);
  item.position.set(x, y, z);
  item.rotation.set(rx, ry, rz);
  parent.add(item);
  return item;
}

/** A tube whose radius ripples around the axis (pleats), open at the top. Position and normals only. */
export function pleatedTube(THREE, radius, height, pleats, depth, bottom) {
  const radial = pleats * 4;
  const rings = 4;
  const positions = [];
  const index = [];
  for (let j = 0; j <= rings; j += 1) {
    for (let i = 0; i <= radial; i += 1) {
      const angle = (i / radial) * TAU;
      const r = radius + depth * Math.abs(Math.sin((angle * pleats) / 2));
      positions.push(Math.cos(angle) * r, bottom + (j / rings) * height, Math.sin(angle) * r);
    }
  }
  for (let j = 0; j < rings; j += 1) {
    for (let i = 0; i < radial; i += 1) {
      const a = j * (radial + 1) + i;
      const b = a + radial + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** The caged filter. Its origin is the top of the rim; it hangs below. */
export function buildFilter(THREE) {
  const group = new THREE.Group();
  group.name = 'wet-filter';
  const media = new THREE.MeshStandardMaterial({ color: DRY_COLOR, roughness: 0.92, side: THREE.DoubleSide });
  const cage = new THREE.MeshStandardMaterial({ color: '#2a3d43', roughness: 0.5, metalness: 0.25 });
  const dust = new THREE.MeshStandardMaterial({ color: '#7a6648', roughness: 1, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
  mesh(THREE, pleatedTube(THREE, 0.085, 0.21, 24, 0.012, -0.23), media, group);
  mesh(THREE, new THREE.CircleGeometry(0.085, 32), media, group, [0, -0.23, 0], [Math.PI / 2, 0, 0]);
  const dustSkin = mesh(THREE, pleatedTube(THREE, 0.0862, 0.2, 24, 0.012, -0.225), dust, group);
  const bar = new THREE.BoxGeometry(0.008, 0.22, 0.008);
  for (let i = 0; i < 10; i += 1) {
    const angle = (i * TAU) / 10;
    mesh(THREE, bar, cage, group, [Math.cos(angle) * 0.103, -0.12, Math.sin(angle) * 0.103], [0, -angle, 0]);
  }
  const ring = new THREE.TorusGeometry(0.103, 0.004, 6, 40);
  [-0.06, -0.14, -0.22].forEach((y) => mesh(THREE, ring, cage, group, [0, y, 0], [Math.PI / 2, 0, 0]));
  const flange = [[0.03, -0.012], [0.118, -0.012], [0.12, 0], [0.104, 0.004], [0.03, 0.004]].map(([r, y]) => new THREE.Vector2(r, y));
  mesh(THREE, new THREE.LatheGeometry(flange, 48), cage, group);
  mesh(THREE, new THREE.CylinderGeometry(0.105, 0.105, 0.012, 40), cage, group, [0, -0.236, 0]);
  return { group, media, cage, dust, dustSkin, materials: [media, cage] };
}

/** The inspection tray on the floor. */
export function buildTray(THREE, parent) {
  const steel = finish(THREE, 'steel', '#cfd9d9');
  const lining = finish(THREE, 'lacquer', '#b9c6c6');
  mesh(THREE, new THREE.BoxGeometry(TRAY.w, 0.03, TRAY.d), steel, parent, [TRAY.x, 0.015, TRAY.z]);
  mesh(THREE, new THREE.BoxGeometry(TRAY.w - 0.04, 0.01, TRAY.d - 0.04), lining, parent, [TRAY.x, 0.0295, TRAY.z]);
}

/** A steel utility sink on legs against the wall, with a wall tap. Returns the spout tip and the (movable) lever. */
export function buildSink(THREE, parent, root) {
  const steel = finish(THREE, 'steel', '#dfe6e7');
  const basin = finish(THREE, 'lacquer', '#9eacaf');
  const dark = finish(THREE, 'rubber');
  const chrome = finish(THREE, 'steel', '#dfe7e8');
  const { x, y, z, w, d, h } = SINK;
  const t = 0.012;
  const floor = y - h;
  mesh(THREE, new THREE.BoxGeometry(w, t, d), basin, parent, [x, floor, z]);
  mesh(THREE, new THREE.BoxGeometry(w, h, t), steel, parent, [x, y - h / 2, z - d / 2]);
  mesh(THREE, new THREE.BoxGeometry(w, h, t), steel, parent, [x, y - h / 2, z + d / 2]);
  [-1, 1].forEach((side) => mesh(THREE, new THREE.BoxGeometry(t, h, d), steel, parent, [x + (side * w) / 2, y - h / 2, z]));
  mesh(THREE, new THREE.CylinderGeometry(0.009, 0.009, w + 0.018, 10), steel, parent, [x, y, z + d / 2], [0, 0, Math.PI / 2]);
  [-1, 1].forEach((side) => mesh(THREE, new THREE.CylinderGeometry(0.009, 0.009, d, 10), steel, parent, [x + (side * w) / 2, y, z], [Math.PI / 2, 0, 0]));
  mesh(THREE, new THREE.BoxGeometry(w + 0.06, 0.32, 0.008), steel, parent, [x, y + 0.14, WALL]);
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([i, j]) => mesh(THREE, new THREE.BoxGeometry(0.03, floor, 0.03), steel, parent, [x + i * (w / 2 - 0.03), floor / 2, z + j * (d / 2 - 0.03)]));
  mesh(THREE, new THREE.CircleGeometry(0.022, 20), dark, parent, [x, floor + t / 2 + 0.0015, z], [-Math.PI / 2, 0, 0]);
  const base = [x, y + TAP_RISE[0], WALL];
  const spout = [x, y + TAP_RISE[1], z - 0.02];
  const reach = spout[2] - base[2];
  const path = new THREE.CatmullRomCurve3([new THREE.Vector3(...base), new THREE.Vector3(x, base[1] + 0.012, base[2] + reach * 0.45),
    new THREE.Vector3(x, base[1] + 0.04, spout[2] - 0.02), new THREE.Vector3(x, spout[1] + 0.014, spout[2])]);
  mesh(THREE, new THREE.TubeGeometry(path, 28, 0.014, 12), chrome, parent);
  mesh(THREE, new THREE.CylinderGeometry(0.03, 0.03, 0.03, 20), chrome, parent, [base[0], base[1], base[2] + 0.008], [Math.PI / 2, 0, 0]);
  mesh(THREE, new THREE.CylinderGeometry(0.016, 0.013, 0.016, 14), chrome, parent, [spout[0], spout[1] + 0.008, spout[2]]);
  const lever = new THREE.Group();
  lever.name = 'tap-lever';
  const leverMaterial = finish(THREE, 'steel', '#dfe7e8');
  mesh(THREE, new THREE.CylinderGeometry(0.016, 0.016, 0.024, 14), leverMaterial, lever);
  mesh(THREE, new THREE.BoxGeometry(0.018, 0.014, 0.085), leverMaterial, lever, [0, 0.014, 0.036], [-0.25, 0, 0]);
  root.add(lever);
  return { spoutTip: spout, lever, leverMaterial };
}

/** A wire drying rack on wall brackets, with a drip tray under the bars. */
export function buildRack(THREE, parent) {
  const steel = finish(THREE, 'steel', '#c9d4d6');
  const { x, y, z, w, d } = RACK;
  const rod = new THREE.CylinderGeometry(0.004, 0.004, d, 8);
  for (let i = 0; i <= 8; i += 1) {
    mesh(THREE, rod, steel, parent, [x - w / 2 + (i * w) / 8, y, z], [Math.PI / 2, 0, 0]);
  }
  const rail = new THREE.CylinderGeometry(0.005, 0.005, w, 8);
  [-d / 2, 0, d / 2].forEach((dz) => mesh(THREE, rail, steel, parent, [x, y - 0.004, z + dz], [0, 0, Math.PI / 2]));
  [-w / 2 + 0.03, w / 2 - 0.03].forEach((dx) => {
    mesh(THREE, new THREE.BoxGeometry(0.014, 0.014, z + d / 2 - WALL), steel, parent, [x + dx, y - 0.02, (z + d / 2 + WALL) / 2]);
    mesh(THREE, new THREE.BoxGeometry(0.012, 0.012, 0.2), steel, parent, [x + dx, y - 0.09, (z + WALL) / 2 - 0.02], [0.8, 0, 0]);
  });
  mesh(THREE, new THREE.BoxGeometry(w + 0.02, 0.006, d + 0.02), steel, parent, [x, y - 0.06, z]);
  mesh(THREE, new THREE.BoxGeometry(w + 0.02, 0.024, 0.006), steel, parent, [x, y - 0.051, z + d / 2 + 0.01]);
  [-1, 1].forEach((side) => mesh(THREE, new THREE.BoxGeometry(0.006, 0.024, d + 0.02), steel, parent, [x + (side * w) / 2 + side * 0.01, y - 0.051, z]));
}

/** Soft rising curls over the rack while the filter air-dries. */
export function buildAirflow(THREE, parent) {
  const material = new THREE.MeshBasicMaterial({ color: '#9fd3c4', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const curls = new THREE.Group();
  for (let i = 0; i < 3; i += 1) {
    const points = [];
    for (let k = 0; k <= 24; k += 1) {
      const v = k / 24;
      points.push(new THREE.Vector3((i - 1) * 0.09 + Math.sin(v * TAU * 1.5 + i) * 0.025, v * 0.32, 0));
    }
    mesh(THREE, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 40, 0.003, 5), material, curls);
  }
  const home = [RACK.x, RACK.y + 0.04, RACK.z + 0.16];
  curls.position.set(...home);
  curls.visible = false;
  parent.add(curls);
  return { curls, material, home };
}

/** The stream from the tap and the splash where it lands. */
export function buildStream(THREE, parent, top) {
  const length = top[1] - SINK_FLOOR;
  const material = new THREE.MeshStandardMaterial({ color: '#dff4fb', roughness: 0.1, transparent: true, opacity: 0, depthWrite: false, emissive: '#7cc8e0', emissiveIntensity: 0.18 });
  const column = mesh(THREE, new THREE.CylinderGeometry(0.0085, 0.0068, length, 14, 1, true), material, parent, [top[0], (top[1] + SINK_FLOOR) / 2, top[2]]);
  const splashMaterial = new THREE.MeshBasicMaterial({ color: '#f2fbff', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const splash = mesh(THREE, new THREE.RingGeometry(0.014, 0.05, 32).rotateX(-Math.PI / 2), splashMaterial, parent, [top[0], SINK_FLOOR + 0.002, top[2]]);
  column.visible = false;
  splash.visible = false;
  return { column, splash, material, splashMaterial };
}

/** A few drops falling from the wet filter (one draw call). Deterministic, so a replay looks the same. */
export function buildDrips(THREE, parent, count = 7) {
  const material = new THREE.MeshStandardMaterial({ color: '#d8f2fb', roughness: 0.04, transparent: true, opacity: 0.8 });
  const drops = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), material, count);
  drops.frustumCulled = false;
  parent.add(drops);
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const shown = new THREE.Matrix4();
  const list = Array.from({ length: count }, (_, i) => ({ wait: 0.15 + i * 0.21, live: false, x: 0, y: 0, z: 0, v: 0, floor: 0, size: 0 }));
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  list.forEach((_, i) => drops.setMatrixAt(i, hidden));
  let active = false;
  return {
    drops,
    /** source: { at: [x, y, z], spread, floor, rate } while it drips, or null to let the last drops fall. Returns true while any drop moves. */
    update(dt, source) {
      if (!source && !active) {
        return false;
      }
      active = false;
      list.forEach((drop, i) => {
        if (!drop.live) {
          if (!source) {
            drops.setMatrixAt(i, hidden);
            return;
          }
          drop.wait -= dt * (source.rate ?? 1);
          if (drop.wait > 0) {
            drops.setMatrixAt(i, hidden);
            active = true;
            return;
          }
          const angle = random() * TAU;
          const radius = Math.sqrt(random()) * source.spread;
          Object.assign(drop, { live: true, x: source.at[0] + Math.cos(angle) * radius, y: source.at[1], z: source.at[2] + Math.sin(angle) * radius, v: 0, floor: source.floor, size: 0.0035 + random() * 0.002 });
        }
        drop.v += 9.8 * dt;
        drop.y -= drop.v * dt;
        active = true;
        if (drop.y <= drop.floor) {
          Object.assign(drop, { live: false, wait: 0.2 + random() * 0.6 });
          drops.setMatrixAt(i, hidden);
          return;
        }
        drops.setMatrixAt(i, shown.makeScale(drop.size, drop.size * (1 + Math.min(1.6, drop.v * 0.6)), drop.size).setPosition(drop.x, drop.y, drop.z));
      });
      drops.instanceMatrix.needsUpdate = true;
      return active;
    },
  };
}
