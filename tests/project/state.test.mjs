import test from 'node:test';
import assert from 'node:assert/strict';
import Store, { reject } from '../../Custom-Script/Components/Shared/Store.js';

const counter = () => new Store((state, action) => {
  if (action.type === 'add') {
    return Number.isFinite(action.by) ? { ...state, n: state.n + action.by } : reject('by must be a number');
  }
  return state;
}, () => ({ n: 0 }));

test('state changes only through dispatch and the state is frozen', () => {
  const store = counter();
  assert.deepEqual(store.dispatch({ type: 'add', by: 2 }).state, { n: 2 });
  assert.throws(() => { 'use strict'; store.getState().n = 9; }, TypeError);
});

test('a rejected action leaves the state exactly as it was and tells the caller why', () => {
  const store = counter();
  const before = store.getState();
  const result = store.dispatch({ type: 'add', by: Number.NaN });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'by must be a number');
  assert.equal(store.getState(), before);
  assert.equal(store.dispatch({ type: 'nothing' }).ok, true);
  assert.equal(store.dispatch(null).ok, false);
  assert.equal(store.dispatch({}).ok, false);
});

test('subscribers hear changes only, unsubscribe works, reset restores a fresh state, destroy refuses further actions', () => {
  const store = counter();
  const heard = [];
  const stop = store.subscribe((state) => heard.push(state.n));
  store.dispatch({ type: 'add', by: 1 });
  store.dispatch({ type: 'nothing' });
  store.dispatch({ type: 'add', by: Number.POSITIVE_INFINITY });
  assert.deepEqual(heard, [1]);
  store.reset();
  assert.deepEqual(store.getState(), { n: 0 });
  stop();
  assert.equal(store.listenerCount(), 0);
  store.destroy();
  assert.equal(store.dispatch({ type: 'add', by: 1 }).ok, false);
});

test('Megger and the single-phase motor share one set of input rules', async () => {
  const shared = await import('../../Custom-Script/Components/Shared/ExperimentInput.js');
  const megger = await import('../../Custom-Script/Components/Megger/MeggerState.js');
  const motor = await import('../../Custom-Script/Components/Motor1Phase/Motor1PhaseState.js');
  assert.equal(megger.inputProblem, shared.inputProblem);
  assert.equal(motor.inputProblem, shared.inputProblem);
  assert.equal(shared.inputProblem({ type: 'range', min: 0, max: 10, step: 2 }, 3), 'Use steps of 2');
  assert.equal(shared.isLayerList([0, 1], 4), true);
  assert.equal(shared.isLayerList([0, 0], 4), false);
});

test('destroying a store drops the listeners that were never unsubscribed', () => {
  const store = counter();
  const heard = [];
  store.subscribe((state) => heard.push(state.n));
  store.subscribe(() => {});
  assert.equal(store.listenerCount(), 2);
  store.destroy();
  assert.equal(store.listenerCount(), 0);
  store.dispatch({ type: 'add', by: 1 });
  assert.deepEqual(heard, []);
});
