/**
 * The one place that loads Three.js. The library is fetched on demand (the home page never downloads it) and the same
 * module is reused by every machine, so opening a second machine costs nothing extra.
 */
let pending = null;

/** Resolves to the "three" module namespace. A failed load is not remembered, so a retry can succeed. */
export function loadThree() {
  if (!pending) {
    pending = import('three').catch((error) => {
      pending = null;
      throw error;
    });
  }
  return pending;
}

/** True once a load has started or finished. Tests use it to prove the home page does not pull Three.js in. */
export function threeRequested() {
  return pending !== null;
}
