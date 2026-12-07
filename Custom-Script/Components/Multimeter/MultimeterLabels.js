import { el } from '../../Utils/DOMUtils.js';
import { HEADLINE_PARTS, LABEL_SHIFT } from './MultimeterConfig.js';

const GAP_Y = 18;
const GAP_X = 120;
const WIDE_STAGE = 560;

/**
 * Component labels: a short name next to each visible part, drawn as plain text over the 3D view. They are decoration (the parts
 * list is the accessible way to the names), so they are hidden from screen readers and never take the pointer.
 * With the machine assembled (or on a narrow stage) only a few labels show, so the picture stays calm; opened on a wide stage, every visible part is named.
 */
export function createLabels({ $stage, THREE, scene, camera, machine, lifecycle }) {
  const $layer = el('div', { class: 'mm-labels', 'aria-hidden': 'true' });
  $stage.append($layer);
  const names = new Map(machine.parts.map((part) => [part.id, part.name]));
  const nodes = new Map(machine.parts.map((part) => [part.id, el('span', { class: 'mm-label', hidden: true }, part.name)]));
  nodes.forEach(($node) => $layer.append($node));
  const headline = HEADLINE_PARTS.filter((id) => names.has(id));
  const point = new THREE.Vector3();
  let shown = false;
  lifecycle.add(() => $layer.remove());

  function hideAll() {
    if (shown) {
      nodes.forEach(($node) => $node.prop('hidden', true));
      shown = false;
    }
  }

  /** Place the labels for this state. `size` is the canvas size in pixels. */
  function update(state, size) {
    if (!state.labels || !(size?.width > 0)) {
      hideAll();
      return 0;
    }
    scene.root.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    const open = scene.opening > 0.35 && size.width >= WIDE_STAGE;
    const wanted = open ? [...names.keys()] : [...new Set([state.selected, ...headline].filter(Boolean))];
    const placed = [];
    wanted.forEach((id) => {
      const centre = scene.isShown(id) ? scene.centerOf(id) : null;
      if (!centre) {
        return;
      }
      point.copy(centre);
      if (LABEL_SHIFT[id]) {
        point.x += LABEL_SHIFT[id][0];
        point.y += LABEL_SHIFT[id][1];
        point.z += LABEL_SHIFT[id][2];
      }
      point.project(camera);
      if (point.z >= 1 || Math.abs(point.x) > 1 || Math.abs(point.y) > 1) {
        return;
      }
      placed.push({ id, x: (point.x * 0.5 + 0.5) * size.width, y: (-point.y * 0.5 + 0.5) * size.height });
    });
    placed.sort((a, b) => a.y - b.y);
    placed.forEach((item, index) => {
      const near = placed.slice(0, index).find((other) => Math.abs(other.x - item.x) < GAP_X && Math.abs(other.y - item.y) < GAP_Y);
      if (near) {
        item.y = near.y + GAP_Y;
      }
    });
    const live = new Set(placed.map((item) => item.id));
    nodes.forEach(($node, id) => {
      $node.prop('hidden', !live.has(id));
    });
    placed.forEach((item) => {
      nodes.get(item.id).css({ left: `${Math.round(item.x)}px`, top: `${Math.round(item.y)}px` }).toggleClass('mm-label--selected', item.id === state.selected);
    });
    shown = placed.length > 0;
    return placed.length;
  }

  return { update, $layer };
}
