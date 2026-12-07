import { poseLandmarks } from './HandPoses.js';

/**
 * Placing a hand so a chosen contact point (where thumb meets finger, or the fingertip) lands on a world position.
 * Pure maths on plain arrays: matrices are 9 numbers, row by row; quaternions are [x, y, z, w]. The rig applies the result.
 */
// Contact point per pose, as landmark indices: [a, b] means the midpoint of a and b.
const CONTACT = {
  pinch: [4, 8], point: [8, 8], grip: [4, 6], relaxed: [4, 8], open: [4, 8], flat: [0, 9], cup: [0, 9], spread: [0, 9], claw: [8, 12],
};
// How the hand is held for each pose: fingers tipped slightly up so the forearm drops toward the viewer, as a learner's own would;
// a grip around the head turns the palm inward.
const HOLD = {
  relaxed: { pitch: 0.15, roll: 0 }, open: { pitch: 0.15, roll: 0 }, pinch: { pitch: 0.3, roll: 0 }, point: { pitch: 0.12, roll: 0 },
  grip: { pitch: 0.22, roll: Math.PI / 2 }, flat: { pitch: 0.15, roll: 0 }, cup: { pitch: 0.1, roll: 0 }, spread: { pitch: 0.15, roll: 0 }, claw: { pitch: 0.3, roll: 0 },
};
const scratch = new Float64Array(63);

const mul = (a, b) => {
  const out = new Array(9);
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 3; c += 1) {
      out[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
    }
  }
  return out;
};
const rotX = (t) => [1, 0, 0, 0, Math.cos(t), -Math.sin(t), 0, Math.sin(t), Math.cos(t)];
const rotY = (t) => [Math.cos(t), 0, Math.sin(t), 0, 1, 0, -Math.sin(t), 0, Math.cos(t)];
const apply = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];

/** Quaternion [x, y, z, w] of a rotation matrix (the numerically stable branch). */
export function quaternionOf(m) {
  const trace = m[0] + m[4] + m[8];
  let q;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    q = [(m[7] - m[5]) / s, (m[2] - m[6]) / s, (m[3] - m[1]) / s, s / 4];
  } else if (m[0] > m[4] && m[0] > m[8]) {
    const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2;
    q = [s / 4, (m[1] + m[3]) / s, (m[2] + m[6]) / s, (m[7] - m[5]) / s];
  } else if (m[4] > m[8]) {
    const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2;
    q = [(m[1] + m[3]) / s, s / 4, (m[5] + m[7]) / s, (m[2] - m[6]) / s];
  } else {
    const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2;
    q = [(m[2] + m[6]) / s, (m[5] + m[7]) / s, s / 4, (m[3] - m[1]) / s];
  }
  return q;
}

/** Hand-local contact point of a (possibly blended) pose, in the right-hand convention; z is mirrored for a left rig. */
export function contactPoint(blend, side = 'right') {
  const total = blend.reduce((sum, [, weight]) => sum + weight, 0) || 1;
  poseLandmarks(blend, scratch);
  const out = [0, 0, 0];
  blend.forEach(([name, weight]) => {
    const [a, b] = CONTACT[name];
    for (let k = 0; k < 3; k += 1) {
      out[k] += ((scratch[a * 3 + k] + scratch[b * 3 + k]) / 2) * (weight / total);
    }
  });
  if (side === 'left') {
    out[2] *= -1;
  }
  return out;
}

/**
 * Orientation seen from the learner's own viewpoint: fingers forward (into the scene), palm down.
 * The right rig's local axes map to world (-x, -z, -y); the mirrored left rig maps to (+x, -z, +y).
 * Returns { matrix, quaternion }.
 */
export function handOrientation(side, { pitch = -0.45, roll = 0, yaw = 0 } = {}) {
  const rolled = mul(basisOf(side), rotY(side === 'left' ? -roll : roll));
  const pitched = mul(rotX(pitch), rolled);
  const turned = yaw ? mul(rotY(yaw), pitched) : pitched;
  return { matrix: turned, quaternion: quaternionOf(turned) };
}

/** The basis matrix whose columns are the world images of the hand's local x, y and z axes. */
function basisOf(side) {
  const x = side === 'left' ? [1, 0, 0] : [-1, 0, 0];
  const y = [0, 0, -1];
  const z = side === 'left' ? [0, 1, 0] : [0, -1, 0];
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}

/** The way a hand is held for a pose blend (see HOLD), turned a little outward so the arms stay at the edges of the frame. */
export function orientationForBlend(side, blend) {
  const total = blend.reduce((sum, [, weight]) => sum + weight, 0) || 1;
  let pitch = 0;
  let roll = 0;
  blend.forEach(([name, weight]) => {
    pitch += (HOLD[name].pitch * weight) / total;
    roll += (HOLD[name].roll * weight) / total;
  });
  return handOrientation(side, { pitch, roll, yaw: side === 'right' ? 0.5 : -0.5 });
}

/**
 * Pose a rig and place it so its contact point is at `target` (world). Returns the rig and the transform it was given.
 * blend: [[pose, weight], ...]; orientation: { matrix, quaternion } (default: orientationForBlend).
 */
export function placeAtContact(rig, { blend, target, orientation = orientationForBlend(rig.chirality, blend), scale = 1 }) {
  poseLandmarks(blend, scratch);
  rig.pose(scratch);
  const contact = contactPoint(blend, rig.chirality);
  const offset = apply(orientation.matrix, contact.map((v) => v * scale));
  const position = [target[0] - offset[0], target[1] - offset[1], target[2] - offset[2]];
  rig.place(position, orientation.quaternion, scale);
  return { position, quaternion: orientation.quaternion, scale };
}
