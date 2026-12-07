import { $ } from '../../Utils/jq.js';

/** Short messages (saved, failed, retry) in one live region. Errors stay until closed; others fade after a few seconds. */
export default class Notification {
  #$region;
  #timers = new Set();

  constructor($region) {
    this.#$region = $region;
  }

  info(message) {
    return this.#add(message, 'info', 4000);
  }

  success(message) {
    return this.#add(message, 'success', 4000);
  }

  /** @param {{label: string, onClick: () => void}} [action] */
  error(message, action) {
    return this.#add(message, 'error', 0, action);
  }

  #add(message, kind, ms, action) {
    const $item = $(`<div class="notice notice-${kind}"></div>`);
    $item.append($('<span></span>').text(message));
    if (action) {
      $item.append($('<button type="button" class="notice-action"></button>').text(action.label).on('click', () => {
        action.onClick();
        $item.remove();
      }));
    }
    $item.append($('<button type="button" class="notice-close" aria-label="Dismiss"></button>').text('×').on('click', () => $item.remove()));
    this.#$region.append($item);
    if (ms > 0) {
      const id = setTimeout(() => {
        $item.remove();
        this.#timers.delete(id);
      }, ms);
      this.#timers.add(id);
    }
    return $item;
  }

  destroy() {
    this.#timers.forEach(clearTimeout);
    this.#timers.clear();
    this.#$region.empty();
  }
}
