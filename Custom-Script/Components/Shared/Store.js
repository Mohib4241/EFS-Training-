/**
 * One authoritative state per module. State only changes through `dispatch(action)`, and the reducer decides if the action is
 * allowed. A reducer returns the next state, or `reject('why')` to refuse the action (the state then stays exactly as it was).
 */
class Rejection {
  constructor(reason) {
    this.reason = reason;
  }
}

export const reject = (reason) => new Rejection(reason);

export default class Store {
  #reducer;
  #initial;
  #state;
  #listeners = new Set();
  #destroyed = false;
  #pending = [];
  #notifying = false;

  /**
   * @param {(state: object, action: {type: string}) => object|Rejection} reducer  pure; must not change `state`
   * @param {() => object} createInitial  returns a fresh initial state (used again by reset())
   */
  constructor(reducer, createInitial) {
    this.#reducer = reducer;
    this.#initial = createInitial;
    this.#state = Object.freeze(createInitial());
  }

  getState() {
    return this.#state;
  }

  /** @returns {{ok: boolean, state: object, reason?: string}} */
  dispatch(action) {
    if (this.#destroyed) {
      return { ok: false, state: this.#state, reason: 'store destroyed' };
    }
    if (!action || typeof action.type !== 'string') {
      return { ok: false, state: this.#state, reason: 'action needs a type' };
    }
    const next = this.#reducer(this.#state, action);
    if (next instanceof Rejection) {
      return { ok: false, state: this.#state, reason: next.reason };
    }
    if (next !== this.#state) {
      this.#state = Object.freeze(next);
      this.#notify(this.#state, action);
    }
    return { ok: true, state: this.#state };
  }

  /** @returns {() => void} unsubscribe */
  subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  reset() {
    if (this.#destroyed) {
      return this.#state;
    }
    this.#state = Object.freeze(this.#initial());
    this.#notify(this.#state, { type: 'reset' });
    return this.#state;
  }

  /** Delivers every state to every listener in order. A throwing listener is reported and never starves the others. */
  #notify(state, action) {
    this.#pending.push([state, action]);
    if (this.#notifying) {
      return;
    }
    this.#notifying = true;
    try {
      while (this.#pending.length > 0) {
        const [nextState, nextAction] = this.#pending.shift();
        [...this.#listeners].forEach((listener) => {
          try {
            listener(nextState, nextAction);
          } catch (error) {
            console.error('Store listener failed', error);
          }
        });
      }
    } finally {
      this.#notifying = false;
    }
  }

  listenerCount() {
    return this.#listeners.size;
  }

  destroy() {
    this.#destroyed = true;
    this.#pending = [];
    this.#listeners.clear();
  }
}
