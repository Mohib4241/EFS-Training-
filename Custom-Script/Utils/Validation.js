// Small pure checks used by state reducers and services. They never throw: they answer true or false.
export const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
export const inRange = (value, min, max) => isFiniteNumber(value) && value >= min && value <= max;
/** True when `value` sits on the grid min, min + step, min + 2 step ... (a small tolerance absorbs floating-point error). */
export const onStep = (value, min, step) => {
  if (!(step > 0)) {
    return true;
  }
  const count = (value - min) / step;
  return Math.abs(count - Math.round(count)) < 1e-6;
};
/** Text for an id in a message. Never throws, even for a Symbol or an object with no prototype. */
export const describeId = (id) => (typeof id === 'string' ? id : typeof id === 'number' || typeof id === 'boolean' ? String(id) : typeof id);
export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const isNonEmptyString = (value) => typeof value === 'string' && value.trim().length > 0;
export const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
export const isOneOf = (value, allowed) => allowed.includes(value);
export const isId = (value) => typeof value === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(value);

/** Returns the list of problems with `object`, one string each. An empty list means it is valid. */
export function missingFields(object, fields) {
  if (!isPlainObject(object)) {
    return ['not an object'];
  }
  return fields.filter((field) => object[field] === undefined || object[field] === null).map((field) => `missing "${field}"`);
}
