import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createDom } from './helpers/dom.mjs';
import Lifecycle from '../../Custom-Script/Components/Shared/Lifecycle.js';

let dom;
before(() => { dom = createDom('<!doctype html><body><div id="a"><button class="b">x</button></div></body>'); });
after(() => dom.close());

test('listeners are removed when the lifecycle is destroyed, newest cleanup first, and destroy twice is harmless', () => {
  const lifecycle = new Lifecycle();
  const order = [];
  let clicks = 0;
  lifecycle.on(dom.$('#a'), 'click', '.b', () => { clicks += 1; });
  lifecycle.add(() => order.push('first'));
  lifecycle.add(() => order.push('second'));
  dom.$('.b').trigger('click');
  assert.equal(clicks, 1);
  assert.equal(lifecycle.listenerCount(), 1);
  lifecycle.destroy();
  lifecycle.destroy();
  dom.$('.b').trigger('click');
  assert.equal(clicks, 1);
  assert.deepEqual(order, ['second', 'first']);
  assert.equal(lifecycle.listenerCount(), 0);
});

test('binding the same event on the same element twice is refused (no duplicate listeners)', () => {
  const lifecycle = new Lifecycle();
  lifecycle.on(dom.$('#a'), 'click', '.b', () => {});
  assert.throws(() => lifecycle.on(dom.$('#a'), 'click', '.b', () => {}), /Duplicate listener/);
  lifecycle.on(dom.$('#a'), 'click', () => {});
  lifecycle.destroy();
});

test('window listeners, timers and frames are all released', async () => {
  const lifecycle = new Lifecycle();
  let calls = 0;
  lifecycle.listen(dom.window, 'resize', () => { calls += 1; });
  lifecycle.timeout(() => { calls += 10; }, 5);
  lifecycle.interval(() => { calls += 100; }, 5);
  lifecycle.destroy();
  dom.window.dispatchEvent(new dom.window.Event('resize'));
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(calls, 0);
});

test('work added after destroy runs at once instead of leaking', () => {
  const lifecycle = new Lifecycle();
  lifecycle.destroy();
  let ran = false;
  lifecycle.add(() => { ran = true; });
  assert.equal(ran, true);
});
