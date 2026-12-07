import { $ } from '../../Utils/jq.js';

/** The page-level loading indicator. It is announced politely to screen readers. */
export default class Loading {
  #$node;

  constructor($node) {
    this.#$node = $node;
  }

  show(message = 'Loading') {
    this.#$node.text(message).prop('hidden', false);
  }

  hide() {
    this.#$node.prop('hidden', true).empty();
  }

  /** A small inline spinner for buttons or panels. */
  static inline(message = 'Loading') {
    return $('<span class="loading-inline" role="status"></span>').text(message);
  }
}
