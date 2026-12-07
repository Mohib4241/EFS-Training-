import { $ } from './jq.js';

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Text that is safe to place inside HTML. Use it for every piece of data written with .html(). */
export const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ESCAPES[char]);

/** Replace the children of `$root` with prepared markup. */
export function render($root, markup) {
  $root.empty().html(markup);
  return $root;
}

/** Create an element from a tag, attributes and text without writing HTML by hand. */
export function el(tag, attributes = {}, text = '') {
  const $node = $(document.createElement(tag));
  Object.entries(attributes).forEach(([key, value]) => {
    if (value === false || value === null || value === undefined) {
      return;
    }
    $node.attr(key, value === true ? '' : value);
  });
  if (text !== '') {
    $node.text(text);
  }
  return $node;
}

export const prefersReducedMotion = (query = '(prefers-reduced-motion: reduce)') => typeof window !== 'undefined' && window.matchMedia?.(query).matches === true;

/** Move keyboard focus to a heading or region after a page change, so screen-reader users hear the new page. */
export function focusRegion($node) {
  $node.attr('tabindex', '-1');
  $node.get(0)?.focus({ preventScroll: true });
}
