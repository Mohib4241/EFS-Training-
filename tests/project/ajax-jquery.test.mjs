import test, { after, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { createDom } from './helpers/dom.mjs';
import { AjaxError, ajaxRequest, setTransport } from '../../Custom-Script/Services/AjaxService.js';

// The real transport: ajaxRequest -> jQuery's $.ajax. jQuery's own custom-transport hook stands in for the network, so the
// real jqXHR -> {status, textStatus} mapping runs. This is the only place a failed reply must become an error.
let dom;
let reply;
let seen;
before(() => {
  dom = createDom();
  dom.$.ajaxTransport('+*', (options) => ({
    send(_headers, complete) {
      seen = options;
      reply?.(complete);
    },
    abort() {},
  }));
});
after(() => dom.close());
afterEach(() => {
  setTransport(null);
  reply = null;
  seen = null;
});

const answer = (status, statusText, text) => { reply = (complete) => complete(status, statusText, { text }, ''); };

test('the default transport returns the parsed body of a good reply and passes the request options to jQuery', async () => {
  setTransport(null);
  answer(200, 'OK', '{"ok":true,"n":3}');
  const data = await ajaxRequest({ url: '/api/real', timeout: 1234 });
  assert.deepEqual(data, { ok: true, n: 3 });
  assert.equal(seen.url, '/api/real');
  assert.equal(seen.type, 'GET');
  assert.equal(seen.timeout, 1234);
});

test('a 404 and a 500 from the real transport are errors with their own code, never a quiet success', async () => {
  answer(404, 'Not Found', '');
  await assert.rejects(ajaxRequest({ url: '/api/missing' }), (error) => error instanceof AjaxError && error.code === 'not-found' && error.status === 404 && error.url === '/api/missing');
  answer(500, 'Internal Server Error', 'boom');
  await assert.rejects(ajaxRequest({ url: '/api/broken' }), (error) => error instanceof AjaxError && error.code === 'server' && error.status === 500);
  answer(401, 'Unauthorized', '');
  await assert.rejects(ajaxRequest({ url: '/api/private' }), { code: 'unauthorized', status: 401 });
  answer(403, 'Forbidden', '');
  await assert.rejects(ajaxRequest({ url: '/api/private2' }), { code: 'unauthorized', status: 403 });
});

test('a reply that is not valid JSON is a parse error', async () => {
  answer(200, 'OK', '<html>not json</html>');
  await assert.rejects(ajaxRequest({ url: '/api/html' }), { code: 'parse' });
});

test('a request that never answers times out, and a cancelled one is reported as cancelled', async () => {
  reply = null; // the transport never completes: jQuery aborts it itself when the timeout passes
  await assert.rejects(ajaxRequest({ url: '/api/slow', timeout: 20 }), { code: 'timeout' });
  reply = (complete) => complete(0, 'abort', {}, '');
  await assert.rejects(ajaxRequest({ url: '/api/cancelled' }), { code: 'aborted' });
  reply = (complete) => complete(0, 'error', {}, '');
  await assert.rejects(ajaxRequest({ url: '/api/offline' }), { code: 'network' });
});

test('an empty body from the real transport is an error unless the caller allows it', async () => {
  answer(200, 'OK', '');
  await assert.rejects(ajaxRequest({ url: '/api/empty', dataType: 'text' }), { code: 'empty' });
  assert.equal(await ajaxRequest({ url: '/api/empty', dataType: 'text', allowEmpty: true }), '');
});
