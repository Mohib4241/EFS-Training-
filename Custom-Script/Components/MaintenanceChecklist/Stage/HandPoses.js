import { CHAINS, REST } from './HandRig.js';

/**
 * Authored hand poses as 21 landmarks (63 numbers; right-hand convention: +y along the fingers, +x thumb side, +z out of the palm).
 * Fingers use forward kinematics from per-joint flexion; the thumb uses cyclic-coordinate-descent inverse kinematics toward a target,
 * so a pinch really closes and a tuck really lands on the curled fingers. Bone lengths always stay those of the rest hand.
 * Pure maths on plain numbers (no Three.js), so it is the same in the browser and in tests.
 *
 * pose fields: index, middle, ring, pinky = [knuckle, middle joint, tip joint, spread] in radians;
 *              thumb = { tip: [x, y, z] } (reach that point), { tuck: [x, y, z] } (same, for a tucked thumb) or { toFinger } (touch that fingertip).
 */
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const LENGTHS = Object.fromEntries(Object.entries(CHAINS).map(([name, chain]) => [name, [0, 1, 2].map((i) => norm(sub(REST[chain[i + 1]], REST[chain[i]])))]));

export const POSES = Object.freeze({
  open: { index: [0, 0, 0, 0.05], middle: [0, 0, 0, 0], ring: [0, 0, 0, -0.04], pinky: [0, 0, 0, -0.1], thumb: { tip: [0.07, 0.099, 0.016] } },
  relaxed: {
    index: [0.2, 0.25, 0.15, 0.03], middle: [0.25, 0.3, 0.15, 0], ring: [0.3, 0.35, 0.15, -0.03], pinky: [0.35, 0.4, 0.15, -0.06], thumb: { tip: [0.062, 0.092, 0.03] },
  },
  // Thumb and index tips meet; the other fingers curl loosely out of the way.
  pinch: {
    index: [1.0, 1.15, 0.3, 0], middle: [0.65, 1.0, 0.5, 0], ring: [0.8, 1.1, 0.5, -0.04], pinky: [0.9, 1.1, 0.5, -0.08], thumb: { toFinger: 'index' },
  },
  // Index extended, the others curled, thumb tucked: for pressing buttons and latches.
  point: {
    index: [0.05, 0.02, 0.02, 0], middle: [1.35, 1.5, 0.9, 0], ring: [1.4, 1.5, 0.9, -0.04], pinky: [1.4, 1.5, 0.9, -0.08], thumb: { tuck: [0.03, 0.09, 0.03] },
  },
  // A hand wrapped around a handle.
  grip: {
    index: [0.85, 1.0, 0.7, 0], middle: [1.0, 1.1, 0.7, 0], ring: [1.1, 1.1, 0.7, -0.03], pinky: [1.15, 1.1, 0.7, -0.06], thumb: { tuck: [0.045, 0.1, 0.045] },
  },
  // Washing and drying: a flat hand, a cupped hand under water, spread fingers, curled fingertips.
  flat: { index: [0.02, 0.02, 0, 0.03], middle: [0.02, 0.02, 0, 0], ring: [0.02, 0.02, 0, -0.03], pinky: [0.02, 0.02, 0, -0.06], thumb: { tip: [0.05, 0.088, 0.012] } },
  cup: { index: [0.35, 0.35, 0.15, 0.02], middle: [0.4, 0.4, 0.15, 0], ring: [0.45, 0.4, 0.15, -0.02], pinky: [0.5, 0.45, 0.15, -0.05], thumb: { tip: [0.056, 0.082, 0.034] } },
  spread: { index: [0.05, 0.05, 0, 0.2], middle: [0.05, 0.05, 0, 0.04], ring: [0.05, 0.05, 0, -0.12], pinky: [0.05, 0.05, 0, -0.26], thumb: { tip: [0.088, 0.078, 0.012] } },
  claw: { index: [0.75, 0.95, 0.55, 0.02], middle: [0.8, 0.95, 0.55, 0], ring: [0.85, 0.95, 0.55, -0.02], pinky: [0.9, 0.95, 0.55, -0.04], thumb: { toFinger: 'middle' } },
});
export const POSE_NAMES = Object.freeze(Object.keys(POSES));
const FINGERS = ['index', 'middle', 'ring', 'pinky'];

function fingerChain(name, [mcp, pip, dip, spread], out) {
  const chain = CHAINS[name];
  let [x, y, z] = REST[chain[0]];
  out.set([x, y, z], chain[0] * 3);
  let angle = 0;
  [mcp, pip, dip].forEach((flex, i) => {
    angle += flex;
    const length = LENGTHS[name][i];
    x += Math.sin(spread) * Math.cos(angle) * length;
    y += Math.cos(spread) * Math.cos(angle) * length;
    z += Math.sin(angle) * length;
    out.set([x, y, z], chain[i + 1] * 3);
  });
}

/** Rotate point p about the axis through `origin` (a unit vector) by `angle`, using Rodrigues' formula. */
function rotateAbout(p, origin, axis, angle) {
  const v = sub(p, origin);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const k = cross(axis, v);
  const d = dot(axis, v) * (1 - c);
  return [0, 1, 2].map((i) => origin[i] + v[i] * c + k[i] * s + axis[i] * d);
}

/** Any unit vector at right angles to v (used when the thumb points exactly away from its goal). */
function perpendicular(v) {
  const p = cross(v, Math.abs(v[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]);
  return p.map((n) => n / norm(p));
}

/** Cyclic coordinate descent over the three thumb joints so the tip reaches `goal`. Each step is limited, so the thumb sweeps. */
function reachThumb(out, goal) {
  const chain = CHAINS.thumb;
  const joints = chain.map((i) => [...REST[i]]);
  for (let iteration = 0; iteration < 28; iteration += 1) {
    for (let j = 2; j >= 0; j -= 1) {
      const from = sub(joints[3], joints[j]);
      const to = sub(goal, joints[j]);
      if (norm(from) * norm(to) >= 1e-9) {
        const axis = cross(from, to);
        const sin = norm(axis);
        const angle = Math.min(0.5, Math.atan2(sin, dot(from, to)));
        if (angle > 1e-9) {
          const unit = sin > 1e-9 ? axis.map((n) => n / sin) : perpendicular(from);
          for (let k = j + 1; k < 4; k += 1) {
            joints[k] = rotateAbout(joints[k], joints[j], unit, angle);
          }
        }
      }
    }
    if (norm(sub(joints[3], goal)) ** 2 < 1e-8) {
      break;
    }
  }
  joints.forEach((joint, i) => out.set(joint, chain[i] * 3));
}

/**
 * Landmarks for a (possibly blended) pose. `blend` is [[name, weight], ...]; the weights are normalised.
 * Returns `out` (a Float64Array of 63 numbers). An unknown pose name or a bad weight throws RangeError.
 */
export function poseLandmarks(blend, out = new Float64Array(63)) {
  if (!Array.isArray(blend) || blend.length === 0) {
    throw new RangeError('A hand pose blend needs at least one [name, weight] pair');
  }
  blend.forEach(([name, weight]) => {
    if (!Object.hasOwn(POSES, name)) {
      throw new RangeError(`Unknown hand pose ${name}`);
    }
    if (!Number.isFinite(weight) || weight < 0) {
      throw new RangeError(`Hand pose weight for ${name} must be zero or more`);
    }
  });
  const total = blend.reduce((sum, [, weight]) => sum + weight, 0) || 1;
  const spec = Object.fromEntries(FINGERS.map((finger) => [finger, [0, 0, 0, 0]]));
  let thumbFinger = null;
  let thumbFingerWeight = 0;
  const tip = [0, 0, 0];
  blend.forEach(([name, weight]) => {
    const pose = POSES[name];
    const w = weight / total;
    FINGERS.forEach((finger) => pose[finger].forEach((value, k) => {
      spec[finger][k] += value * w;
    }));
    if (pose.thumb.toFinger) {
      thumbFinger = pose.thumb.toFinger;
      thumbFingerWeight += w;
    } else {
      (pose.thumb.tip ?? pose.thumb.tuck).forEach((value, k) => {
        tip[k] += value * w;
      });
    }
  });
  out.fill(0);
  FINGERS.forEach((finger) => fingerChain(finger, spec[finger], out));
  let goal = tip;
  if (thumbFinger && thumbFingerWeight > 0) {
    const t = CHAINS[thumbFinger][3] * 3;
    goal = [tip[0] + out[t] * thumbFingerWeight, tip[1] + out[t + 1] * thumbFingerWeight, tip[2] + out[t + 2] * thumbFingerWeight + 0.004 * thumbFingerWeight];
  }
  reachThumb(out, goal);
  return out;
}
