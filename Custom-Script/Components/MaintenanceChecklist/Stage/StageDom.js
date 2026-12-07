import { $ } from '../../../Utils/jq.js';
import { el } from '../../../Utils/DOMUtils.js';
import { tileModel } from './StageLayout.js';

// The markup of the 3D lesson stage and the function that paints the numbered step tiles. The look is in
// Custom-style/MaintenanceChecklist/MaintenanceChecklist.css (.mc-3d*); this file only builds elements and sets attributes.
const TEXT = Object.freeze({
  model: (title) => `3D model: ${title}. In practice you can drag parts, or use the step buttons under the model.`,
  steps: 'Steps',
  buttons: 'Do this step on the model',
});

/** Build the stage markup inside `$host` (emptying it first) and return its parts. */
export function buildStageDom($host, task) {
  const $root = el('div', { class: 'mc-3d', 'data-stage-kind': 'three', 'data-layout': 'wide', 'data-mode': 'lesson' });
  const $view = el('div', { class: 'mc-3d-view' });
  const $canvas = el('canvas', { class: 'mc-3d-canvas', tabindex: '0', role: 'img', 'aria-label': TEXT.model(task.title) });
  const $tiles = el('ol', { class: 'mc-3d-tiles', 'aria-label': TEXT.steps });
  const $hint = el('p', { class: 'mc-3d-hint', role: 'status', 'aria-live': 'polite' });
  const $actions = el('div', { class: 'mc-3d-actions', role: 'group', 'aria-label': TEXT.buttons, hidden: true });
  $view.append($canvas);
  $root.append($view, $tiles, $hint, $actions);
  $host.empty().append($root);
  return { $root, $view, $canvas, $tiles, $hint, $actions };
}

/** Paint the step tiles: which one is current, and whether the layout is a phone (the stylesheet hides the labels there). */
export function paintStepTiles($tiles, steps, current, phone) {
  const model = tileModel(steps, current, { phone });
  if ($tiles.children().length !== model.tiles.length) {
    $tiles.empty();
    model.tiles.forEach((tile) => {
      $tiles.append($('<li class="mc-3d-tile"></li>').attr('data-index', tile.index)
        .append(el('span', { class: 'mc-3d-tile-no' }, String(tile.number)), el('span', { class: 'mc-3d-tile-label' }, tile.label)));
    });
  }
  $tiles.children().each((i, node) => {
    const tile = model.tiles[i];
    const $tile = $(node).attr('data-status', tile.status);
    if (tile.status === 'current') {
      $tile.attr('aria-current', 'step');
    } else {
      $tile.removeAttr('aria-current');
    }
    $tile.attr('title', tile.label);
  });
}
