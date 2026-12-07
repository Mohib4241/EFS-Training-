// jQuery is loaded once, on demand, so it is a separate download and not part of the page's first code.
// Components call `$(...)`; boot (app.js) awaits `loadJQuery()` before anything is mounted.
let instance = null;
let loading = null;

export function loadJQuery() {
  if (instance) {
    return Promise.resolve(instance);
  }
  loading ??= import('jquery').then((module) => {
    instance = module.default;
    return instance;
  });
  return loading;
}

/** The jQuery function. Throws a clear error if it is used before loadJQuery() finished. */
export function jq() {
  if (!instance) {
    throw new Error('jQuery is not loaded yet: await loadJQuery() first.');
  }
  return instance;
}

export const $ = (...args) => jq()(...args);

/** Test hook: give the module a jQuery built for another window (jsdom). */
export function useJQuery(value) {
  instance = value;
  loading = value ? Promise.resolve(value) : null;
}
