/**
 * The animated lesson as a pure function of time. The lesson frames (from the maintenance data) give the order, the length and the
 * practice state before and after each step; a task scene turns each frame into a hand "script" (carry, press, look, effect, pair).
 * sampleDemo(demo, t) says what is on screen at time t (milliseconds), so any moment can be reached from any other, forward or
 * backward, and replays the same way. Parts only move because a hand carries them: the sample names the part and where the hand holds it.
 * No Three.js, no clock, no DOM.
 */
import { POSE_NAMES } from './HandPoses.js';

export const HAND_PACE_MS = 1250; // milliseconds per metre carried: a calm, readable pace (used when `paced` is on)
export const REACH_MS = 1750; // a press or a look needs time for the hand to come in, act and leave (used when `paced` is on)
export const smoother = (t) => t * t * t * (t * (t * 6 - 15) + 10);
export const clamp01 = (t) => Math.min(1, Math.max(0, t));
const lerp = (a, b, t) => a + (b - a) * t;
export const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const isPoint = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);

/** Where a hand rests when it is not needed: below the frame, a little toward the viewer, on its own side. */
export const offscreen = (side, near) => [near[0] + (side === 'left' ? -0.26 : 0.26), near[1] - 0.42, near[2] + 0.24];

/** Catmull-Rom through waypoints, spaced by distance so the hand moves at an even pace for t in 0..1. */
export function spline(points, t) {
  const n = points.length - 1;
  const cumulative = [0];
  for (let i = 1; i <= n; i += 1) {
    cumulative.push(cumulative[i - 1] + Math.max(1e-6, distance(points[i - 1], points[i])));
  }
  const target = clamp01(t) * cumulative[n];
  let i = 0;
  while (i < n - 1 && target > cumulative[i + 1]) {
    i += 1;
  }
  const u = (target - cumulative[i]) / (cumulative[i + 1] - cumulative[i]);
  const p0 = points[Math.max(0, i - 1)];
  const p1 = points[i];
  const p2 = points[i + 1];
  const p3 = points[Math.min(n, i + 2)];
  return [0, 1, 2].map((k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * u + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * u * u + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * u * u * u));
}

function pathLength(points) {
  let sum = 0;
  let last = points[0];
  for (let i = 1; i <= 80; i += 1) {
    const next = spline(points, i / 80);
    sum += distance(last, next);
    last = next;
  }
  return sum;
}

const SIDES = ['left', 'right'];
const checkSide = (side) => {
  if (!SIDES.includes(side)) {
    throw new RangeError(`A hand side is "left" or "right", not "${side}"`);
  }
};
const checkPoint = (point, what) => {
  if (!isPoint(point)) {
    throw new RangeError(`${what} must be three finite numbers`);
  }
};

/**
 * Script builders handed to task scenes. Each returns a plain object; buildDemo checks it. Positions are metres on the stage.
 * `t` holds the moments (0..1 of the step) at which things happen; `t.effect` is when the practice state changes to the "after" state.
 */
export const scripts = {
  /** Carry a part from one point to another: rise toward the viewer, arc over, settle. hands: [{ side, attach: [dx, dy, dz] }] */
  carry({ part, from, to, hands, pose = 'pinch', lift = 0.14, depth = 0.16, straight = false }) {
    checkPoint(from, 'carry from');
    checkPoint(to, 'carry to');
    if (!Array.isArray(hands) || hands.length === 0) {
      throw new RangeError('A carry needs at least one hand');
    }
    hands.forEach((hand) => {
      checkSide(hand.side);
      checkPoint(hand.attach, 'a hand attach offset');
    });
    const mix = lerp3(from, to, 0.5);
    const z = (p, q, u) => (straight ? lerp(p, q, u) : lerp(p, depth, u));
    const path = [from, [from[0], from[1] + lift * 0.5, z(from[2], to[2], 0.5)], [mix[0], Math.max(from[1], to[1]) + lift, straight ? mix[2] : depth],
      [to[0], to[1] + lift * 0.5, z(to[2], from[2], 0.5)], to];
    return { kind: 'carry', part, path, hands, pose, t: { grab: 0.24, carryStart: 0.3, carryEnd: 0.72, release: 0.78, effect: 0.76 } };
  },
  /** Press a latch, a lever or a button with a fingertip. */
  press({ point, side = 'right', part = null, pose = 'point' }) {
    checkPoint(point, 'press point');
    checkSide(side);
    return { kind: 'press', part, point, hand: side, pose, t: { arrive: 0.3, press: 0.46, effect: 0.46, release: 0.62 } };
  },
  /** Point at something and hold (an inspection). `choice` names the answer to highlight while pointing. */
  look({ point, side = 'right', choice = null }) {
    checkPoint(point, 'look point');
    checkSide(side);
    return { kind: 'look', point, hand: side, choice, pose: 'point', t: { arrive: 0.32, effect: 0.7, release: 0.82 } };
  },
  /** No hands: something happens by itself (the air-drying preview). `name` tells the scene which effect to show. */
  effect({ name = null, choice = null } = {}) {
    return { kind: 'effect', name, choice, t: { effect: 0.5 } };
  },
  /** Both hands follow a task-supplied motion. sample(p) -> { hands, held? }; effects: the fractions at which the actions land. */
  pair({ sample, effects = [0.5], name = null }) {
    if (typeof sample !== 'function') {
      throw new TypeError('A pair script needs a sample(p) function');
    }
    return { kind: 'pair', sample, name, t: { effects } };
  },
};
const KINDS = ['carry', 'press', 'look', 'effect', 'pair'];

/**
 * Builds a demonstration from the lesson frames.
 *   frames  [{ durationMs, from, to, ... }] (the plan's frames)
 *   script  (frame, index) => one of the scripts above, or null for "nothing to show" (an effect with no hands)
 *   scale   multiplies every frame's length (default 1, so the picture keeps pace with the lesson clock)
 *   paced   true: a long carry or a press takes at least as long as a calm hand needs (the demo then runs longer than the lesson)
 * @returns {{ steps: object[], duration: number }} each step: { frame, index, start, end, duration, script, effects, states }
 */
export function buildDemo(frames, { script, scale = 1, paced = false } = {}) {
  if (!Array.isArray(frames) || frames.length === 0) {
    throw new RangeError('A demonstration needs at least one lesson frame');
  }
  if (typeof script !== 'function') {
    throw new TypeError('buildDemo needs a script(frame) function');
  }
  if (!(scale > 0) || !Number.isFinite(scale)) {
    throw new RangeError('The demonstration scale must be a positive number');
  }
  let start = 0;
  const steps = frames.map((frame, index) => {
    if (!(frame?.durationMs > 0) || !Number.isFinite(frame.durationMs)) {
      throw new RangeError(`Lesson frame ${index} needs a positive durationMs`);
    }
    const s = script(frame, index) ?? scripts.effect({});
    if (!KINDS.includes(s.kind)) {
      throw new RangeError(`Unknown script kind "${s.kind}" for lesson frame ${index}`);
    }
    if (s.pose !== undefined && !POSE_NAMES.includes(s.pose)) {
      throw new RangeError(`Unknown hand pose "${s.pose}" for lesson frame ${index}`);
    }
    let duration = frame.durationMs * scale;
    if (paced && s.kind === 'carry') {
      duration = Math.max(duration, (pathLength(s.path) * HAND_PACE_MS) / (s.t.carryEnd - s.t.carryStart));
    } else if (paced && (s.kind === 'press' || s.kind === 'look')) {
      duration = Math.max(duration, REACH_MS);
    }
    const effects = s.t.effects ?? [s.t.effect];
    const step = { frame, index, start, end: start + duration, duration, script: s, effects, states: [frame.from, frame.to] };
    start += duration;
    return step;
  });
  return { steps, duration: start };
}

const clampTime = (demo, t) => Math.min(Math.max(0, Number.isFinite(t) ? t : 0), demo.duration);

/** Which lesson frame a time falls in (the last frame at the very end). */
export function frameAt(demo, t) {
  const at = Math.min(clampTime(demo, t), demo.duration - 1e-9);
  const index = demo.steps.findIndex((step) => at < step.end);
  return index < 0 ? demo.steps.length - 1 : index;
}

/** The time at which a step's action has just landed: what a still picture (reduced motion) should show. */
export function staticTime(demo, index) {
  const step = demo.steps[Math.min(demo.steps.length - 1, Math.max(0, index))];
  return step.start + step.duration * Math.min(...step.effects, 1);
}

const hiddenHand = (side) => ({ side, target: [0, -1, 0.4], pose: [['relaxed', 1]], visible: false });

/**
 * What is on screen at time t (milliseconds from the start; clamped to the demonstration).
 * @returns {{ index, progress, hands, held, state, step, choice, effect }}
 *   hands   [{ side, target: [x, y, z], pose: [[name, weight], ...], visible }]: always one entry for each side
 *   held    { part, anchor: [x, y, z] } while a hand carries a part, else null
 *   state   the practice state whose resting places apply now (the "after" state once the action has landed)
 *   choice  the answer being pointed at (decision steps), effect: { name, progress } for hand-free steps
 */
export function sampleDemo(demo, t) {
  const index = frameAt(demo, t);
  const step = demo.steps[index];
  const p = clamp01((clampTime(demo, t) - step.start) / step.duration);
  const s = step.script;
  let hands = [];
  let held = null;
  let choice = null;
  let effect = null;
  const landed = step.effects.filter((e) => p >= e).length;
  const state = step.states[Math.min(landed, step.states.length - 1)];

  if (s.kind === 'carry') {
    const { grab, carryStart, carryEnd, release } = s.t;
    const start = s.path[0];
    const end = s.path.at(-1);
    const moving = p >= carryStart && p <= carryEnd;
    const anchor = moving ? spline(s.path, smoother((p - carryStart) / (carryEnd - carryStart))) : p > carryEnd ? end : start;
    const grip = smoother(clamp01((p - (grab - 0.05)) / 0.1)) * (1 - smoother(clamp01((p - release) / 0.08)));
    if (p >= grab && p < release) {
      held = { part: s.part, anchor };
    }
    hands = s.hands.map(({ side, attach }) => {
      const at = (q) => [q[0] + attach[0], q[1] + attach[1], q[2] + attach[2]];
      let target;
      if (p < grab) {
        target = lerp3(offscreen(side, at(start)), at(start), smoother(p / grab));
      } else if (p <= release) {
        target = at(anchor);
      } else {
        target = lerp3(at(end), offscreen(side, at(end)), smoother(clamp01((p - release) / (1 - release))));
      }
      return { side, target, pose: [['relaxed', 1 - grip], [s.pose, grip]], visible: true };
    });
  } else if (s.kind === 'press' || s.kind === 'look') {
    const { arrive, release } = s.t;
    const point = s.point;
    const hover = [point[0], point[1] + 0.07, point[2] + 0.05];
    const far = offscreen(s.hand, point);
    const pose = s.pose ?? 'point';
    let target;
    let blend;
    if (p < arrive) {
      const u = smoother(p / arrive);
      target = lerp3(far, hover, u);
      blend = [['relaxed', 1 - u], [pose, u]];
    } else if (p < release) {
      if (s.kind === 'press') {
        const down = smoother(clamp01((p - arrive) / (s.t.press - arrive)));
        const up = smoother(clamp01((p - s.t.press) / (release - s.t.press)));
        target = lerp3(lerp3(hover, point, down), hover, up);
      } else {
        const u = smoother(clamp01((p - arrive) / 0.12));
        const settle = 1 - smoother(clamp01((p - release + 0.1) / 0.1));
        const wobble = 0.004 * Math.sin(p * 40) * settle;
        target = lerp3(hover, [point[0] + wobble, point[1] + 0.012, point[2] + 0.02], u);
      }
      blend = [[pose, 1]];
    } else {
      const u = smoother(clamp01((p - release) / (1 - release)));
      const from = s.kind === 'look' ? [point[0], point[1] + 0.012, point[2] + 0.02] : hover;
      target = lerp3(from, far, u);
      blend = [[pose, 1 - u], ['relaxed', u]];
    }
    hands.push({ side: s.hand, target, pose: blend, visible: true });
    if (s.kind === 'look' && s.choice && p >= arrive) {
      choice = s.choice;
    }
  } else if (s.kind === 'effect') {
    effect = { name: s.name, progress: p };
    if (s.choice && p < s.t.effect) {
      choice = s.choice;
    }
  } else if (s.kind === 'pair') {
    const out = s.sample(p);
    hands = out.hands ?? [];
    held = out.held ?? null;
    if (s.name) {
      effect = { name: s.name, progress: p };
    }
  }
  SIDES.forEach((side) => {
    if (!hands.some((hand) => hand.side === side)) {
      hands.push(hiddenHand(side));
    }
  });
  return { index, progress: p, hands, held, state, step, choice, effect };
}
