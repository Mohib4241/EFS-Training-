import Store from '../Shared/Store.js';

/**
 * What a practice panel talks to: { getState(), dispatch(action) -> {ok, reason?}, subscribe(callback) -> unsubscribe, reset() }.
 * The screen gives its panels a controller over the screen's own state. A page that embeds a panel on its own (a machine page showing
 * the observation panel) uses a private one: a small private store that holds only that task's practice state.
 * createLocalControllerFor({ initialPractice, reducePractice }) builds it over one set of rules.
 */
export const createLocalControllerFor = ({ initialPractice: initial, reducePractice: reduce }) => (plan, lifecycle) => {
  const store = new Store((state, action) => (action.type === 'reset' ? initial(plan) : reduce(state, action, plan)), () => initial(plan));
  lifecycle.add(() => store.destroy());
  return {
    getState: () => store.getState(),
    dispatch: (action) => store.dispatch(action),
    subscribe: (callback) => store.subscribe(callback),
    reset: () => store.dispatch({ type: 'reset' }),
  };
};
