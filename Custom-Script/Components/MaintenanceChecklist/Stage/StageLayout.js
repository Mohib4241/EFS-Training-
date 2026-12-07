/**
 * Camera framing for the lesson stage. Metres; +x is screen-right, +y up and +z toward the viewer; the wall is at z = -0.75.
 * A focus names the area a step is about: its centre on the z = 0 plane and the half-width and half-height that must stay in view.
 * The camera keeps one gentle downward tilt and moves in and out, so the work always fills the stage. Pure maths, no Three.js.
 */
export const VIEW = Object.freeze({ fov: 42, tilt: 0.28 });
export const TAN_HALF_FOV = Math.tan((VIEW.fov * Math.PI) / 360);
export const WALL_Z = -0.75;
export const PHONE_MAX_WIDTH = 560; // a stage narrower than this (in pixels) uses the phone layout
export const WIDE = Object.freeze({ c: [0, 0.3], w: 1.0, h: 0.58 });
/** The part of the machine that must stay in view on a phone, whatever the step is about. */
export const MACHINE_BOX = Object.freeze({ x0: -0.22, x1: 0.22, y0: 0.0, y1: 0.62 });

/** Named framings. A task scene may also return its own { c, w, h } from focusFor(). */
export const FOCUS = Object.freeze({
  wide: WIDE,
  machine: { c: [0, 0.31], w: 0.42, h: 0.4 },
  plug: { c: [-0.5, 0.22], w: 0.42, h: 0.3 },
  clips: { c: [0, 0.36], w: 0.3, h: 0.19 },
  head: { c: [0.2, 0.5], w: 0.6, h: 0.42 },
  inside: { c: [0, 0.34], w: 0.3, h: 0.22 },
  rest: { c: [0.35, 0.4], w: 0.46, h: 0.36 },
  tray: { c: [0.5, 0.25], w: 0.42, h: 0.3 },
  sink: { c: [-0.45, 0.35], w: 0.5, h: 0.36 },
  connector: { c: [-0.38, 0.2], w: 0.24, h: 0.17 },
});

const isFocus = (f) => Boolean(f) && Array.isArray(f.c) && f.c.length === 2 && f.c.every(Number.isFinite) && f.w > 0 && f.h > 0 && Number.isFinite(f.w) && Number.isFinite(f.h);

/** A copy of a focus, from a name or a { c, w, h } object. An unknown name gives the wide view. */
export function resolveFocus(focus) {
  const found = typeof focus === 'string' ? FOCUS[focus] : focus;
  const f = isFocus(found) ? found : WIDE;
  return { c: [f.c[0], f.c[1]], w: f.w, h: f.h };
}

/** True on a narrow stage. `width` is the stage width in pixels. */
export const isPhone = (width) => Number.isFinite(width) && width > 0 && width < PHONE_MAX_WIDTH;

/**
 * The focus the camera really uses. On a phone the machine always stays visible: the focus grows until the machine box is inside it
 * (never wider than the wide view). On a wide stage the focus is used as it is.
 */
export function fitFocus(focus, { phone = false } = {}) {
  const f = resolveFocus(focus);
  if (!phone) {
    return f;
  }
  const x0 = Math.min(f.c[0] - f.w, MACHINE_BOX.x0);
  const x1 = Math.max(f.c[0] + f.w, MACHINE_BOX.x1);
  const y0 = Math.min(f.c[1] - f.h, MACHINE_BOX.y0);
  const y1 = Math.max(f.c[1] + f.h, MACHINE_BOX.y1);
  const grown = { c: [(x0 + x1) / 2, (y0 + y1) / 2], w: (x1 - x0) / 2, h: (y1 - y0) / 2 };
  return grown.w > WIDE.w * 1.4 || grown.h > WIDE.h * 1.4 ? { c: [...WIDE.c], w: WIDE.w, h: WIDE.h } : grown;
}

/** Camera position and look-at for a focus at an aspect ratio (width / height). */
export function cameraPose(focus, aspect) {
  const ratio = Number.isFinite(aspect) && aspect > 0 ? aspect : 1.6;
  const f = resolveFocus(focus);
  const dist = Math.max(f.h, f.w / ratio) / TAN_HALF_FOV;
  return { eye: [f.c[0], f.c[1] + dist * VIEW.tilt, dist], look: [f.c[0], f.c[1], 0], dist };
}

/** Is the world point (x, y) on the z = 0 plane inside the view of this focus at this aspect? */
export function inView(focus, aspect, x, y) {
  const f = resolveFocus(focus);
  const dist = Math.max(f.h, f.w / aspect) / TAN_HALF_FOV;
  const halfH = dist * TAN_HALF_FOV;
  return Math.abs(x - f.c[0]) <= halfH * aspect + 1e-9 && Math.abs(y - f.c[1]) <= halfH + 1e-9;
}

export const mixFocus = (a, b, k) => ({ c: [a.c[0] + (b.c[0] - a.c[0]) * k, a.c[1] + (b.c[1] - a.c[1]) * k], w: a.w + (b.w - a.w) * k, h: a.h + (b.h - a.h) * k });

/** One easing step of the camera toward its goal. Returns { focus, moving }. `reduced` jumps straight there. */
export function glideFocus(now, goal, dt, reduced = false) {
  const gap = Math.abs(goal.c[0] - now.c[0]) + Math.abs(goal.c[1] - now.c[1]) + Math.abs(goal.w - now.w) + Math.abs(goal.h - now.h);
  if (reduced || gap < 2e-3 || !(dt >= 0)) {
    return { focus: resolveFocus(goal), moving: false };
  }
  return { focus: mixFocus(now, goal, 1 - Math.exp(-dt * 4.5)), moving: true };
}

/**
 * The numbered step tiles under the stage: one per step of the task, with the one the learner is on marked.
 * `current` is the step index (a finished task gives steps.length, so every tile is done). Phone layout shows the numbers only,
 * in one row; the wide layout also shows each step's label.
 * @returns {{ layout: 'phone'|'wide', tiles: [{ index, number, label, status: 'done'|'current'|'todo', showLabel }] }}
 */
export function tileModel(steps, current, { phone = false } = {}) {
  const at = Number.isFinite(current) ? current : 0;
  return {
    layout: phone ? 'phone' : 'wide',
    tiles: steps.map((step, index) => ({
      index, number: index + 1, label: step.label ?? step.id ?? '', status: index < at ? 'done' : index === at ? 'current' : 'todo', showLabel: !phone,
    })),
  };
}
