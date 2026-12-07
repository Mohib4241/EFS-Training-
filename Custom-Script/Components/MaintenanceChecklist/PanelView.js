import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';

// Small pieces of markup shared by the two practice panels. Everything is written with text(), never html().
export function renderSteps($list, steps) {
  $list.empty();
  steps.forEach((step, index) => {
    const $item = $('<li></li>').addClass(`is-${step.status}`);
    if (step.status === 'current') {
      $item.attr('aria-current', 'step');
    }
    $item.append(el('span', { class: 'mc-step-mark', 'aria-hidden': 'true' }, step.status === 'done' ? '✓' : String(index + 1)));
    $item.append(el('span', { class: 'mc-step-label' }, step.label));
    $item.append(el('span', { class: 'mc-sr' }, step.status === 'done' ? ' (done)' : step.status === 'current' ? ' (now)' : ''));
    $list.append($item);
  });
}

/** One button per action. `done` marks an action already carried out; `current` the one to do next. */
export function actionButton(item, index) {
  const $button = el('button', { type: 'button', class: `button ${item.kind === 'report' || item.kind === 'choice' ? 'button-ghost' : ''} mc-action`, 'data-action-index': String(index) });
  $button.append(el('span', { class: 'mc-action-label' }, item.done ? `✓ ${item.label}` : item.label));
  if (item.hint) {
    $button.append(el('small', { class: 'mc-action-hint' }, item.hint));
  }
  if (item.done) {
    $button.addClass('is-done').prop('disabled', true);
  }
  if (item.current) {
    $button.attr('data-current', 'true');
  }
  return $button;
}

export function setFeedback($node, text, refused) {
  $node.text(text ?? '').toggleClass('is-refused', Boolean(refused));
}
