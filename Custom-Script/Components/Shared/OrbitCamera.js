import { springEase } from './Springs.js';
import { clamp } from '../../Utils/Validation.js';

/**
 * Orbit camera for a machine scene. One finger or the mouse orbits, the wheel or a two-finger pinch zooms, arrow keys
 * rotate, + and - zoom, 0 resets. Distance and elevation are clamped and non-finite input is ignored, so the camera
 * can never be sent somewhere unusable. Auto-orbit never runs under reduced motion and only while the rig renders.
 *
 * createOrbitCamera(THREE, { rig?, camera?, element, lifecycle, invalidate?, onFrame?, reducedMotion?, pose?, autoOrbit?, ...limits })
 */
export const ORBIT_DEFAULTS = {
  minDistance: 3.3,
  maxDistance: 13,
  minElevation: 0.03,
  maxElevation: 1.45,
  rotateSpeed: 0.008,
  zoomSpeed: 0.0015,
  keyStep: 0.12,
  keyZoom: 1.15,
  autoSpeed: 0.09,
  pose: { azimuth: 0.6, elevation: 0.35, distance: 7.5, target: [0, 1.2, 0] },
};
const finite = Number.isFinite;
const wrapAngle = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

function toPoint(point) {
  const list = Array.isArray(point) ? point : [point?.x, point?.y, point?.z];
  return list.length === 3 && list.every(finite) ? list : null;
}

export function createOrbitCamera(THREE, options = {}) {
  const { rig = null, element, lifecycle } = options;
  const camera = options.camera ?? rig?.camera;
  const invalidate = options.invalidate ?? rig?.invalidate ?? (() => {});
  const registerFrame = options.onFrame ?? rig?.onFrame ?? null;
  const isReduced = () => (typeof options.reducedMotion === 'function' ? Boolean(options.reducedMotion()) : Boolean(rig?.reducedMotion));
  if (!camera || !element || !lifecycle) {
    throw new TypeError('createOrbitCamera needs a camera (or rig), an element and a lifecycle');
  }
  const limits = { ...ORBIT_DEFAULTS, ...options };
  if (!(limits.minDistance > 0) || limits.minDistance > limits.maxDistance || limits.minElevation > limits.maxElevation) {
    throw new RangeError('Orbit limits are not valid');
  }
  const clampDistance = (value) => clamp(value, limits.minDistance, limits.maxDistance);
  const clampElevation = (value) => clamp(value, limits.minElevation, limits.maxElevation);

  const target = new THREE.Vector3();
  let azimuth = 0;
  let elevation = 0;
  let distance = 1;
  const cleanups = [];
  const listeners = new Set();
  const pointers = new Map();
  let animation = null;
  let auto = Boolean(options.autoOrbit);
  let inside = false;
  let focused = false;
  let lastSpan = 0;
  let disposed = false;

  const readPose = () => ({ azimuth, elevation, distance, target: target.toArray() });
  function apply() {
    const flat = Math.cos(elevation) * distance;
    camera.position.set(target.x + flat * Math.sin(azimuth), target.y + Math.sin(elevation) * distance, target.z + flat * Math.cos(azimuth));
    camera.lookAt(target);
    camera.updateMatrixWorld();
    listeners.forEach((listener) => listener(readPose()));
    invalidate();
  }
  function assign(pose) {
    if (finite(pose.azimuth)) {
      azimuth = pose.azimuth;
    }
    if (finite(pose.elevation)) {
      elevation = clampElevation(pose.elevation);
    }
    if (finite(pose.distance)) {
      distance = clampDistance(pose.distance);
    }
    const point = pose.target === undefined ? null : toPoint(pose.target);
    if (point) {
      target.set(...point);
    }
  }
  assign({ ...ORBIT_DEFAULTS.pose, ...(options.pose ?? {}) });
  const home = readPose();
  apply();

  // ---- public moves ----
  const stopAnimation = () => {
    animation = null;
  };
  function setPose(pose) {
    stopAnimation();
    assign(pose ?? {});
    apply();
  }
  function rotateBy(deltaAzimuth, deltaElevation) {
    if (!finite(deltaAzimuth) || !finite(deltaElevation)) {
      return;
    }
    stopAnimation();
    azimuth += deltaAzimuth;
    elevation = clampElevation(elevation + deltaElevation);
    apply();
  }
  function zoomBy(factor) {
    if (!finite(factor) || factor <= 0) {
      return;
    }
    stopAnimation();
    distance = clampDistance(distance * factor);
    apply();
  }
  function animateTo(pose, duration = 0.6) {
    const goal = { azimuth, elevation, distance, target: target.toArray(), ...pose };
    if (isReduced() || !(duration > 0)) {
      setPose(goal);
      return;
    }
    stopAnimation();
    animation = {
      from: readPose(),
      to: { ...goal, azimuth: azimuth + wrapAngle(goal.azimuth - azimuth) },
      elapsed: 0,
      duration,
    };
    invalidate();
  }
  /** Glide to look at `point` ({x,y,z} or [x,y,z]) from `distanceTo`. Snaps under reduced motion. Bad input is ignored. */
  function flyTo(point, distanceTo, { duration = 0.6 } = {}) {
    const next = toPoint(point);
    if (!next) {
      return;
    }
    animateTo({ target: next, ...(finite(distanceTo) ? { distance: clampDistance(distanceTo) } : {}) }, duration);
  }
  const reset = () => animateTo(home, 0.5);

  // ---- frame: glides and auto orbit ----
  function frame(dt) {
    if (animation) {
      animation.elapsed += dt;
      const progress = clamp(animation.elapsed / animation.duration, 0, 1);
      const eased = springEase(progress);
      const { from, to } = animation;
      if (progress >= 1) {
        stopAnimation();
        assign(to);
      } else {
        assign({
          azimuth: from.azimuth + (to.azimuth - from.azimuth) * eased,
          elevation: from.elevation + (to.elevation - from.elevation) * eased,
          distance: from.distance + (to.distance - from.distance) * eased,
          target: from.target.map((value, i) => value + (to.target[i] - value) * eased),
        });
      }
      apply();
      return animation !== null;
    }
    if (auto && !isReduced() && pointers.size === 0 && !inside && !focused) {
      azimuth += dt * limits.autoSpeed;
      apply();
      return true;
    }
    return false;
  }
  if (registerFrame) {
    cleanups.push(registerFrame(frame));
  }

  // ---- pointer: one finger orbits, two fingers pinch and orbit ----
  const spanOf = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const middleOf = () => {
    const [a, b] = [...pointers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  const previousCursor = element.style.cursor;
  function release(event) {
    if (!pointers.delete(event.pointerId)) {
      return;
    }
    if (pointers.size === 2) {
      lastSpan = spanOf();
    }
    if (pointers.size === 0) {
      element.style.cursor = previousCursor;
      invalidate();
    }
  }
  const on = (target$, name, handler, flags) => cleanups.push(lifecycle.listen(target$, name, handler, flags));
  on(element, 'pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }
    if (!finite(event.clientX) || !finite(event.clientY)) {
      return;
    }
    stopAnimation();
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try {
      element.setPointerCapture?.(event.pointerId);
    } catch {
      // Capture is a nicety; orbit still works without it.
    }
    if (pointers.size === 2) {
      lastSpan = spanOf();
    }
    element.style.cursor = 'grabbing';
  });
  on(element, 'pointermove', (event) => {
    const previous = pointers.get(event.pointerId);
    if (!previous || !finite(event.clientX) || !finite(event.clientY) || pointers.size > 2) {
      return;
    }
    if (pointers.size === 1) {
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      rotateBy(-(event.clientX - previous.x) * limits.rotateSpeed, (event.clientY - previous.y) * limits.rotateSpeed);
      return;
    }
    const before = middleOf();
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const after = middleOf();
    const span = spanOf();
    if (span > 0 && lastSpan > 0) {
      zoomBy(lastSpan / span);
    }
    lastSpan = span;
    rotateBy(-(after.x - before.x) * limits.rotateSpeed, (after.y - before.y) * limits.rotateSpeed);
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((name) => on(element, name, release));
  on(element, 'pointerenter', () => {
    inside = true;
  });
  on(element, 'pointerleave', () => {
    inside = false;
    invalidate();
  });
  on(element, 'focus', () => {
    focused = true;
  });
  on(element, 'blur', () => {
    focused = false;
    invalidate();
  });
  on(element, 'wheel', (event) => {
    // Plain scrolling over the canvas scrolls the page; Ctrl + wheel (or a focused canvas) zooms.
    if (!event.ctrlKey && !focused) {
      return;
    }
    event.preventDefault();
    const unit = { 1: 16, 2: 100 }[event.deltaMode] ?? 1;
    zoomBy(Math.exp(event.deltaY * unit * limits.zoomSpeed));
  }, { passive: false });

  // ---- keyboard ----
  const hadTabindex = element.hasAttribute('tabindex');
  if (!hadTabindex) {
    element.setAttribute('tabindex', '0');
  }
  const previousTouchAction = element.style.touchAction;
  element.style.touchAction = 'none';
  const KEYS = {
    ArrowLeft: () => rotateBy(limits.keyStep, 0),
    ArrowRight: () => rotateBy(-limits.keyStep, 0),
    ArrowUp: () => rotateBy(0, limits.keyStep),
    ArrowDown: () => rotateBy(0, -limits.keyStep),
    '+': () => zoomBy(1 / limits.keyZoom),
    '=': () => zoomBy(1 / limits.keyZoom),
    '-': () => zoomBy(limits.keyZoom),
    _: () => zoomBy(limits.keyZoom),
    0: reset,
  };
  on(element, 'keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || !Object.hasOwn(KEYS, event.key)) {
      return;
    }
    event.preventDefault();
    KEYS[event.key]();
  });

  function dispose() {
    if (disposed) {
      return;
    }
    disposed = true;
    cleanups.forEach((cleanup) => cleanup());
    pointers.clear();
    listeners.clear();
    stopAnimation();
    element.style.touchAction = previousTouchAction;
    element.style.cursor = previousCursor;
    if (!hadTabindex) {
      element.removeAttribute('tabindex');
    }
  }
  lifecycle.add(dispose);

  return {
    camera,
    target,
    getPose: readPose,
    setPose,
    rotateBy,
    zoomBy,
    zoomIn: () => zoomBy(1 / limits.keyZoom),
    zoomOut: () => zoomBy(limits.keyZoom),
    reset,
    flyTo,
    /** Turn the slow turntable on or off. It never moves under reduced motion. */
    setAutoOrbit(on$) {
      auto = Boolean(on$);
      invalidate();
    },
    get autoOrbit() {
      return auto;
    },
    get pointerCount() {
      return pointers.size;
    },
    get animating() {
      return animation !== null;
    },
    /** cb(pose) after every camera change, for example to move callouts. Returns an unsubscribe function. */
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose,
  };
}
