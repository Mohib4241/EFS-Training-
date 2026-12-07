import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';
import { brief } from '../Shared/PartNotes.js';
import Tooltip from '../Shared/Tooltip.js';
import { TEXT } from './MeggerConfig.js';

const VIEW_BUTTONS = [
  { action: 'turn-left', label: 'Turn left', symbol: '↶', hint: 'Turn the model to the left. The Left arrow key does the same.' },
  { action: 'turn-right', label: 'Turn right', symbol: '↷', hint: 'Turn the model to the right. The Right arrow key does the same.' },
  { action: 'zoom-in', label: 'Zoom in', symbol: '+', hint: 'Come closer. The plus key does the same.' },
  { action: 'zoom-out', label: 'Zoom out', symbol: '−', hint: 'Move back. The minus key does the same.' },
  { action: 'reset-view', label: 'Reset view', symbol: '⟲', hint: 'Put the camera back where it started. The 0 key does the same.' },
];

/**
 * What sits on top of the 3D canvas: the canvas itself, the camera buttons, the card that names the part under the pointer,
 * the status readout, the part name labels and the message shown when 3D is not available. All of it is plain DOM.
 *
 *   buildOverlay({ $stage, lifecycle, actions: { 'turn-left': fn, ... } })
 *   -> { $canvas, setHover(part|null), setStatus(text), showFallback(text), setLabels(on), updateLabels(project) }
 */
export function buildOverlay({ $stage, lifecycle, machine, actions }) {
  const $canvas = el('canvas', {
    class: 'megger-canvas',
    tabindex: '0',
    role: 'img',
    'aria-label': `3D teaching model of the ${machine.name}. Drag to turn it, scroll or pinch to zoom, click a part to learn about it. Arrow Up and Down open and close it, Home assembles it, End explodes it.`,
  });
  const $hover = el('div', { class: 'megger-hover', 'aria-hidden': 'true', hidden: true });
  $hover.append(el('strong'), el('span'));
  const $status = el('output', { class: 'megger-status', 'aria-live': 'polite' }, 'Leads parked');
  const $labels = el('div', { class: 'megger-labels', 'aria-hidden': 'true', hidden: true });
  const $fallback = el('p', { class: 'megger-fallback', role: 'status', hidden: true });
  const $buttons = el('div', { class: 'megger-view-buttons', role: 'group', 'aria-label': 'Camera' });
  VIEW_BUTTONS.forEach((item) => {
    $buttons.append(el('button', { type: 'button', class: 'megger-view-button', 'data-view': item.action, 'aria-label': item.label }, item.symbol));
  });
  $stage.append($canvas, $labels, $hover, $status, $buttons, $fallback);

  const tooltip = new Tooltip({ $container: $stage, lifecycle });
  VIEW_BUTTONS.forEach((item) => tooltip.attach($buttons.find(`[data-view="${item.action}"]`), item.hint));
  lifecycle.on($buttons, 'click', '[data-view]', (event) => actions[$(event.currentTarget).attr('data-view')]?.());

  const labelNodes = new Map();
  machine.parts.filter((part) => part.id !== 'overview').forEach((part) => {
    const $label = el('span', { class: 'megger-label' }, part.name);
    labelNodes.set(part.id, $label);
    $labels.append($label);
  });

  lifecycle.add(() => {
    [$canvas, $labels, $hover, $status, $buttons, $fallback].forEach(($node) => $node.remove());
  });

  return {
    $canvas,
    tooltip,
    /** The card under the pointer: the part's name and a short line about it. */
    setHover(part) {
      $hover.prop('hidden', !part);
      if (part) {
        $hover.children('strong').text(part.name);
        $hover.children('span').text(brief(part.body, 110));
      }
    },
    setStatus(text) {
      $status.text(text);
    },
    showFallback(text = TEXT.fallback) {
      $fallback.text(text).prop('hidden', false);
      $canvas.prop('hidden', true);
      $buttons.prop('hidden', true);
    },
    setLabels(on) {
      $labels.prop('hidden', !on);
    },
    /** project(partId) -> { x, y, visible } in canvas pixels. Called while the labels are on. */
    updateLabels(project) {
      if ($labels.prop('hidden')) {
        return;
      }
      labelNodes.forEach(($label, id) => {
        const spot = project(id);
        $label.prop('hidden', !spot.visible).css({ left: `${Math.round(spot.x)}px`, top: `${Math.round(spot.y)}px` });
      });
    },
  };
}
