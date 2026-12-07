/**
 * Name labels beside the parts. layoutLabels is pure: it spreads the labels into a left and a right column (by which side of the view the part
 * is on), stacks each column top to bottom so no two labels overlap, keeps every label inside the view, and returns the end of a leader line
 * from each label to its part.
 * items: [{id, name, x, y}] with x and y the part's screen position in pixels.
 * Returns [{id, name, left, top, width, side, lineX, lineY, anchorX, anchorY}] (lineX/lineY on the label edge, anchorX/anchorY on the part).
 */
const HEIGHT = 26;
const GAP = 4;
const EDGE = 4;
const widthOf = (name) => Math.round(String(name).length * 7.2 + 18);

/** Stack one column: keep each label near its part, never overlap, and slide the stack up when it would run off the bottom. */
function stack(column, height) {
  const step = HEIGHT + GAP;
  const tops = [];
  column.forEach((item, index) => {
    const wanted = Math.max(EDGE, item.y - HEIGHT / 2);
    tops.push(index === 0 ? wanted : Math.max(wanted, tops[index - 1] + step));
  });
  const lowest = height - HEIGHT - EDGE;
  for (let index = tops.length - 1; index >= 0; index -= 1) {
    const limit = index === tops.length - 1 ? lowest : tops[index + 1] - step;
    tops[index] = Math.max(EDGE, Math.min(tops[index], limit));
  }
  return tops;
}

export function layoutLabels(items, { width, height }) {
  if (!(width > 0) || !(height > 0)) {
    return [];
  }
  const sorted = items.filter((item) => Number.isFinite(item.x) && Number.isFinite(item.y)).sort((a, b) => a.y - b.y || a.x - b.x);
  const widest = sorted.reduce((most, item) => Math.max(most, widthOf(item.name)), 0);
  const twoColumns = widest * 2 + GAP * 3 <= width;   // on a narrow view everything goes into one column
  const sideOf = (item) => (twoColumns && item.x < width / 2 ? 'left' : 'right');
  const placed = [];
  ['left', 'right'].forEach((side) => {
    const column = sorted.filter((item) => sideOf(item) === side);
    const tops = stack(column, height);
    column.forEach((item, index) => {
      const w = widthOf(item.name);
      const left = side === 'left' ? EDGE : Math.max(EDGE, width - w - EDGE);
      placed.push({
        id: item.id, name: item.name, left, top: tops[index], width: w, side,
        lineX: side === 'left' ? left + w : left, lineY: tops[index] + HEIGHT / 2, anchorX: item.x, anchorY: item.y,
      });
    });
  });
  return placed;
}
