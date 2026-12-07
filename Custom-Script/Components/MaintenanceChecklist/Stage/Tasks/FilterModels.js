import { finish } from '../../../Shared/Materials.js';

// The geometry of the filter wash: the filter, the tap, the sink, tray and rack, the water and the drips. Pure builders (THREE in,
// objects out); the scene in FilterTask.js decides when and where they move.
export const TRAY = [-0.5, 0, 0.22];
export const TRAY_SIZE = [0.38, 0.32];
export const SINK = [-1.06, 0.46, -0.55];
export const SINK_SIZE = [0.48, 0.36, 0.19]; // width, depth, height
export const TAP_RISE = [0.27, 0.23];
export const RACK = [-0.3, 0.52, -0.6];
export const RACK_SIZE = [0.4, 0.24];
export const WALL = -0.744;
export const SINK_FLOOR = SINK[1] - SINK_SIZE[2] + 0.006;
export const LEVER = [SINK[0], SINK[1] + TAP_RISE[0] + 0.03, -0.71];
export const SPOUT = [SINK[0], SINK[1] + TAP_RISE[1], SINK[2] - 0.02];
export const DRIP_FLOOR = { sink: SINK_FLOOR, rack: RACK[1] - 0.057, tray: 0.04, tank: 0.06 };
// the distance from the rim (where the fingers hold it) to the base, and the rim radius
export const SHAPE = Object.freeze({ textile: { depth: 0.25, rim: 0.162 }, caged: { depth: 0.242, rim: 0.12 } });
export const TAU = Math.PI * 2;
export const mesh = (THREE, geometry, material, parent, position = [0, 0, 0], rotation = [0, 0, 0]) => {
  const item = new THREE.Mesh(geometry, material);
  item.position.set(...position);
  item.rotation.set(...rotation);
  parent.add(item);
  return item;
};
export const standard = (THREE, color, roughness = 0.6, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...extra });
export const approach = (value, goal, dt, rate, reduced) => (reduced || Math.abs(goal - value) < 0.002 ? goal : value + (goal - value) * Math.min(1, dt * rate));

/** A pleated tube: the radius moves in and out around the axis. An open tube (a closed bottom is a separate disc). */
export function pleatedTube(THREE, radius, height, pleats, depth, { bottom = 0, taper = 0 } = {}) {
  const radial = pleats * 4;
  const rings = 8;
  const positions = [];
  const index = [];
  for (let j = 0; j <= rings; j += 1) {
    const v = j / rings;
    const base = radius * (1 - taper * (1 - v));
    for (let i = 0; i <= radial; i += 1) {
      const angle = (i / radial) * TAU;
      const r = base + depth * Math.abs(Math.sin((angle * pleats) / 2));
      positions.push(Math.cos(angle) * r, bottom + v * height, Math.sin(angle) * r);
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

/** The reusable filter. The local origin is the grip point on the rim; the filter hangs below it. */
export function buildFilter(THREE, caged) {
  const group = new THREE.Group();
  group.name = 'filter';
  const dust = standard(THREE, '#7a6a52', 1, { transparent: true, depthWrite: false, opacity: 1 });
  if (!caged) {
    const fabric = standard(THREE, '#b8d4dc', 0.95, { side: THREE.DoubleSide });
    const rim = standard(THREE, '#3a5960', 0.45, { metalness: 0.2 });
    mesh(THREE, pleatedTube(THREE, 0.14, 0.24, 18, 0.008, { bottom: -0.25, taper: 0.12 }), fabric, group);
    mesh(THREE, new THREE.CircleGeometry(0.124, 32), fabric, group, [0, -0.25, 0], [Math.PI / 2, 0, 0]);
    mesh(THREE, pleatedTube(THREE, 0.1415, 0.235, 18, 0.008, { bottom: -0.247, taper: 0.12 }), dust, group);
    mesh(THREE, new THREE.TorusGeometry(0.162, 0.007, 10, 48), rim, group, [0, -0.004, 0], [Math.PI / 2, 0, 0]);
    mesh(THREE, new THREE.CylinderGeometry(0.162, 0.146, 0.016, 48, 1, true), rim, group, [0, -0.012, 0]);
    return { group, fabric, dust, materials: [fabric, rim] };
  }
  const media = standard(THREE, '#f4f2e8', 0.92, { side: THREE.DoubleSide });
  const cage = standard(THREE, '#2a3d43', 0.5, { metalness: 0.25 });
  mesh(THREE, pleatedTube(THREE, 0.085, 0.21, 24, 0.012, { bottom: -0.23 }), media, group);
  for (let i = 0; i < 10; i += 1) {
    const angle = (i * TAU) / 10;
    mesh(THREE, new THREE.BoxGeometry(0.008, 0.22, 0.008), cage, group, [Math.cos(angle) * 0.103, -0.12, Math.sin(angle) * 0.103], [0, -angle, 0]);
  }
  [-0.06, -0.14, -0.22].forEach((y) => mesh(THREE, new THREE.TorusGeometry(0.103, 0.004, 6, 40), cage, group, [0, y, 0], [Math.PI / 2, 0, 0]));
  mesh(THREE, new THREE.CylinderGeometry(0.12, 0.105, 0.016, 40, 1, true), cage, group, [0, -0.004, 0]);
  mesh(THREE, new THREE.CylinderGeometry(0.105, 0.105, 0.012, 40), cage, group, [0, -0.236, 0]);
  mesh(THREE, pleatedTube(THREE, 0.0862, 0.2, 24, 0.012, { bottom: -0.225 }), dust, group);
  return { group, fabric: media, dust, materials: [cage, media] };
}

/** The tap lever (a movable part) and the fixed gooseneck tap on the wall. */
export function buildTap(THREE, parent) {
  const chrome = finish(THREE, 'steel', '#dfe7e8');
  const base = [SINK[0], SINK[1] + TAP_RISE[0], WALL];
  const reach = SPOUT[2] - base[2];
  const path = new THREE.CatmullRomCurve3([
    new THREE.Vector3(...base), new THREE.Vector3(base[0], base[1] + 0.012, base[2] + reach * 0.45),
    new THREE.Vector3(SPOUT[0], base[1] + 0.04 - 0.02, SPOUT[2] - 0.02), new THREE.Vector3(SPOUT[0], SPOUT[1] + 0.014, SPOUT[2]),
  ]);
  mesh(THREE, new THREE.TubeGeometry(path, 28, 0.014, 12), chrome, parent);
  mesh(THREE, new THREE.CylinderGeometry(0.03, 0.03, 0.03, 20), chrome, parent, [base[0], base[1], base[2] + 0.008], [Math.PI / 2, 0, 0]);
  const lever = new THREE.Group();
  lever.name = 'tap-lever';
  const material = finish(THREE, 'steel', '#dfe7e8');
  mesh(THREE, new THREE.CylinderGeometry(0.016, 0.016, 0.024, 14), material, lever);
  mesh(THREE, new THREE.BoxGeometry(0.018, 0.014, 0.085), material, lever, [0, 0.014, 0.036], [-0.25, 0, 0]);
  return { lever, materials: [material] };
}

/** The tray on the floor, the sink with its splashback, and the wire drying rack on wall brackets. */
export function buildFurniture(THREE, parent) {
  const steel = finish(THREE, 'steel', '#dfe6e7');
  const dark = standard(THREE, '#9eacaf', 0.4, { metalness: 0.5 });
  const tray = standard(THREE, '#cfd9d9', 0.35);
  const [tx, , tz] = TRAY;
  mesh(THREE, new THREE.BoxGeometry(TRAY_SIZE[0], 0.03, TRAY_SIZE[1]), tray, parent, [tx, 0.015, tz]);
  mesh(THREE, new THREE.BoxGeometry(TRAY_SIZE[0] - 0.04, 0.008, TRAY_SIZE[1] - 0.04), standard(THREE, '#b9c6c6', 0.4), parent, [tx, 0.034, tz]);

  const [x, y, z] = SINK;
  const [w, d, h] = SINK_SIZE;
  const t = 0.012;
  const floor = y - h;
  mesh(THREE, new THREE.BoxGeometry(w, t, d), dark, parent, [x, floor, z]);
  mesh(THREE, new THREE.BoxGeometry(w, h, t), steel, parent, [x, y - h / 2, z - d / 2]);
  mesh(THREE, new THREE.BoxGeometry(w, h, t), steel, parent, [x, y - h / 2, z + d / 2]);
  mesh(THREE, new THREE.BoxGeometry(t, h, d), steel, parent, [x - w / 2, y - h / 2, z]);
  mesh(THREE, new THREE.BoxGeometry(t, h, d), steel, parent, [x + w / 2, y - h / 2, z]);
  mesh(THREE, new THREE.BoxGeometry(w + 0.06, 0.32, 0.008), steel, parent, [x, y + 0.14, WALL]);
  mesh(THREE, new THREE.CylinderGeometry(0.022, 0.022, 0.004, 20), standard(THREE, '#4f5b5d', 0.4), parent, [x, floor + 0.008, z]);
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([i, j]) => mesh(THREE, new THREE.BoxGeometry(0.03, floor, 0.03), steel, parent, [x + i * (w / 2 - 0.03), floor / 2, z + j * (d / 2 - 0.03)]));

  const [rx, ry, rz] = RACK;
  const [rw, rd] = RACK_SIZE;
  const wire = finish(THREE, 'steel', '#c9d4d6');
  for (let i = 0; i <= 8; i += 1) {
    mesh(THREE, new THREE.CylinderGeometry(0.004, 0.004, rd, 8), wire, parent, [rx - rw / 2 + (i * rw) / 8, ry, rz], [Math.PI / 2, 0, 0]);
  }
  [-rd / 2, 0, rd / 2].forEach((dz) => mesh(THREE, new THREE.CylinderGeometry(0.005, 0.005, rw, 8), wire, parent, [rx, ry - 0.004, rz + dz], [0, 0, Math.PI / 2]));
  [-rw / 2 + 0.03, rw / 2 - 0.03].forEach((dx) => {
    mesh(THREE, new THREE.BoxGeometry(0.014, 0.014, rz + rd / 2 - WALL), wire, parent, [rx + dx, ry - 0.02, (rz + rd / 2 + WALL) / 2]);
    mesh(THREE, new THREE.BoxGeometry(0.012, 0.012, 0.2), wire, parent, [rx + dx, ry - 0.09, (rz + WALL) / 2 - 0.02], [0.8, 0, 0]);
  });
  mesh(THREE, new THREE.BoxGeometry(rw + 0.02, 0.006, rd + 0.02), wire, parent, [rx, ry - 0.06, rz]);
  mesh(THREE, new THREE.BoxGeometry(rw + 0.02, 0.024, 0.006), wire, parent, [rx, ry - 0.051, rz + rd / 2 + 0.01]);
}

/** Running water: a pale translucent column with bright slugs that fall down it, and a ripple where it lands. */
export function buildStream(THREE, parent) {
  const length = SPOUT[1] - SINK_FLOOR;
  const body = new THREE.Group();
  body.position.set(SPOUT[0], SINK_FLOOR, SPOUT[2]);
  const column = standard(THREE, '#dff4ff', 0.05, { transparent: true, opacity: 0, depthWrite: false, emissive: '#7cc8e0', emissiveIntensity: 0.18 });
  const streak = standard(THREE, '#ffffff', 0.05, { transparent: true, opacity: 0, depthWrite: false });
  mesh(THREE, new THREE.CylinderGeometry(0.0085, 0.0068, length, 14, 1, true), column, body, [0, length / 2, 0]);
  const slugs = Array.from({ length: 5 }, () => mesh(THREE, new THREE.CylinderGeometry(0.0095, 0.0095, 0.035, 10), streak, body));
  const ripple = standard(THREE, '#f2fbff', 0.2, { transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const splash = mesh(THREE, new THREE.RingGeometry(0.014, 0.05, 32), ripple, body, [0, 0.003, 0], [-Math.PI / 2, 0, 0]);
  parent.add(body);
  return {
    body,
    set(level, time, reduced) {
      body.visible = level > 0.02;
      column.opacity = 0.55 * level;
      streak.opacity = 0.7 * level;
      ripple.opacity = 0.55 * level;
      body.scale.set(1, 1, 1);
      slugs.forEach((slug, i) => {
        slug.position.y = length * (1 - ((reduced ? 0 : time * 0.9) + i / slugs.length) % 1);
      });
      splash.scale.setScalar(level * (1 + (reduced ? 0 : 0.25 * Math.sin(time * 31))));
    },
  };
}

/** Soft curls of moving air above the drying rack. */
export function buildAir(THREE, parent) {
  const material = standard(THREE, '#9fd3c4', 0.5, { transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const group = new THREE.Group();
  group.position.set(RACK[0], RACK[1] + 0.04, RACK[2] + 0.16);
  group.visible = false;
  for (let i = 0; i < 3; i += 1) {
    const points = Array.from({ length: 25 }, (_, k) => new THREE.Vector3((i - 1) * 0.09 + Math.sin((k / 24) * TAU * 1.5 + i) * 0.025, (k / 24) * 0.32, 0));
    mesh(THREE, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 40, 0.003, 5), material, group);
  }
  parent.add(group);
  return {
    set(level, time, reduced) {
      group.visible = level > 0.01;
      material.opacity = 0.55 * level * (reduced ? 1 : 0.65 + 0.35 * Math.sin(time * 3));
      group.position.y = RACK[1] + 0.04 + (reduced ? 0 : (time * 0.12) % 0.06);
    },
  };
}

/** A few drops that fall from the wet filter. update(dt, source) with { at, spread, floor, rate } while it drips, or null. */
export function buildDrips(THREE, parent) {
  const material = standard(THREE, '#d8f2fb', 0.05, { transparent: true, opacity: 0.8 });
  const geometry = new THREE.SphereGeometry(1, 8, 6);
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const drops = Array.from({ length: 6 }, (_, i) => {
    const item = mesh(THREE, geometry, material, parent);
    item.visible = false;
    return { item, wait: 0.15 + i * 0.21, live: false, v: 0, floor: 0 };
  });
  return {
    update(dt, source) {
      let busy = false;
      drops.forEach((drop) => {
        if (!drop.live) {
          drop.item.visible = false;
          if (!source) {
            return;
          }
          drop.wait -= dt * (source.rate ?? 1);
          busy = true;
          if (drop.wait > 0) {
            return;
          }
          const angle = random() * TAU;
          const r = Math.sqrt(random()) * source.spread;
          drop.live = true;
          drop.v = 0;
          drop.floor = source.floor;
          drop.item.position.set(source.at[0] + Math.cos(angle) * r, source.at[1], source.at[2] + Math.sin(angle) * r);
          drop.item.scale.setScalar(0.0035 + random() * 0.002);
        }
        drop.v += 9.8 * dt;
        drop.item.position.y -= drop.v * dt;
        busy = true;
        if (drop.item.position.y <= drop.floor) {
          drop.live = false;
          drop.wait = 0.2 + random() * 0.6;
        }
        drop.item.visible = drop.live;
      });
      return busy;
    },
  };
}
