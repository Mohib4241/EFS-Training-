import { LANES } from './Hyper2000BConfig.js';

/**
 * The scrubber's floor pass, as pure maths so it can be tested. It drives forward (brush first) in overlapping lanes, turns at each
 * end and comes back round to the start. The lane spacing is less than the brush width, so the passes overlap.
 * Lanes run along z; the machine faces its direction of travel (facing +z is yaw 0).
 */
const STEP = 0.02;

export function buildPath({ x: lanes = LANES.x, end = LANES.end, turn = LANES.turn } = {}) {
  const pieces = [];
  const line = (a, b) => pieces.push({ kind: 'line', a, b });
  const arc = (c, r, from, to) => pieces.push({ kind: 'arc', c, r, from, to });
  lanes.forEach((x, i) => {
    const up = i % 2 === 0;
    line([x, up ? -end : end], [x, up ? end : -end]);
    if (i < lanes.length - 1) {
      const middle = (x + lanes[i + 1]) / 2;
      arc([middle, up ? end : -end], turn, Math.PI, up ? 0 : 2 * Math.PI);
    }
  });
  // Back round to the start: a quarter turn, along the near edge, and a quarter turn into the first lane again.
  const last = lanes.at(-1);
  const first = lanes[0];
  const edge = -end - turn;
  arc([last - turn, -end], turn, 0, -Math.PI / 2);
  line([last - turn, edge], [first + turn, edge]);
  arc([first + turn, -end], turn, -Math.PI / 2, -Math.PI);

  const points = [];
  pieces.forEach((piece) => {
    const length = piece.kind === 'line' ? Math.hypot(piece.b[0] - piece.a[0], piece.b[1] - piece.a[1]) : Math.abs(piece.to - piece.from) * piece.r;
    const count = Math.ceil(length / STEP);
    for (let k = points.length ? 1 : 0; k <= count; k += 1) {
      const t = k / count;
      points.push(piece.kind === 'line'
        ? [piece.a[0] + (piece.b[0] - piece.a[0]) * t, piece.a[1] + (piece.b[1] - piece.a[1]) * t]
        : [piece.c[0] + piece.r * Math.cos(piece.from + (piece.to - piece.from) * t), piece.c[1] + piece.r * Math.sin(piece.from + (piece.to - piece.from) * t)]);
    }
  });
  const lengths = [0];
  for (let k = 1; k < points.length; k += 1) {
    lengths.push(lengths[k - 1] + Math.hypot(points[k][0] - points[k - 1][0], points[k][1] - points[k - 1][1]));
  }
  return { points, lengths, total: lengths.at(-1) };
}

export const SCRUB_PATH = buildPath();

/** Where the machine is after travelling `s` metres along the loop: x, z and its heading (yaw about y). Non-finite input gives the parking place. */
export function scrubPose(s, path = SCRUB_PATH) {
  if (!Number.isFinite(s)) {
    return { x: 0, z: 0, yaw: 0 };
  }
  const { points, lengths, total } = path;
  const distance = ((s % total) + total) % total;
  let low = 0;
  let high = lengths.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (lengths[middle] <= distance) {
      low = middle;
    } else {
      high = middle;
    }
  }
  const a = points[low];
  const b = points[high];
  const fraction = (distance - lengths[low]) / ((lengths[high] - lengths[low]) || 1);
  return { x: a[0] + (b[0] - a[0]) * fraction, z: a[1] + (b[1] - a[1]) * fraction, yaw: Math.atan2(b[0] - a[0], b[1] - a[1]) };
}

/** The shortest turn from one heading to another, so easing never spins the long way round. */
export const turnTo = (from, to) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from));
