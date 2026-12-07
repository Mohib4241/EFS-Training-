import { el } from '../../Utils/DOMUtils.js';

const GAP = 18;   // pixels between two labels that would overlap

/**
 * Part names written on the model. Each label sits at the middle of its part; when two would overlap, the lower one moves down.
 * The labels are for looking only (the parts list is the way to choose a part with the keyboard), so they are hidden from screen readers.
 * createLabels({ $host, parts: [{id, name}], project(id) -> {x, y}|null }) returns { setVisible(on), update(), destroy() }
 */
export function createLabels({ $host, parts, project }) {
  const $layer = el('div', { class: 'j429-labels', 'aria-hidden': 'true', hidden: true });
  const items = parts.map((part) => ({ id: part.id, $node: el('span', { class: 'j429-label', 'data-label': part.id }, part.name) }));
  items.forEach((item) => $layer.append(item.$node));
  $host.append($layer);
  let visible = false;

  function update() {
    if (!visible) {
      return;
    }
    const placed = items
      .map((item) => ({ item, at: project(item.id) }))
      .sort((a, b) => (a.at?.y ?? 0) - (b.at?.y ?? 0));
    let lastY = -Infinity;
    placed.forEach(({ item, at }) => {
      if (!at) {
        item.$node.prop('hidden', true);
        return;
      }
      const y = Math.max(at.y, lastY + GAP);
      lastY = y;
      item.$node.prop('hidden', false).css('transform', `translate(${Math.round(at.x)}px, ${Math.round(y)}px)`);
    });
  }

  return {
    setVisible(on) {
      visible = Boolean(on);
      $layer.prop('hidden', !visible);
      update();
    },
    update,
    get visible() {
      return visible;
    },
    destroy() {
      $layer.remove();
    },
  };
}
