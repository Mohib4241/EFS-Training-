import { DUST } from './Junior103Config.js';

/** Dust pickup demonstration. Positions are illustrative scene coordinates and the count is markers, not cleaning efficiency. */
export function createDust(count = DUST.count) {
  return Array.from({ length: count }, (_unused, id) => ({
    id, x: 1.05 + (id % 5) * 0.115, z: 1 + Math.floor(id / 5) * 0.15, collected: false,
  }));
}

/**
 * Mark the markers under the tool's footprint as collected. Returns the SAME array when nothing changed, a new one when something was.
 * Invalid input throws, so a state reducer must check it first.
 */
export function collectDust(dust, { x, z, width = 0.65, depth = 0.3, active = false } = {}) {
  if (!Array.isArray(dust)) {
    throw new TypeError('Dust must be an array');
  }
  if (![x, z, width, depth].every(Number.isFinite) || width <= 0 || depth <= 0) {
    throw new RangeError('Invalid nozzle footprint');
  }
  if (typeof active !== 'boolean') {
    throw new TypeError('Active must be a boolean');
  }
  if (dust.some((point) => !point || ![point.x, point.z].every(Number.isFinite) || typeof point.collected !== 'boolean')) {
    throw new TypeError('Invalid dust point');
  }
  if (!active) {
    return dust;
  }
  let changed = false;
  const next = dust.map((point) => {
    if (point.collected || point.x < x - width / 2 || point.x > x + width / 2 || point.z < z - depth / 2 || point.z > z + depth / 2) {
      return point;
    }
    changed = true;
    return { ...point, collected: true };
  });
  return changed ? next : dust;
}

export const countCollected = (dust) => dust.filter((point) => point.collected).length;
