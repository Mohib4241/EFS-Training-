import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';
import { isFiniteNumber } from '../../Utils/Validation.js';
import Lifecycle from './Lifecycle.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const WIDTH = 460;
const HEIGHT = 240;
const PAD = { left: 56, right: 16, top: 16, bottom: 44 };
const MAX_SERIES = 3;
let chartCounter = 0;

const svg = (tag, attributes = {}, text = '') => {
  const node = document.createElementNS(SVG_NS, tag);
  Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, String(value)));
  if (text !== '') {
    node.textContent = text;
  }
  return node;
};

const round = (value) => Number(value.toFixed(2));
const label = (value) => (typeof value === 'number' ? round(value).toLocaleString('en-GB', { maximumFractionDigits: 2 }) : String(value));

/** Round, evenly spaced tick values that cover [min, max]. Pure. */
export function niceTicks(min, max, count = 4) {
  if (!isFiniteNumber(min) || !isFiniteNumber(max)) {
    return [0, 1];
  }
  const low = Math.min(min, max);
  const high = Math.max(min, max);
  if (low === high) {
    return [low - 1, low, low + 1].map(round);
  }
  const rough = (high - low) / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const unit = [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= rough) ?? 10 * power;
  const ticks = [];
  for (let tick = Math.floor(low / unit) * unit; tick <= Math.ceil(high / unit) * unit + unit / 1e6; tick += unit) {
    ticks.push(round(tick));
  }
  return ticks;
}

/** Keep only usable points: finite y, and a finite x unless the chart is a bar chart (labels). */
const cleanPoints = (points, categorical) => (Array.isArray(points) ? points : [])
  .filter((point) => point && isFiniteNumber(point.y) && (categorical ? point.x !== undefined && point.x !== null : isFiniteNumber(point.x)))
  .map((point) => ({ x: point.x, y: point.y }));

/**
 * Small accessible SVG chart. No library.
 * new ExperimentChart({ $host, lifecycle? }).update({ type: 'line'|'bar', points | series: [{name, points}], xLabel, yLabel, marker: {x, y, label}, title })
 * Bar chart: point.x is the bar's name. Every chart has a text table (inside "Show the numbers").
 */
export default class ExperimentChart {
  constructor({ $host, lifecycle = null }) {
    this.$host = $host;
    this.ownsLifecycle = lifecycle === null;
    this.lifecycle = lifecycle ?? new Lifecycle();
    this.id = `ec${++chartCounter}`;
    this.$root = el('figure', { class: 'experiment-chart' });
    this.$host.append(this.$root);
    this.lifecycle.add(() => this.$root.remove());
  }

  update({ type = 'line', points, series, xLabel = '', yLabel = '', marker = null, title = 'Chart' } = {}) {
    const bar = type === 'bar';
    const lines = (Array.isArray(series) ? series : [{ name: yLabel || 'Values', points }])
      .slice(0, MAX_SERIES)
      .map((item) => ({ name: String(item?.name ?? ''), points: cleanPoints(item?.points, bar) }))
      .filter((item) => item.points.length > 0);
    this.$root.empty();
    if (lines.length === 0) {
      this.$root.append(el('p', { class: 'chart-empty', role: 'status' }, 'No chart for these inputs.'));
      return this;
    }
    const description = this.#describe(lines, xLabel, yLabel, marker, bar);
    const $figure = $(this.$root);
    $figure.append(this.#draw({ lines, bar, xLabel, yLabel, marker, title, description }), this.#legend(lines), this.#table(lines, xLabel, yLabel));
    return this;
  }

  destroy() {
    if (this.ownsLifecycle) {
      this.lifecycle.destroy();
    } else {
      this.$root.remove();
    }
  }

  #describe(lines, xLabel, yLabel, marker, bar) {
    const first = lines[0].points;
    const ys = lines.flatMap((item) => item.points.map((point) => point.y));
    const parts = [`${bar ? 'Bar' : 'Line'} chart of ${yLabel || 'values'}${xLabel ? ` against ${xLabel}` : ''}.`,
      `${first.length} points. Lowest ${label(Math.min(...ys))}, highest ${label(Math.max(...ys))}.`];
    if (marker && isFiniteNumber(marker.y)) {
      parts.push(`${marker.label ?? 'Selected'}: ${label(marker.x)}, ${label(marker.y)}.`);
    }
    return parts.join(' ');
  }

  #draw({ lines, bar, xLabel, yLabel, marker, title, description }) {
    const all = lines.flatMap((item) => item.points);
    const yTicks = niceTicks(Math.min(0, ...all.map((point) => point.y)), Math.max(...all.map((point) => point.y)));
    const yMin = yTicks[0];
    const yMax = yTicks[yTicks.length - 1];
    const innerW = WIDTH - PAD.left - PAD.right;
    const innerH = HEIGHT - PAD.top - PAD.bottom;
    const toY = (value) => PAD.top + innerH - ((value - yMin) / (yMax - yMin)) * innerH;
    const names = bar ? lines[0].points.map((point) => point.x) : [];
    const xs = bar ? [] : all.map((point) => point.x);
    const xTicks = bar ? [] : niceTicks(Math.min(...xs), Math.max(...xs));
    const xMin = bar ? 0 : xTicks[0];
    const xMax = bar ? 1 : xTicks[xTicks.length - 1];
    const toX = (value) => PAD.left + ((value - xMin) / (xMax - xMin)) * innerW;
    const titleId = `${this.id}-t`;
    const descId = `${this.id}-d`;
    const $svg = svg('svg', { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, role: 'img', class: 'chart-svg', 'aria-labelledby': `${titleId} ${descId}` });
    $svg.append(svg('title', { id: titleId }, title), svg('desc', { id: descId }, description));
    yTicks.forEach((tick) => {
      $svg.append(svg('line', { class: 'chart-grid', x1: PAD.left, x2: WIDTH - PAD.right, y1: toY(tick), y2: toY(tick) }));
      $svg.append(svg('text', { class: 'chart-tick', x: PAD.left - 6, y: toY(tick) + 4, 'text-anchor': 'end' }, label(tick)));
    });
    xTicks.forEach((tick) => $svg.append(svg('text', { class: 'chart-tick', x: toX(tick), y: HEIGHT - PAD.bottom + 16, 'text-anchor': 'middle' }, label(tick))));
    $svg.append(svg('line', { class: 'chart-axis', x1: PAD.left, x2: WIDTH - PAD.right, y1: toY(Math.max(yMin, 0)), y2: toY(Math.max(yMin, 0)) }));
    $svg.append(svg('line', { class: 'chart-axis', x1: PAD.left, x2: PAD.left, y1: PAD.top, y2: PAD.top + innerH }));
    if (bar) {
      this.#drawBars($svg, { lines, names, toY, innerW, marker, zero: Math.max(yMin, 0) });
    } else {
      lines.forEach((item, index) => {
        const path = item.points.map((point, at) => `${at === 0 ? 'M' : 'L'}${round(toX(point.x))} ${round(toY(point.y))}`).join('');
        $svg.append(svg('path', { class: `chart-line chart-series-${index}`, d: path, fill: 'none' }));
      });
      if (marker && isFiniteNumber(marker.x) && isFiniteNumber(marker.y)) {
        $svg.append(svg('line', { class: 'chart-marker-line', x1: toX(marker.x), x2: toX(marker.x), y1: PAD.top, y2: PAD.top + innerH }));
        $svg.append(svg('circle', { class: 'chart-marker', cx: toX(marker.x), cy: toY(marker.y), r: 5 }));
        const nearRight = toX(marker.x) > WIDTH - 110;
        $svg.append(svg('text', { class: 'chart-marker-label', x: toX(marker.x) + (nearRight ? -8 : 8), y: Math.max(PAD.top + 10, toY(marker.y) - 8), 'text-anchor': nearRight ? 'end' : 'start' }, marker.label ?? 'Selected'));
      }
    }
    $svg.append(svg('text', { class: 'chart-axis-label', x: PAD.left + innerW / 2, y: HEIGHT - 6, 'text-anchor': 'middle' }, xLabel));
    $svg.append(svg('text', { class: 'chart-axis-label', transform: `translate(14 ${PAD.top + innerH / 2}) rotate(-90)`, 'text-anchor': 'middle' }, yLabel));
    return $svg;
  }

  #drawBars($svg, { lines, names, toY, innerW, marker, zero }) {
    const slot = innerW / names.length;
    const gap = Math.min(10, slot * 0.2);
    const width = (slot - gap) / lines.length;
    lines.forEach((item, index) => item.points.forEach((point, at) => {
      const x = PAD.left + at * slot + gap / 2 + index * width;
      const top = Math.min(toY(point.y), toY(zero));
      const mark = marker && String(marker.x) === String(point.x);
      $svg.append(svg('rect', { class: `chart-bar chart-series-${index}${mark ? ' is-marked' : ''}`, x: round(x), y: round(top), width: round(width), height: round(Math.abs(toY(point.y) - toY(zero))), rx: 3 }));
    }));
    names.forEach((name, at) => $svg.append(svg('text', { class: 'chart-tick', x: PAD.left + at * slot + slot / 2, y: HEIGHT - PAD.bottom + 16, 'text-anchor': 'middle' }, label(name))));
    if (marker && isFiniteNumber(marker.y)) {
      const at = names.findIndex((name) => String(name) === String(marker.x));
      if (at >= 0) {
        $svg.append(svg('circle', { class: 'chart-marker', cx: PAD.left + at * slot + slot / 2, cy: toY(marker.y), r: 5 }));
      }
    }
  }

  #legend(lines) {
    const $legend = el('ul', { class: 'chart-legend' });
    if (lines.length > 1) {
      lines.forEach((item, index) => $legend.append(el('li', { class: `chart-series-${index}` }, item.name || `Series ${index + 1}`)));
    }
    return $legend.prop('hidden', lines.length < 2);
  }

  #table(lines, xLabel, yLabel) {
    const $details = el('details', { class: 'chart-data' });
    $details.append(el('summary', {}, 'Show the numbers'));
    const $table = el('table');
    $table.append(el('caption', {}, `${yLabel || 'Values'}${xLabel ? ` by ${xLabel}` : ''}`));
    const $head = el('tr').append(el('th', { scope: 'col' }, xLabel || 'Input'));
    lines.forEach((item) => $head.append(el('th', { scope: 'col' }, lines.length > 1 ? item.name : yLabel || 'Value')));
    $table.append(el('thead').append($head));
    const $body = el('tbody');
    lines[0].points.forEach((point, at) => {
      const $row = el('tr').append(el('th', { scope: 'row' }, label(point.x)));
      lines.forEach((item) => $row.append(el('td', {}, item.points[at] ? label(item.points[at].y) : '—')));
      $body.append($row);
    });
    return $details.append($table.append($body));
  }
}
