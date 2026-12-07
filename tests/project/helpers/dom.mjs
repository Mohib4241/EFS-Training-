import { JSDOM } from 'jsdom';
import jquery from 'jquery';
import { useJQuery } from '../../../Custom-Script/Utils/jq.js';

/** A jsdom window with jQuery wired into Custom-Script/Utils/jq.js. Call close() in `after`. */
export function createDom(html = '<!doctype html><body></body>', url = 'http://localhost/') {
  const dom = new JSDOM(html, { url, pretendToBeVisual: true });
  const { window } = dom;
  const $ = jquery(window);
  useJQuery($);
  // The components read these browser globals; matchMedia is a controllable fake.
  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.localStorage = window.localStorage;
  globalThis.requestAnimationFrame = window.requestAnimationFrame.bind(window);
  globalThis.cancelAnimationFrame = window.cancelAnimationFrame.bind(window);
  const listeners = new Set();
  const media = { matches: false, addEventListener: (_n, fn) => listeners.add(fn), removeEventListener: (_n, fn) => listeners.delete(fn) };
  window.matchMedia = () => media;
  return {
    window, $, media,
    setNarrow(value) {
      media.matches = value;
      listeners.forEach((fn) => fn({ matches: value }));
    },
    close() {
      useJQuery(null);
      window.close();
      ['window', 'document', 'localStorage', 'requestAnimationFrame', 'cancelAnimationFrame'].forEach((key) => delete globalThis[key]);
    },
  };
}

export const MACHINE_DATA = new URL('../../../Data/', import.meta.url);
