import { el } from '../../../Utils/DOMUtils.js';

// The markup of the 3D inspection stage and the function that paints its caption card. The look is in
// Custom-style/MaintenanceChecklist/MaintenanceChecklist.css (.mc-insp*); this file only builds elements and sets attributes and text.
export const TEXT = Object.freeze({
  model: (machineName, taskTitle) => `${machineName}, 3D teaching model for ${taskTitle}. Drag to turn it, scroll or pinch to zoom, arrow keys turn, plus and minus zoom, 0 resets the view. In practice, press Enter to record the lit part.`,
});

/** Build the stage markup inside `$host` (emptying it first) and return its parts. */
export function buildInspectionDom($host, { task, machine }) {
  const name = machine?.name ?? machine?.short ?? 'Machine';
  const $root = el('div', { class: 'mc-insp', 'data-stage-kind': 'three', 'data-stage-form': 'inspection', 'data-mode': 'lesson' });
  const $view = el('div', { class: 'mc-insp-view' });
  const $canvas = el('canvas', { class: 'mc-insp-canvas', tabindex: '0', role: 'img', 'aria-label': TEXT.model(name, task.title) });
  // The card repeats what the lesson caption and the practice panel already say as text, so it is hidden from screen readers.
  const $card = el('div', { class: 'mc-insp-card', 'aria-hidden': 'true' });
  const $step = el('p', { class: 'mc-insp-step', 'data-role': 'insp-step' });
  const $title = el('p', { class: 'mc-insp-title', 'data-role': 'insp-title' });
  const $body = el('p', { class: 'mc-insp-body', 'data-role': 'insp-body' });
  const $tip = el('p', { class: 'mc-insp-tip', 'data-role': 'insp-tip' });
  $card.append($step, $title, $body, $tip);
  const $act = el('button', { type: 'button', class: 'button button-primary mc-insp-act', 'data-role': 'insp-act', hidden: true });
  $view.append($canvas, $card, $act);
  const $hint = el('p', { class: 'mc-insp-hint', 'data-role': 'insp-hint', role: 'status', 'aria-live': 'polite' });
  $root.append($view, $hint);
  $host.empty().append($root);
  return { $root, $view, $canvas, $card, $step, $title, $body, $tip, $act, $hint };
}

/** Paint the caption card: { step, title, body, tip }. An empty tip is not shown. */
export function paintCard(dom, card) {
  dom.$step.text(card.step);
  dom.$title.text(card.title);
  dom.$body.text(card.body);
  dom.$tip.text(card.tip).prop('hidden', card.tip === '');
}
