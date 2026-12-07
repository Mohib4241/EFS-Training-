/**
 * Owns everything a component starts, so leaving the page can stop all of it: event handlers, timers, animation frames,
 * subscriptions and Three.js resources. destroy() runs the cleanups newest first and is safe to call twice.
 */
let counter = 0;
const identities = new WeakMap();
const identify = (node) => {
  if (!node) {
    return 'none';
  }
  if (!identities.has(node)) {
    identities.set(node, ++counter);
  }
  return identities.get(node);
};

export default class Lifecycle {
  #cleanups = [];
  #bound = new Set();
  #destroyed = false;
  namespace = `.lc${++counter}`;

  get destroyed() {
    return this.#destroyed;
  }

  /** Register a cleanup function. Returns it, so callers can also run it early. */
  add(cleanup) {
    if (this.#destroyed) {
      cleanup();
      return cleanup;
    }
    this.#cleanups.push(cleanup);
    return cleanup;
  }

  /**
   * Bind a jQuery event. Binding the same target, event and selector twice is an error (no duplicate listeners).
   * on($target, 'click', handler)  or  on($target, 'click', '.row', handler)
   */
  on($target, events, selectorOrHandler, maybeHandler) {
    const delegated = typeof selectorOrHandler === 'string';
    const selector = delegated ? selectorOrHandler : null;
    const handler = delegated ? maybeHandler : selectorOrHandler;
    const names = events.split(/\s+/).filter(Boolean);
    names.forEach((name) => {
      const key = `${identify($target.get(0))}|${name}|${selector ?? ''}`;
      if (this.#bound.has(key)) {
        throw new Error(`Duplicate listener: ${name} ${selector ?? ''}`);
      }
      this.#bound.add(key);
      if (selector) {
        $target.on(`${name}${this.namespace}`, selector, handler);
      } else {
        $target.on(`${name}${this.namespace}`, handler);
      }
      this.add(() => {
        $target.off(`${name}${this.namespace}`);
        this.#bound.delete(key);
      });
    });
    return this;
  }

  /** Listen on a plain EventTarget (window, document, MediaQueryList). */
  listen(target, name, handler, options) {
    target.addEventListener(name, handler, options);
    this.#bound.add(handler);
    return this.add(() => {
      target.removeEventListener(name, handler, options);
      this.#bound.delete(handler);
    });
  }

  timeout(callback, ms) {
    const id = setTimeout(callback, ms);
    return this.add(() => clearTimeout(id));
  }

  interval(callback, ms) {
    const id = setInterval(callback, ms);
    return this.add(() => clearInterval(id));
  }

  frame(callback) {
    const id = requestAnimationFrame(callback);
    return this.add(() => cancelAnimationFrame(id));
  }

  /** Number of listeners still bound. Tests use it to prove nothing is left behind. */
  listenerCount() {
    return this.#bound.size;
  }

  destroy() {
    if (this.#destroyed) {
      return;
    }
    this.#destroyed = true;
    while (this.#cleanups.length > 0) {
      try {
        this.#cleanups.pop()();
      } catch (error) {
        console.error('Cleanup failed', error);
      }
    }
    this.#bound.clear();
  }
}
