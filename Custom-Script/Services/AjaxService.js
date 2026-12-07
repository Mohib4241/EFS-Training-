import AppConfig from '../Config/AppConfig.js';
import { loadJQuery } from '../Utils/jq.js';

/**
 * The ONLY file that sends requests. Everything else calls the service methods in ApiService.js / DataService.js.
 * It adds: one error type, loading state, de-duplication of identical in-flight GET requests, a timeout and an
 * explicit rule for empty replies.
 */
export class AjaxError extends Error {
  constructor({ status = 0, code = 'error', message = 'The request failed.', url = '' }) {
    super(message);
    this.name = 'AjaxError';
    this.status = status;
    this.code = code;
    this.url = url;
  }
}

const MESSAGES = {
  timeout: 'The server took too long to answer.',
  network: 'The server could not be reached.',
  'not-found': 'That item was not found.',
  unauthorized: 'You are not allowed to see that.',
  server: 'The server had a problem.',
  parse: 'The answer could not be read.',
  empty: 'The server sent nothing back.',
  aborted: 'The request was cancelled.',
  error: 'The request failed.',
};

export function toAjaxError(failure, url) {
  const status = Number(failure?.status) || 0;
  const text = failure?.textStatus ?? '';
  let code = 'error';
  if (text === 'timeout') {
    code = 'timeout';
  } else if (text === 'parsererror') {
    code = 'parse';
  } else if (text === 'abort') {
    code = 'aborted';
  } else if (status === 0) {
    code = 'network';
  } else if (status === 404) {
    code = 'not-found';
  } else if (status === 401 || status === 403) {
    code = 'unauthorized';
  } else if (status >= 500) {
    code = 'server';
  }
  return new AjaxError({ status, code, message: MESSAGES[code], url });
}

/** Default transport: jQuery's $.ajax, loaded the first time it is needed. Resolves with the data, rejects with {status, textStatus}. */
async function jqueryTransport(options) {
  const $ = await loadJQuery();
  return new Promise((resolve, reject) => {
    $.ajax(options)
      .done((data) => resolve(data))
      .fail((xhr, textStatus) => reject({ status: xhr?.status ?? 0, textStatus }));
  });
}

let transport = jqueryTransport;
const inflight = new Map();
const listeners = new Set();
let pending = 0;

/** Tests replace the transport. Call with no argument to restore jQuery. */
export function setTransport(replacement) {
  transport = replacement ?? jqueryTransport;
  inflight.clear();
  pending = 0;
}

export const isLoading = () => pending > 0;

/** Subscribe to loading changes. The callback receives true while at least one request is running. Returns an unsubscribe function. */
export function onLoadingChange(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

function setPending(delta) {
  const before = pending > 0;
  pending = Math.max(0, pending + delta);
  const after = pending > 0;
  if (before !== after) {
    listeners.forEach((callback) => callback(after));
  }
}

const isEmpty = (data) => data === undefined || data === null || data === '';

/**
 * @param {object} options
 * @param {string} options.url
 * @param {string} [options.method='GET']
 * @param {object|string} [options.data]
 * @param {string} [options.dataType='json']
 * @param {number} [options.timeout]
 * @param {boolean} [options.allowEmpty=false]  accept an empty reply instead of raising code "empty"
 * @param {boolean} [options.dedupe=true]       share one request between identical GETs that are still running
 * @returns {Promise<any>}
 */
export function ajaxRequest(options) {
  const { allowEmpty = false, dedupe = true, ...rest } = options;
  const request = {
    method: 'GET',
    ...rest,
    dataType: options.dataType || 'json',
    timeout: options.timeout ?? AppConfig.requestTimeoutMs,
  };
  const key = `${request.method} ${request.url} ${typeof request.data === 'string' ? request.data : JSON.stringify(request.data ?? null)}`;
  if (dedupe && request.method === 'GET' && inflight.has(key)) {
    return inflight.get(key);
  }
  setPending(1);
  const promise = Promise.resolve()
    .then(() => transport(request))
    .then((data) => {
      if (isEmpty(data) && !allowEmpty) {
        throw new AjaxError({ status: 204, code: 'empty', message: MESSAGES.empty, url: request.url });
      }
      return data;
    })
    .catch((failure) => {
      throw failure instanceof AjaxError ? failure : toAjaxError(failure, request.url);
    })
    .finally(() => {
      inflight.delete(key);
      setPending(-1);
    });
  if (dedupe && request.method === 'GET') {
    inflight.set(key, promise);
  }
  return promise;
}

/** Send JSON to the backend (used by the future POST/PUT endpoints). */
export const ajaxJson = (url, body, method = 'POST') =>
  ajaxRequest({ url, method, data: JSON.stringify(body), contentType: 'application/json; charset=utf-8', allowEmpty: true });
