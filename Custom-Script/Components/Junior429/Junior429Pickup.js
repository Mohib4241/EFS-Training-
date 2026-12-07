import { MARKERS } from './Junior429Config.js';

/**
 * The virtual pickup markers (dust when dry, liquid when wet). Pure and plain: a marker is {id, x, z, collected}. The tool's
 * footprint collects the markers it passes over. The numbers are for practice only; no cleaning rate is implied.
 */
export function createMarkers(count = MARKERS.count) {
  if (!Number.isInteger(count) || count < 1 || count > 500) {
    throw new RangeError('Marker count must be a whole number from 1 to 500');
  }
  return Array.from({ length: count }, (_unused, id) => ({
    id, x: 1.05 + (id % MARKERS.columns) * 0.115, z: 1 + Math.floor(id / MARKERS.columns) * 0.15, collected: false,
  }));
}

/** The width of the tool footprint for a pickup mode. */
export const footprintWidth = (mode) => (mode === 'wet' ? MARKERS.wetWidth : MARKERS.dryWidth);

/**
 * Collect the markers under a rectangle centred at (x, z). Returns the same array when nothing changed, otherwise a new one.
 * Bad input throws, so a wrong number can never silently collect everything.
 */
export function collectMarkers(markers, { x, z, width, depth = MARKERS.depth, active = false }) {
  if (!Array.isArray(markers)) {
    throw new TypeError('Markers must be a list');
  }
  if (![x, z, width, depth].every(Number.isFinite) || width <= 0 || depth <= 0) {
    throw new RangeError('The tool footprint needs finite numbers and a size above zero');
  }
  if (!active) {
    return markers;
  }
  let changed = false;
  const next = markers.map((marker) => {
    const inside = Math.abs(marker.x - x) <= width / 2 && Math.abs(marker.z - z) <= depth / 2;
    if (marker.collected || !inside) {
      return marker;
    }
    changed = true;
    return { ...marker, collected: true };
  });
  return changed ? next : markers;
}

export const countCollected = (markers) => markers.filter((marker) => marker.collected).length;
