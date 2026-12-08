import { $ } from '../../Custom-Script/Utils/jq.js';

export const STEP_MS = 3600;
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

/**
 * The quiet preview card in the hero: a small picture of one training session, four steps with one of them active.
 * It is decoration. The markup hides it from screen readers and nothing in it takes focus, so the changing step is never
 * announced. The active step moves on slowly, unless the learner asked for reduced motion: then the card stays as the
 * markup wrote it (step 2 of 4). Every timer and listener is registered on the page's Lifecycle.
 */
export default class HomePreview {
  #$card;
  #$steps;
  #lifecycle;
  #media = null;
  #stop = null;
  #index = 0;

  constructor($card, lifecycle) {
    this.#$card = $card;
    this.#$steps = $card.find('[data-sim-step]');
    this.#lifecycle = lifecycle;
  }

  /** The step that is active now, counted from 0. */
  get index() {
    return this.#index;
  }

  start() {
    this.#index = Math.max(0, this.#$steps.index(this.#$steps.filter('.is-active')));
    this.#media = window.matchMedia?.(REDUCED_MOTION) ?? null;
    this.#sync();
    if (this.#media) {
      this.#lifecycle.listen(this.#media, 'change', () => this.#sync());
    }
    this.#lifecycle.add(() => this.#halt());
  }

  /** Move on (or back) to a step. Wraps around, so the last step is followed by the first. */
  show(index) {
    const total = this.#$steps.length;
    if (total === 0) {
      return;
    }
    this.#index = ((index % total) + total) % total;
    this.#$steps.each((position, node) => {
      const done = position < this.#index;
      $(node)
        .toggleClass('is-done', done)
        .toggleClass('is-active', position === this.#index)
        .find('[data-sim-mark]').text(done ? '✓' : String(position + 1));
    });
    this.#$card.attr('data-step', String(this.#index + 1));
    this.#$card.find('[data-sim-count]').text(`Step ${this.#index + 1} of ${total}`);
  }

  // The timer runs only while motion is welcome; a change of the setting starts or stops it.
  #sync() {
    if (this.#media?.matches) {
      this.#halt();
    } else if (!this.#stop) {
      this.#stop = this.#lifecycle.interval(() => this.show(this.#index + 1), STEP_MS);
    }
  }

  #halt() {
    this.#stop?.();
    this.#stop = null;
  }
}
