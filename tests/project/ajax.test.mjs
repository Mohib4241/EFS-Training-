import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { AjaxError, ajaxRequest, isLoading, onLoadingChange, setTransport, toAjaxError } from '../../Custom-Script/Services/AjaxService.js';

afterEach(() => setTransport(null));

test('a good reply is returned and the transport receives method, type and timeout', async () => {
  let seen;
  setTransport(async (options) => {
    seen = options;
    return { ok: true };
  });
  assert.deepEqual(await ajaxRequest({ url: '/api/x' }), { ok: true });
  assert.equal(seen.method, 'GET');
  assert.equal(seen.dataType, 'json');
  assert.equal(seen.timeout, 30000);
});

test('failures become one error type with a stable code', async () => {
  const cases = [[{ status: 404 }, 'not-found'], [{ status: 401 }, 'unauthorized'], [{ status: 403 }, 'unauthorized'], [{ status: 0, textStatus: 'abort' }, 'aborted'], [{ status: 500 }, 'server'], [{ status: 0, textStatus: 'timeout' }, 'timeout'], [{ status: 0 }, 'network'], [{ status: 200, textStatus: 'parsererror' }, 'parse']];
  for (const [failure, code] of cases) {
    setTransport(async () => { throw failure; });
    await assert.rejects(ajaxRequest({ url: '/x' }), (error) => error instanceof AjaxError && error.code === code && error.url === '/x');
  }
  assert.equal(toAjaxError({ status: 418 }, '/y').code, 'error');
});

test('an empty reply is an error unless the caller allows it', async () => {
  for (const empty of [null, undefined, '']) {
    setTransport(async () => empty);
    await assert.rejects(ajaxRequest({ url: '/e' }), { code: 'empty' });
    assert.equal(await ajaxRequest({ url: '/e', allowEmpty: true }), empty);
  }
});

test('identical GET requests that are still running share one request; POST never does', async () => {
  let calls = 0;
  const releases = [];
  setTransport(() => { calls += 1; return new Promise((resolve) => { releases.push(() => resolve({ v: calls })); }); });
  const a = ajaxRequest({ url: '/same' });
  const b = ajaxRequest({ url: '/same' });
  assert.equal(a, b);
  const c = ajaxRequest({ url: '/other' });
  assert.notEqual(a, c);
  await new Promise((resolve) => setTimeout(resolve, 0));
  releases.forEach((release) => release());
  await Promise.all([a, c]);
  assert.equal(calls, 2);
  setTransport(async () => { calls += 1; return { ok: 1 }; });
  calls = 0;
  await Promise.all([ajaxRequest({ url: '/p', method: 'POST', data: '{}' }), ajaxRequest({ url: '/p', method: 'POST', data: '{}' })]);
  assert.equal(calls, 2);
});

test('loading state is reported once per busy period, also when a request fails', async () => {
  const events = [];
  const stop = onLoadingChange((busy) => events.push(busy));
  let fail = false;
  setTransport(async () => { if (fail) { throw { status: 500 }; } return { a: 1 }; });
  await Promise.all([ajaxRequest({ url: '/1' }), ajaxRequest({ url: '/2' })]);
  fail = true;
  await assert.rejects(ajaxRequest({ url: '/3' }));
  stop();
  assert.deepEqual(events, [true, false, true, false]);
  assert.equal(isLoading(), false);
});

test('a failed request can be repeated: it is not remembered as in flight', async () => {
  let n = 0;
  setTransport(async () => { n += 1; if (n === 1) { throw { status: 500 }; } return { ok: true }; });
  await assert.rejects(ajaxRequest({ url: '/retry' }));
  assert.deepEqual(await ajaxRequest({ url: '/retry' }), { ok: true });
});
