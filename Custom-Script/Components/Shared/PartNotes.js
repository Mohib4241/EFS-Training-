import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';
import Lifecycle from './Lifecycle.js';

export const NOTE_MS = 10000;   // a note removes itself after ten seconds
export const MAX_NOTES = 3;     // at most this many are on screen at once, the newest first

/** The first sentence or two of a text, short enough for a small note. */
export function brief(text, max = 150) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  const sentences = flat.match(/[^.!?]+[.!?]+(?=\s|$)|[^.!?]+$/g) ?? [];
  let out = '';
  for (const sentence of sentences) {
    const next = (out ? `${out} ` : '') + sentence.trim();
    if (out && next.length > max) {
      break;
    }
    out = next;
  }
  return out.length > max ? `${out.slice(0, max - 1).replace(/[\s,;:]+\S*$/, '')}…` : out;
}

/** The keys to show after `key` is added: newest first; showing a key again refreshes it instead of stacking a copy. */
export const pushKey = (keys, key, max = MAX_NOTES) => [key, ...keys.filter((item) => item !== key)].slice(0, max);

/**
 * Small floating notes about a part. Each note removes itself after `ms`; reading it (hover or focus) pauses the clock.
 * new PartNotes({ $host, lifecycle?, max?, ms? })
 * pushNote(key, { title, eyebrow?, text }) clear() dismiss(key) keys() destroy()
 */
export default class PartNotes {
  constructor({ $host, lifecycle, max = MAX_NOTES, ms = NOTE_MS }) {
    this.lifecycle = lifecycle ?? new Lifecycle();
    this.owned = !lifecycle;
    this.max = max;
    this.ms = ms;
    this.order = [];
    this.notes = new Map();
    this.$root = el('div', { class: 'part-notes', role: 'status', 'aria-live': 'polite', 'aria-label': 'Part notes' });
    $host.append(this.$root);
    this.lifecycle.on(this.$root, 'click', '[data-dismiss]', (event) => this.dismiss($(event.currentTarget).closest('.part-note').attr('data-note')));
    this.lifecycle.on(this.$root, 'mouseover focusin', '.part-note', (event) => this.hold($(event.currentTarget).attr('data-note'), true));
    this.lifecycle.on(this.$root, 'mouseout focusout', '.part-note', (event) => this.hold($(event.currentTarget).attr('data-note'), false));
    this.lifecycle.add(() => {
      this.clear();
      this.$root.remove();
    });
  }

  /** Show a note. A repeated key starts that note's time again. Returns false if the key or title is missing. */
  pushNote(key, { title, eyebrow = '', text = '', more = '', safety = '' } = {}) {
    if (typeof key !== 'string' || key === '' || typeof title !== 'string' || title === '') {
      return false;
    }
    this.drop(key);
    this.order = pushKey(this.order, key, this.max);
    [...this.notes.keys()].filter((item) => !this.order.includes(item)).forEach((item) => this.drop(item));
    const $note = el('article', { class: 'part-note', 'data-note': key });
    const $top = el('div', { class: 'part-note-top' });
    $top.append(el('span', { class: 'part-eyebrow' }, eyebrow), el('button', { type: 'button', class: 'part-note-close', 'data-dismiss': true, 'aria-label': 'Close this note' }, '×'));
    $note.append($top, el('h3', {}, title), el('p', {}, brief(text)), ...this.extras(more, safety), el('span', { class: 'part-note-timer', 'aria-hidden': 'true' }));
    $note.find('.part-note-timer').css('animation-duration', `${this.ms}ms`);
    const note = { $note, left: this.ms, started: 0, timer: 0, paused: false, hover: false };
    this.notes.set(key, note);
    this.$root.prepend($note);
    this.run(key);
    return true;
  }

  /** The optional second paragraph and the Safety line of a note. */
  extras(more, safety) {
    const nodes = [];
    if (more) {
      nodes.push(el('p', {}, brief(more)));
    }
    if (safety) {
      nodes.push(el('p', { class: 'part-note-safety' }).append(el('strong', {}, 'Safety. '), document.createTextNode(brief(safety))));
    }
    return nodes;
  }

  run(key) {
    const note = this.notes.get(key);
    note.started = Date.now();
    note.paused = false;
    note.$note.removeClass('paused');
    note.timer = setTimeout(() => this.drop(key), note.left);
  }

  hold(key, on) {
    const note = this.notes.get(key);
    if (!note || note.hover === on) {
      return;
    }
    note.hover = on;
    if (on && !note.paused) {
      clearTimeout(note.timer);
      note.left = Math.max(0, note.left - (Date.now() - note.started));
      note.paused = true;
      note.$note.addClass('paused');
    } else if (!on && note.paused) {
      this.run(key);
    }
  }

  drop(key) {
    const note = this.notes.get(key);
    if (!note) {
      return;
    }
    clearTimeout(note.timer);
    note.$note.remove();
    this.notes.delete(key);
    this.order = this.order.filter((item) => item !== key);
  }

  dismiss(key) {
    this.drop(key);
  }

  clear() {
    [...this.notes.keys()].forEach((key) => this.drop(key));
  }

  keys() {
    return [...this.order];
  }

  destroy() {
    if (this.owned) {
      this.lifecycle.destroy();
    } else {
      this.clear();
      this.$root.remove();
    }
  }
}
