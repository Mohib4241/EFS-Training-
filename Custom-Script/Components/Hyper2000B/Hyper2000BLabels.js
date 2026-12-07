import { el } from '../../Utils/DOMUtils.js';

/**
 * Part name labels laid over the machine. placeLabels() is pure: it takes the points where parts appear on screen and keeps
 * the labels that fit without covering one another (the most important first). createLabels() puts the words on the page.
 */
export const LABEL_HEIGHT = 24;
export const LABEL_PAD = 16;
export const CHAR_WIDTH = 7;

const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * @param {{id: string, name: string, x: number, y: number}[]} items  in priority order: the first is kept if it can be
 * @param {{width: number, height: number}} area  the size of the picture in pixels
 * @returns {{id: string, name: string, left: number, top: number}[]} labels that fit and do not cover one another
 */
export function placeLabels(items, area) {
  const placed = [];
  const out = [];
  items.forEach((item) => {
    if (![item.x, item.y].every(Number.isFinite)) {
      return;
    }
    const width = item.name.length * CHAR_WIDTH + LABEL_PAD;
    const rect = { x: item.x - width / 2, y: item.y - LABEL_HEIGHT - 6, width, height: LABEL_HEIGHT };
    rect.x = Math.min(Math.max(rect.x, 4), Math.max(4, area.width - width - 4));
    rect.y = Math.min(Math.max(rect.y, 4), Math.max(4, area.height - LABEL_HEIGHT - 4));
    if (area.width <= 0 || area.height <= 0 || placed.some((other) => overlaps(rect, other))) {
      return;
    }
    placed.push(rect);
    out.push({ id: item.id, name: item.name, left: rect.x, top: rect.y });
  });
  return out;
}

/**
 * Labels that follow the parts. `project(id)` gives {x, y} in pixels or null when the part is not visible.
 * Returns { setEnabled(bool), update(order), element, dispose() }.
 */
export function createLabels({ $host, lifecycle, machine, project, size }) {
  const $layer = el('div', { class: 'hyper-labels', 'aria-hidden': 'true' });
  $host.append($layer);
  const names = new Map(machine.parts.map((part) => [part.id, part.name]));
  const nodes = new Map();
  let enabled = false;
  const nodeFor = (id) => {
    if (!nodes.has(id)) {
      const $node = el('span', { class: 'hyper-label' }, names.get(id));
      $layer.append($node);
      nodes.set(id, $node);
    }
    return nodes.get(id);
  };
  lifecycle.add(() => {
    nodes.clear();
    $layer.remove();
  });

  return {
    element: $layer,
    setEnabled(value) {
      enabled = Boolean(value);
      $layer.prop('hidden', !enabled);
      if (!enabled) {
        nodes.forEach(($node) => $node.prop('hidden', true));
      }
    },
    /** Reposition the labels. `order` lists part ids, most important first. */
    update(order) {
      if (!enabled) {
        return [];
      }
      const items = order.flatMap((id) => {
        const point = project(id);
        return point ? [{ id, name: names.get(id), x: point.x, y: point.y }] : [];
      });
      const shown = placeLabels(items, size());
      const visible = new Set(shown.map((label) => label.id));
      names.forEach((_name, id) => {
        if (!visible.has(id) && nodes.has(id)) {
          nodes.get(id).prop('hidden', true);
        }
      });
      shown.forEach((label) => nodeFor(label.id).prop('hidden', false).css('transform', `translate(${Math.round(label.left)}px, ${Math.round(label.top)}px)`));
      return shown;
    },
  };
}
