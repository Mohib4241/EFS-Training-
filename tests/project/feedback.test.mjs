import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createDom } from './helpers/dom.mjs';
import Loading from '../../Custom-Script/Components/Shared/Loading.js';
import Notification from '../../Custom-Script/Components/Shared/Notification.js';

let dom;
before(() => { dom = createDom('<!doctype html><body><div id="loading" hidden></div><div id="notices"></div></body>'); });
after(() => dom.close());
beforeEach(() => {
  dom.$('#loading').prop('hidden', true).empty();
  dom.$('#notices').empty();
});

test('the loading indicator shows its message, and hide puts it away and empties it', () => {
  const loading = new Loading(dom.$('#loading'));
  loading.show('Loading page');
  assert.equal(dom.$('#loading').prop('hidden'), false);
  assert.equal(dom.$('#loading').text(), 'Loading page');
  loading.show();
  assert.equal(dom.$('#loading').text(), 'Loading');
  loading.hide();
  assert.equal(dom.$('#loading').prop('hidden'), true);
  assert.equal(dom.$('#loading').text(), '');
  assert.equal(Loading.inline('Please wait').attr('role'), 'status');
});

test('information and success notices fade after a few seconds; an error stays until it is closed', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const notify = new Notification(dom.$('#notices'));
  notify.info('Saved');
  notify.success('Done');
  notify.error('Broken');
  assert.equal(dom.$('#notices .notice').length, 3);
  t.mock.timers.tick(3999);
  assert.equal(dom.$('#notices .notice').length, 3);
  t.mock.timers.tick(1);
  assert.equal(dom.$('#notices .notice').length, 1, 'only the error is left');
  assert.match(dom.$('#notices .notice').attr('class'), /notice-error/);
  t.mock.timers.tick(600000);
  assert.equal(dom.$('#notices .notice').length, 1, 'an error never fades by itself');
  dom.$('#notices .notice-close').trigger('click');
  assert.equal(dom.$('#notices .notice').length, 0);
  notify.destroy();
});

test('an error with an action runs it once and removes the notice; text is shown as text', () => {
  const notify = new Notification(dom.$('#notices'));
  let runs = 0;
  notify.error('<b>Lost</b>', { label: 'Retry', onClick: () => { runs += 1; } });
  assert.equal(dom.$('#notices b').length, 0, 'markup in a message is not interpreted');
  dom.$('#notices .notice-action').trigger('click');
  assert.equal(runs, 1);
  assert.equal(dom.$('#notices .notice').length, 0);
  notify.destroy();
});

test('destroy clears every notice and cancels the fade timers', (t) => {
  const cancelled = t.mock.method(globalThis, 'clearTimeout');
  const notify = new Notification(dom.$('#notices'));
  notify.info('One');
  notify.success('Two');
  notify.error('Three');
  notify.destroy();
  assert.equal(dom.$('#notices').children().length, 0);
  assert.equal(cancelled.mock.callCount(), 2, 'both fade timers were cancelled (the error has none)');
});
