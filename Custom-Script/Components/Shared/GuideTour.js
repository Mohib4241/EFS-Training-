import { $ } from '../../Utils/jq.js';
import { el, prefersReducedMotion } from '../../Utils/DOMUtils.js';
import { clamp } from '../../Utils/Validation.js';

/**
 * Plays guide frames one after another. The Guide has no dialogue box: each step is spoken, the element it names is
 * ringed on the page, and the machine may carry out the action the step describes (through onFrame).
 *
 * Each step: onFrame(frame, 'start') -> the ring moves to the target and the step is spoken -> onFrame(frame, 'spoken') (the machine
 * can do the action now) -> a short pause so the result can be seen -> the next step. Without sound the step is held for a
 * reading time instead. Escape, a touch or click outside the guide, or stop() ends it; next() and previous() move by hand.
 */
const HOLD_MS = 2800;
const GAP_MS = 450;
const MIN_QUIET_MS = 2400;
const PAD = 5;
const TARGET_ATTRIBUTE = 'data-guide-target';

export default class GuideTour {
  #opts;
  #lifecycle;
  #narrator;
  #$ring = null;
  #frames = [];
  #language = 'english';
  #kind = 'guide';
  #index = 0;
  #active = false;
  #playing = false;
  #seq = 0;
  #timers = new Set();
  #raf = 0;
  #interacted = false;
  #destroyed = false;

  /**
   * @param {object} options
   * @param {import('./Lifecycle.js').default} options.lifecycle
   * @param {import('./Narrator.js').default} options.narrator
   * @param {(name: string) => (Element|object|null)} [options.resolveTarget] element for a frame.target; default looks for data-guide-target
   * @param {(frame: object, language: string) => (string|null)} [options.clipFor] address of a recording for this frame
   * @param {(frame: object, phase: 'start'|'spoken', kind: string) => void} [options.onFrame]
   * @param {(info: {completed: boolean, interacted: boolean, kind: string}) => void} [options.onEnd]
   * @param {string} [options.fallbackTarget] used when a frame's own target is not on the page
   */
  constructor(options) {
    this.#opts = { resolveTarget: () => null, clipFor: () => null, onFrame: () => {}, onEnd: () => {}, fallbackTarget: 'canvas', ...options };
    this.#lifecycle = options.lifecycle;
    this.#narrator = options.narrator;
    this.#$ring = el('div', { class: 'guide-spotlight', 'aria-hidden': 'true', hidden: true });
    $(document.body).append(this.#$ring);
    this.#lifecycle.add(() => this.#$ring.remove());
    this.#lifecycle.listen(document, 'keydown', (event) => {
      if (event.key === 'Escape' && this.#active) {
        event.preventDefault();
        this.stop();
      }
    });
    // Touching the page takes over from the guide: it stops and leaves the machine as it is. (The first touch only unblocks sound.)
    this.#lifecycle.listen(document, 'pointerdown', (event) => {
      if (!this.#active || event.target?.closest?.('[data-guide-ui]')) {
        return;
      }
      if (this.#narrator.blocked || this.#narrator.pending) {
        return;
      }
      this.#interacted = true;
      this.stop({ restoreFocus: false });
    }, true);
    this.#lifecycle.listen(document, 'visibilitychange', () => {
      if (!this.#active) {
        return;
      }
      if (document.hidden) {
        this.#hold();
      } else if (!this.#playing) {
        this.#playing = true;
        this.#step();
      }
    });
    const reposition = () => this.#schedulePosition();
    this.#lifecycle.listen(window, 'resize', reposition);
    this.#lifecycle.listen(window, 'scroll', reposition, { passive: true, capture: true });
    this.#lifecycle.add(() => this.#cancelAll());
  }

  get active() {
    return this.#active;
  }

  get index() {
    return this.#index;
  }

  get total() {
    return this.#frames.length;
  }

  get kind() {
    return this.#kind;
  }

  get frame() {
    return this.#active ? this.#frames[this.#index] ?? null : null;
  }

  /** The ring element (tests and styles use it). */
  get ring() {
    return this.#$ring.get(0);
  }

  /** Start a guide. Starting again replaces the one that is playing. */
  start({ frames, language = 'english', kind = 'guide', index = 0 }) {
    if (this.#destroyed) {
      return false;
    }
    if (!Array.isArray(frames) || frames.length === 0 || !Number.isInteger(index) || index < 0 || index >= frames.length) {
      return false;
    }
    if (this.#active) {
      this.#end(false, false);
    }
    this.#frames = frames;
    this.#language = language;
    this.#kind = kind;
    this.#index = index;
    this.#active = true;
    this.#interacted = false;
    this.#playing = !document.hidden;
    this.#opener = document.activeElement;
    this.#step();
    return true;
  }

  #opener = null;

  next() {
    if (!this.#active) {
      return false;
    }
    if (this.#index + 1 >= this.#frames.length) {
      this.#end(true);
      return true;
    }
    this.#index += 1;
    this.#step();
    return true;
  }

  previous() {
    if (!this.#active || this.#index === 0) {
      return false;
    }
    this.#index -= 1;
    this.#step();
    return true;
  }

  /** The language changed: same step, new words (and the voice reads them again). */
  setFrames(frames, language) {
    if (!this.#active || !Array.isArray(frames) || frames.length === 0) {
      return;
    }
    this.#frames = frames;
    this.#language = language;
    this.#index = Math.min(this.#index, frames.length - 1);
    this.#step();
  }

  /** The sound was switched: say the current step again with the new setting. */
  restep() {
    if (this.#active) {
      this.#step();
    }
  }

  stop({ restoreFocus = true } = {}) {
    if (!this.#active) {
      return false;
    }
    this.#end(false, restoreFocus);
    return true;
  }

  destroy() {
    if (this.#destroyed) {
      return;
    }
    this.#destroyed = true;
    this.#active = false;
    this.#cancelAll();
    this.#$ring.remove();
  }

  #later(callback, ms) {
    const id = setTimeout(() => {
      this.#timers.delete(id);
      callback();
    }, ms);
    this.#timers.add(id);
    return id;
  }

  #clearTimers() {
    this.#timers.forEach((id) => clearTimeout(id));
    this.#timers.clear();
  }

  #cancelAll() {
    this.#clearTimers();
    this.#seq += 1;
    if (this.#raf) {
      cancelAnimationFrame(this.#raf);
      this.#raf = 0;
    }
  }

  #hold() {
    this.#playing = false;
    this.#seq += 1;
    this.#clearTimers();
    this.#narrator.stop();
  }

  #end(completed, restoreFocus = false) {
    const kind = this.#kind;
    const interacted = this.#interacted;
    this.#active = false;
    this.#playing = false;
    this.#cancelAll();
    this.#narrator.stop();
    this.#$ring.attr('hidden', '');
    const opener = this.#opener;
    this.#opener = null;
    if (restoreFocus && opener?.isConnected && !opener.disabled) {
      opener.focus({ preventScroll: true });
    }
    this.#opts.onEnd({ completed, interacted, kind });
  }

  #target(frame) {
    const find = (name) => {
      const found = this.#opts.resolveTarget(name);
      const node = found?.jquery ? found.get(0) : found;
      return node ?? document.querySelector(`[${TARGET_ATTRIBUTE}="${name}"]`);
    };
    return find(frame.target) ?? find(this.#opts.fallbackTarget);
  }

  #step() {
    this.#cancelAll();
    this.#narrator.stop();
    const frame = this.#frames[this.#index];
    const seq = this.#seq;
    this.#opts.onFrame(frame, 'start', this.#kind);
    this.#target(frame)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    this.#schedulePosition();
    if (!this.#playing) {
      return;
    }
    let done = false;
    const finish = () => {
      if (!this.#active || seq !== this.#seq || done) {
        return;
      }
      done = true;
      this.#opts.onFrame(frame, 'spoken', this.#kind);
      this.#schedulePosition();
      this.#later(() => this.#advance(seq), HOLD_MS);
    };
    const words = `${frame.title ?? ''} ${frame.spokenHi ?? frame.caption ?? ''}`.trim().split(/\s+/).length;
    if (this.#narrator.enabled) {
      const text = `${frame.title}. ${frame.caption}`;
      this.#narrator.speak(text, {
        kind: 'guide',
        clip: this.#opts.clipFor(frame, this.#language),
        spokenHi: frame.spokenHi ?? null,
        onDone: (ok) => {
          if (ok !== false) {
            finish();
          }
        },
      });
      // safety: a browser that never reports the end of speech must not freeze the guide
      const cap = () => {
        if (seq !== this.#seq || !this.#active) {
          return;
        }
        if (this.#narrator.blocked || this.#narrator.pending) {
          this.#later(cap, 3000);
          return;
        }
        finish();
      };
      this.#later(cap, (frame.duration ?? 5200) + words * 480 + 4000);
    } else {
      this.#later(finish, Math.max(MIN_QUIET_MS, (frame.duration ?? 5200) * 0.6));
    }
  }

  #advance(seq) {
    if (!this.#active || seq !== this.#seq) {
      return;
    }
    this.#later(() => {
      if (this.#active && seq === this.#seq) {
        this.next();
      }
    }, GAP_MS);
  }

  #schedulePosition() {
    if (!this.#active || this.#raf) {
      return;
    }
    this.#raf = requestAnimationFrame(() => {
      this.#raf = 0;
      this.#position();
    });
  }

  #position() {
    const frame = this.#frames[this.#index];
    const target = frame ? this.#target(frame) : null;
    this.#$ring.toggleClass('guide-spotlight-still', prefersReducedMotion());
    if (!target) {
      this.#$ring.attr('hidden', '');
      return;
    }
    const rect = target.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      this.#$ring.attr('hidden', '');
      return;
    }
    const width = window.innerWidth || document.documentElement.clientWidth || 0;
    const height = window.innerHeight || document.documentElement.clientHeight || 0;
    this.#$ring.removeAttr('hidden').css({
      left: `${Math.max(3, rect.left - PAD)}px`,
      top: `${Math.max(3, rect.top - PAD)}px`,
      width: `${width ? clamp(rect.width + PAD * 2, 8, width - 6) : rect.width + PAD * 2}px`,
      height: `${height ? clamp(rect.height + PAD * 2, 8, height - 6) : rect.height + PAD * 2}px`,
    });
  }
}
