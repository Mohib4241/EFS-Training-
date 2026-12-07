import { FLOOR } from './Hyper2000BConfig.js';

/**
 * The floor the scrubber cleans: a light tiled floor with dirt on it. The brush rubs the dirt off and leaves it wet; the rear
 * squeegee wipes the wet film dry. This file holds the pure model (two grids of numbers) and the code that turns them into pixels,
 * so the behaviour can be tested without a canvas or WebGL. The pixels go to a DataTexture, so no canvas is needed either.
 *
 * Floor coordinates: x and z in metres, the middle of the floor is (0, 0). Grid column = (x + width / 2) * pixelsPerMetre and
 * grid row = (z + depth / 2) * pixelsPerMetre.
 */
const BASE_LIGHT = [221, 226, 223];
const BASE_ALT = [214, 220, 218];
const GROUT = [196, 203, 201];
const SOIL = [96, 74, 48];
const WATER = [150, 196, 214];

export function createFloorModel({ width = FLOOR.width, depth = FLOOR.depth, pixelsPerMetre = FLOOR.pixelsPerMetre, seed = FLOOR.seed } = {}) {
  const columns = Math.round(width * pixelsPerMetre);
  const rows = Math.round(depth * pixelsPerMetre);
  const dirt = new Float32Array(columns * rows);
  const wet = new Float32Array(columns * rows);
  let initialDirt = 1;
  let dirty = null;

  const column = (x) => (x + width / 2) * pixelsPerMetre;
  const row = (z) => (z + depth / 2) * pixelsPerMetre;
  const mark = (x0, y0, x1, y1) => {
    const box = { x0: Math.max(0, Math.floor(x0)), y0: Math.max(0, Math.floor(y0)), x1: Math.min(columns - 1, Math.ceil(x1)), y1: Math.min(rows - 1, Math.ceil(y1)) };
    if (box.x1 < box.x0 || box.y1 < box.y0) {
      return null;
    }
    dirty = dirty ? { x0: Math.min(dirty.x0, box.x0), y0: Math.min(dirty.y0, box.y0), x1: Math.max(dirty.x1, box.x1), y1: Math.max(dirty.y1, box.y1) } : box;
    return box;
  };

  /** Dirt back on the floor, the same every time: scuffs, smudges, grit and a few footprints of grey traffic dirt. */
  function soil() {
    dirt.fill(0);
    wet.fill(0);
    let state = seed;
    const random = () => {
      state = (state * 16807) % 2147483647;
      return state / 2147483647;
    };
    const scale = pixelsPerMetre / 110;
    const blob = (cx, cy, rx, ry, angle, alpha, soft) => {
      const reach = Math.max(rx, ry);
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      for (let y = Math.max(0, Math.floor(cy - reach)); y <= Math.min(rows - 1, Math.ceil(cy + reach)); y += 1) {
        for (let x = Math.max(0, Math.floor(cx - reach)); x <= Math.min(columns - 1, Math.ceil(cx + reach)); x += 1) {
          const u = ((x - cx) * cos + (y - cy) * sin) / rx;
          const v = ((y - cy) * cos - (x - cx) * sin) / ry;
          const d = Math.hypot(u, v);
          if (d < 1) {
            const index = y * columns + x;
            dirt[index] = Math.min(1, dirt[index] + alpha * (soft ? 1 - d : 1));
          }
        }
      }
    };
    for (let n = 0; n < 90; n += 1) {
      const cx = random() * columns;
      const cy = random() * rows;
      const r = (0.05 + random() * 0.17) * pixelsPerMetre;
      const ratio = 0.5 + random() * 0.5;
      blob(cx, cy, r, r * ratio, random() * 3, 0.22 + random() * 0.25, true);
    }
    for (let n = 0; n < 1400; n += 1) {
      const x = random() * columns;
      const y = random() * rows;
      const size = (1 + random() * 2) * Math.max(1, scale);
      blob(x, y, size, size, 0, 0.35 + random() * 0.45, false);
    }
    for (let n = 0; n < 26; n += 1) {
      blob(columns * 0.2 + n * columns * 0.024, rows * (0.3 + 0.4 * Math.sin(n * 0.5)), 9 * scale, 5 * scale, 0.4, 0.12 + random() * 0.1, false);
    }
    initialDirt = dirt.reduce((sum, value) => sum + value, 0) || 1;
    mark(0, 0, columns, rows);
  }
  soil();

  /**
   * One step of cleaning. brush = {x, z, r} (the disc); squeegee = {x, z, yaw, half, thick} (the blade, `half` is half its width).
   * jobs = {scrub, wetting, drying}: no brush means no scrubbing, no solution means no wet film, no suction means it stays wet.
   */
  function clean(brush, squeegee, { scrub = true, wetting = true, drying = true } = {}) {
    if (scrub || wetting) {
      const cx = column(brush.x);
      const cy = row(brush.z);
      const r = brush.r * pixelsPerMetre;
      const box = mark(cx - r, cy - r, cx + r, cy + r);
      if (box) {
        for (let y = box.y0; y <= box.y1; y += 1) {
          for (let x = box.x0; x <= box.x1; x += 1) {
            const distance = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
            const index = y * columns + x;
            if (scrub && distance <= r) {
              dirt[index] = 0;
            }
            if (wetting && distance <= r * 0.96) {
              wet[index] = 1 - (1 - wet[index]) * 0.5;
            }
          }
        }
      }
    }
    if (drying) {
      const half = squeegee.half * pixelsPerMetre;
      const thick = (squeegee.thick ?? 0.08) * pixelsPerMetre;
      const sx = column(squeegee.x);
      const sy = row(squeegee.z);
      const reach = Math.hypot(half, thick);
      const box = mark(sx - reach, sy - reach, sx + reach, sy + reach);
      if (box) {
        const sin = Math.sin(squeegee.yaw);
        const cos = Math.cos(squeegee.yaw);
        for (let y = box.y0; y <= box.y1; y += 1) {
          for (let x = box.x0; x <= box.x1; x += 1) {
            const dx = x + 0.5 - sx;
            const dy = y + 0.5 - sy;
            const along = dx * cos - dy * sin; // along the blade
            const across = dx * sin + dy * cos; // along the heading
            if (Math.abs(along) <= half && Math.abs(across) <= thick) {
              wet[y * columns + x] = 0;
            }
          }
        }
      }
    }
  }

  const sum = (grid) => grid.reduce((total, value) => total + value, 0);
  return {
    width, depth, pixelsPerMetre, columns, rows, dirt, wet,
    clean,
    reset: soil,
    /** The part of the starting dirt that is still on the floor (1 = untouched, 0 = spotless). */
    dirtLeft: () => sum(dirt) / initialDirt,
    /** The share of the floor that is wet right now. */
    wetShare: () => wet.reduce((count, value) => count + (value > 0.05 ? 1 : 0), 0) / wet.length,
    /** The pixels changed since the last call, as {x0, y0, x1, y1}, or null. */
    takeDirty() {
      const box = dirty;
      dirty = null;
      return box;
    },
    cell: (x, z) => {
      const c = Math.floor(column(x));
      const r = Math.floor(row(z));
      return c >= 0 && r >= 0 && c < columns && r < rows ? { dirt: dirt[r * columns + c], wet: wet[r * columns + c] } : null;
    },
  };
}

const mix = (a, b, t) => a + (b - a) * t;

/** Write the floor's colours into `rgba` (a Uint8Array of columns*rows*4, top row of the texture first). Only the `box` is repainted. */
export function paintFloor(model, rgba, box = { x0: 0, y0: 0, x1: model.columns - 1, y1: model.rows - 1 }) {
  const { columns, rows, dirt, wet, pixelsPerMetre } = model;
  const tile = Math.max(2, Math.round(FLOOR.tile * pixelsPerMetre));
  for (let y = box.y0; y <= box.y1; y += 1) {
    const textureRow = rows - 1 - y; // texture row 0 is the far edge (-z) at the top, so flip
    for (let x = box.x0; x <= box.x1; x += 1) {
      const index = y * columns + x;
      const tx = Math.floor(x / tile);
      const ty = Math.floor(y / tile);
      const base = x % tile === 0 || y % tile === 0 ? GROUT : (tx + ty) % 2 ? BASE_ALT : BASE_LIGHT;
      const soil = Math.min(1, dirt[index] * 0.95);
      const sheen = wet[index] * 0.42;
      const out = (textureRow * columns + x) * 4;
      for (let c = 0; c < 3; c += 1) {
        const dry = mix(base[c], SOIL[c], soil);
        rgba[out + c] = Math.round(mix(dry, WATER[c], sheen));
      }
      rgba[out + 3] = 255;
    }
  }
}

/** A floor patch for the scene: a flat disc textured from the model. Returns {group, update(), dispose()}. */
export function createFloorView(THREE, model) {
  const rgba = new Uint8Array(model.columns * model.rows * 4);
  paintFloor(model, rgba);
  model.takeDirty();
  const texture = new THREE.DataTexture(rgba, model.columns, model.rows, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  const material = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.55, metalness: 0.02 });
  const patch = new THREE.Mesh(new THREE.CircleGeometry(0.5, 96), material);
  patch.scale.set(model.width, model.depth, 1);
  patch.rotation.x = -Math.PI / 2;
  patch.position.y = 0.002;
  patch.receiveShadow = true;
  patch.userData.floor = true;
  const group = new THREE.Group();
  group.add(patch);
  return {
    group,
    /** Repaint what the model changed. Returns true if the picture changed. */
    update() {
      const box = model.takeDirty();
      if (!box) {
        return false;
      }
      paintFloor(model, rgba, box);
      texture.needsUpdate = true;
      return true;
    },
  };
}
