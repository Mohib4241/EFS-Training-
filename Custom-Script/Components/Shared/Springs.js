/**
 * Motion and quality policy shared by every 3D scene. Pure maths, so the feel of the machines is testable without a GPU.
 * Springs ease in, overshoot a little and settle; heavier layers move later and slower, so a teardown reads as weight.
 */
const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const finite = Number.isFinite;

/** A damped spring with a little weight. step() returns true while it is still moving. */
export function createSpring({ stiffness = 90, damping = 0.7, value = 0 } = {}) {
  if (!finite(stiffness) || stiffness <= 0 || !finite(damping) || damping <= 0 || !finite(value)) {
    throw new TypeError('createSpring needs positive stiffness and damping and a finite start value');
  }
  let position = value;
  let velocity = 0;
  const drag = 2 * damping * Math.sqrt(stiffness);
  const moving = (target) => Math.abs(position - target) >= 5e-4 || Math.abs(velocity) >= 5e-3;
  return {
    get value() {
      return position;
    },
    get velocity() {
      return velocity;
    },
    step(dt, target, snap = false) {
      if (!finite(target)) {
        return false;
      }
      if (snap) {
        position = target;
        velocity = 0;
        return false;
      }
      if (!finite(dt) || dt <= 0) {
        return moving(target);
      }
      for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 120) {
        const h = Math.min(left, 1 / 120);
        velocity += (stiffness * (target - position) - drag * velocity) * h;
        position += velocity * h;
      }
      if (!moving(target)) {
        position = target;
        velocity = 0;
        return false;
      }
      return true;
    },
    reset(next = 0) {
      position = finite(next) ? next : 0;
      velocity = 0;
    },
  };
}

/** The step response of a damped spring as an easing curve for camera moves: 0..1 in, 0..1 out, with a slight overshoot. */
const EASE = { zeta: 0.72, omega: 11, span: 0.9 };
export function springEase(progress) {
  if (!finite(progress) || progress <= 0) {
    return 0;
  }
  if (progress >= 1) {
    return 1;
  }
  const { zeta, omega, span } = EASE;
  const t = progress * span;
  const damped = omega * Math.sqrt(1 - zeta * zeta);
  return 1 - Math.exp(-zeta * omega * t) * (Math.cos(damped * t) + (zeta * omega / damped) * Math.sin(damped * t));
}

// ---- staged teardown ---------------------------------------------------------------------------------------------
// Every part has a layer 0-3 and each layer separates in its own window of the slider (0..1).
// 0 shell and covers, 1 tanks, filters and sensors, 2 deep internals, 3 base-level and innermost parts.
export const LAYER_STIFFNESS = [120, 92, 70, 54];
export const LAYER_WINDOWS = [[0, 0.35], [0.18, 0.7], [0.4, 1], [0.55, 1]];
export const STOPS = [
  { label: 'Assembled', value: 0 },
  { label: 'Head open', value: 35 },
  { label: 'Inside', value: 70 },
  { label: 'Exploded', value: 100 },
];

export const createLayerSprings = () => LAYER_STIFFNESS.map((stiffness) => createSpring({ stiffness, damping: 0.72 }));

/** How far a layer has separated (0..1, smooth) when the slider is at `progress` (0..1). */
export function waveFactor(layer, progress) {
  const [from, to] = LAYER_WINDOWS[clamp(Math.round(finite(layer) ? layer : 0), 0, 3)];
  const t = clamp(((finite(progress) ? progress : 0) - from) / (to - from));
  return t * t * (3 - 2 * t);
}

/** Move every layer spring toward its own wave. Returns true while any layer is still moving. */
export function stepLayerSprings(springs, progress, dt, snap = false) {
  let moving = false;
  springs.forEach((spring, layer) => {
    if (spring.step(dt, waveFactor(layer, progress), snap)) {
      moving = true;
    }
  });
  return moving;
}

/** Name of the teardown stage for a slider value of 0..100. */
export const stageName = (open) => {
  if (!finite(open) || open <= 0) {
    return 'Assembled';
  }
  if (open < 40) {
    return 'Head open';
  }
  return open < 85 ? 'Inside' : 'Exploded';
};

/** Where the slider (0..100) must be for a part of this layer to be clear of the shell. */
export const revealOpening = (layer) => {
  if (!finite(layer) || layer <= 0) {
    return 0;
  }
  return layer === 1 ? 35 : 70;
};

// ---- paths -------------------------------------------------------------------------------------------------------
/** A floor-pass zigzag. u in 0..1 goes along the path; returns where the machine is and how far it turns (radians, small). */
export const ZIGZAG = [[-1, -1.3], [1, -0.45], [-1, 0.4], [1, 1.25]];
export function zigzagPose(u) {
  const t = clamp(finite(u) ? u : 0) * (ZIGZAG.length - 1);
  const i = Math.min(ZIGZAG.length - 2, Math.floor(t));
  const f = t - i;
  const [a, b] = [ZIGZAG[i], ZIGZAG[i + 1]];
  return { x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f, yaw: Math.atan2(b[0] - a[0], b[1] - a[1]) * 0.35 };
}

/** Turn a steadily rising phase into a value that goes 0 to 1 and back again. */
export const pingPong = (phase) => {
  if (!finite(phase)) {
    return 0;
  }
  const p = ((phase % 2) + 2) % 2;
  return p < 1 ? p : 2 - p;
};

/**
 * Smooths small steps that arrive unevenly (keys, a hand) into movement at the display's rate: each frame hands out a share
 * of what is still owed, and the last crumbs all at once, so nothing is lost.
 */
export function createGlide(tau = 0.06) {
  let x = 0;
  let y = 0;
  return {
    push(dx, dy) {
      if (finite(dx) && finite(dy)) {
        x += dx;
        y += dy;
      }
    },
    step(dt) {
      if (x === 0 && y === 0) {
        return null;
      }
      const f = 1 - Math.exp(-Math.max(0, finite(dt) ? dt : 0) / tau);
      let dx = x * f;
      let dy = y * f;
      if (Math.abs(x - dx) < 1e-5 && Math.abs(y - dy) < 1e-5) {
        dx = x;
        dy = y;
      }
      x -= dx;
      y -= dy;
      return [dx, dy];
    },
    get pending() {
      return x !== 0 || y !== 0;
    },
    reset() {
      x = 0;
      y = 0;
    },
  };
}

// ---- quality ladder ----------------------------------------------------------------------------------------------
/** When frames run long, drop the costliest effect first and never bring it back during the visit. */
export const QUALITY_ORDER = ['shadows', 'pixels'];
export function createQuality({ slowMs = 28, window = 60 } = {}) {
  const times = [];
  let step = 0;
  let cooldown = 0;
  return {
    get dropped() {
      return QUALITY_ORDER.slice(0, step);
    },
    /** Feed one frame time in ms. Returns the name of the effect to drop now, or null. */
    sample(ms) {
      if (!finite(ms) || ms <= 0 || ms > 250) {
        return null;
      }
      times.push(ms);
      if (times.length > window) {
        times.shift();
      }
      if (cooldown > 0) {
        cooldown -= 1;
        return null;
      }
      if (times.length < window / 2 || step >= QUALITY_ORDER.length) {
        return null;
      }
      const mean = times.reduce((sum, value) => sum + value, 0) / times.length;
      if (mean > slowMs) {
        const dropped = QUALITY_ORDER[step];
        step += 1;
        times.length = 0;
        cooldown = window;
        return dropped;
      }
      return null;
    },
  };
}
