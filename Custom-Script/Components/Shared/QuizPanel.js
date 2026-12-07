import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';
import { isNonEmptyString, isPlainObject } from '../../Utils/Validation.js';
import Lifecycle from './Lifecycle.js';

let quizCounter = 0;

/**
 * One multiple-choice question. The right answer and the explanation stay in memory until the learner presses Check.
 * new QuizPanel({ $host, lifecycle?, quiz: {question, answers, correct, explanation}, onAnswered({selected, correct, attempts}) })
 */
export default class QuizPanel {
  #correct;
  #explanation;
  #attempts = 0;
  #checked = false;

  constructor({ $host, lifecycle = null, quiz, onAnswered = () => {} }) {
    const valid = isPlainObject(quiz) && isNonEmptyString(quiz.question) && Array.isArray(quiz.answers) && quiz.answers.length >= 2
      && quiz.answers.every(isNonEmptyString) && Number.isInteger(quiz.correct) && quiz.correct >= 0 && quiz.correct < quiz.answers.length;
    if (!valid) {
      throw new Error('QuizPanel needs a question, at least two answers and the index of the correct one.');
    }
    this.$host = $host;
    this.ownsLifecycle = lifecycle === null;
    this.lifecycle = lifecycle ?? new Lifecycle();
    this.question = quiz.question;
    this.answers = [...quiz.answers];
    this.#correct = quiz.correct;
    this.#explanation = String(quiz.explanation ?? '');
    this.onAnswered = onAnswered;
    this.id = `qz${++quizCounter}`;
    this.$root = null;
    this.mounted = false;
  }

  mount() {
    if (this.mounted) {
      return this;
    }
    this.mounted = true;
    this.$root = el('form', { class: 'quiz-panel', 'aria-label': 'Check your understanding' });
    const $set = el('fieldset', { class: 'quiz-set' });
    $set.append(el('legend', {}, this.question));
    this.answers.forEach((text, index) => {
      const inputId = `${this.id}-a${index}`;
      const $option = el('label', { class: 'quiz-option', for: inputId });
      $option.append(el('input', { type: 'radio', name: this.id, id: inputId, value: String(index) }), el('span', {}, text));
      $set.append($option);
    });
    const $actions = el('div', { class: 'quiz-actions' });
    $actions.append(
      el('button', { type: 'button', class: 'button', 'data-action': 'check' }, 'Check answer'),
      el('button', { type: 'button', class: 'button button-ghost', 'data-action': 'retry', hidden: true }, 'Try again'),
      el('button', { type: 'button', class: 'button button-ghost', 'data-action': 'reset', hidden: true }, 'Reset'),
    );
    this.$root.append($set, $actions, el('div', { class: 'quiz-feedback', role: 'status', 'data-role': 'feedback' }));
    this.$root.on('submit', (event) => event.preventDefault());
    this.$host.append(this.$root);
    this.lifecycle.on(this.$root, 'click', '[data-action="check"]', () => this.check());
    this.lifecycle.on(this.$root, 'click', '[data-action="retry"]', () => this.retry());
    this.lifecycle.on(this.$root, 'click', '[data-action="reset"]', () => this.reset());
    this.lifecycle.on(this.$root, 'change', 'input[type="radio"]', () => this.#clearFeedback());
    this.lifecycle.add(() => this.$root.remove());
    return this;
  }

  get attempts() {
    return this.#attempts;
  }

  /** Mark the chosen answer. Returns the result, or null when nothing is chosen. */
  check() {
    const $chosen = this.$root.find('input[type="radio"]:checked');
    if ($chosen.length === 0) {
      this.#feedback('Choose an answer first.', 'is-info');
      return null;
    }
    const selected = Number($chosen.val());
    const correct = selected === this.#correct;
    this.#attempts += 1;
    this.#checked = true;
    this.$root.find('.quiz-option').removeClass('is-right is-wrong');
    $chosen.closest('.quiz-option').addClass(correct ? 'is-right' : 'is-wrong');
    this.$root.find('input[type="radio"]').prop('disabled', true);
    const head = correct ? 'Correct.' : 'Not quite.';
    this.#feedback(`${head} ${this.#explanation}`.trim(), correct ? 'is-right' : 'is-wrong');
    this.$root.find('[data-action="check"]').prop('hidden', true);
    this.$root.find('[data-action="retry"]').prop('hidden', false).trigger('focus');
    this.$root.find('[data-action="reset"]').prop('hidden', false);
    const result = { selected, correct, attempts: this.#attempts };
    this.onAnswered(result);
    return result;
  }

  /** Clear the marking and let the learner choose again. The number of attempts is kept. */
  retry() {
    this.#open();
    this.$root.find('input[type="radio"]').first().trigger('focus');
  }

  /** Start from the beginning: nothing chosen, no attempts counted. */
  reset({ focus = true } = {}) {
    this.#attempts = 0;
    this.#open();
    this.$root.find('[data-action="reset"]').prop('hidden', true);
    if (focus) {
      this.$root.find('input[type="radio"]').first().trigger('focus');
    }
  }

  destroy() {
    if (this.ownsLifecycle) {
      this.lifecycle.destroy();
    } else {
      this.$root?.remove();
    }
    this.mounted = false;
  }

  #open() {
    this.#checked = false;
    this.$root.find('input[type="radio"]').prop({ checked: false, disabled: false });
    this.$root.find('.quiz-option').removeClass('is-right is-wrong');
    this.#clearFeedback();
    this.$root.find('[data-action="check"]').prop('hidden', false);
    this.$root.find('[data-action="retry"]').prop('hidden', true);
  }

  #clearFeedback() {
    if (!this.#checked) {
      this.#feedback('', '');
    }
  }

  #feedback(text, tone) {
    $(this.$root.find('[data-role="feedback"]')).attr('class', `quiz-feedback ${tone}`.trim()).text(text);
  }
}
