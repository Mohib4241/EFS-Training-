import { el } from '../../Utils/DOMUtils.js';

const GAP_Y = 18;
const GAP_X = 120;
const WIDE_STAGE = 560;
const EDGE_PAD = 4;

/**
 * Part-name labels: a short name next to each visible part, drawn as plain text over the 3D view. They are decoration (the parts
 * list is the accessible way to the names), so they are hidden from screen readers and never take the pointer. With the machine
 * assembled (or on a narrow stage) only the headline parts and the selected one show; opened on a wide stage every visible part is
 * named. A label is kept inside the canvas: its centre is moved in until the whole name fits, so nothing is cut at the edge.
 *
 *   const labels = createPartLabels({ $stage, THREE, scene, camera, machine, lifecycle, classPrefix, headline });
 *   labels.update(state, { width, height }) -> number of labels shown
 * `scene` needs root, opening, isShown(id) and centerOf(id). CSS: `.<prefix>-labels`, `.<prefix>-label`, `.<prefix>-label--selected`.
 */
export function createPartLabels({ $stage, THREE, scene, camera, machine, lifecycle, classPrefix, headline: headlineParts = [] }) {
  const $layer = el('div', { class: `${classPrefix}-labels`, 'aria-hidden': 'true' });
  $stage.append($layer);
  const names = new Map(machine.parts.map((part) => [part.id, part.name]));
  const nodes = new Map(machine.parts.map((part) => [part.id, el('span', { class: `${classPrefix}-label`, hidden: true }, part.name)]));
  nodes.forEach(($node) => $layer.append($node));
  const headline = headlineParts.filter((id) => names.has(id));
  const point = new THREE.Vector3();
  const widths = new Map();
  let shown = false;
  lifecycle.add(() => $layer.remove());

  function hideAll() {
    if (shown) {
      nodes.forEach(($node) => $node.prop('hidden', true));
      shown = false;
    }
  }

  /** The label's width in pixels (measured once it is visible, then remembered). */
  function widthOf(id) {
    if (!widths.has(id)) {
      const measured = nodes.get(id).get(0).offsetWidth;
      if (!(measured > 0)) {
        return 0;
      }
      widths.set(id, measured);
    }
    return widths.get(id);
  }

  function fit(x, width, size) {
    const half = width / 2 + EDGE_PAD;
    return half * 2 >= size ? size / 2 : Math.max(half, Math.min(size - half, x));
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
      point.copy(centre).project(camera);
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
      const $node = nodes.get(item.id);
      const x = fit(item.x, widthOf(item.id), size.width);
      $node.css({ left: `${Math.round(x)}px`, top: `${Math.round(item.y)}px` }).toggleClass(`${classPrefix}-label--selected`, item.id === state.selected);
    });
    shown = placed.length > 0;
    return placed.length;
  }

  return { update, $layer };
}
