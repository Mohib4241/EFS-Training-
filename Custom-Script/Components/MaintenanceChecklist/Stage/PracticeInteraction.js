/** A press or a tap that moves more than this many pixels is not a press. */
export const TAP_PIXELS = 8;
const pixels = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const metres = (a, b) => (a && b ? Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) : 0);

/**
 * The pointer and keyboard model of practice mode, with no DOM and no WebGL, so it is tested directly.
 * A pointer picks a part, a carried part is held and follows the pointer, and letting go asks the scene what that means. Every action
 * goes through validate() (the practice reducers) before emit(); a refused action changes nothing and gives a hint with the reason.
 *
 *   createPracticeInteraction({ scene, world, getState, getActions, validate, emit, hint })
 *     world.pickPart({ x, y })            -> partId | null     (pixels relative to the canvas)
 *     world.pointAt({ x, y }, depth)      -> [x, y, z] | null  (where the pointer ray meets the plane at that depth)
 *     getState() -> practice state; getActions() -> the keyboard actions [{ action, label, done? }]
 *     validate(action) -> { ok, reason? }; emit(action); hint(text)
 *   -> { pointerDown(id, pt), pointerMove(id, pt), pointerUp(id, pt), pointerCancel(id), keyboard(key), act(action), cancel(), holding }
 *   pointerUp and keyboard and act return { ok, kind: 'press'|'drop'|'key'|'action'|'none', action?, reason? }.
 * Only one pointer works at a time: a second finger never starts or ends an action.
 */
export function createPracticeInteraction({ scene, world, getState, getActions = () => [], validate, emit, hint = () => {} }) {
  let drag = null;
  let tap = null;

  const act = (action, kind = 'action') => {
    const verdict = validate(action);
    if (!verdict.ok) {
      hint(verdict.reason);
      return { ok: false, kind, action, reason: verdict.reason };
    }
    emit(action);
    return { ok: true, kind, action };
  };

  const zoneContext = (start, last) => {
    const depth = drag?.depth ?? 0;
    return {
      inZone: (zone) => scene.pointInZone(zone, world.pointAt(last, scene.zoneDepth(zone))),
      pulled: metres(world.pointAt(start, depth), world.pointAt(last, depth)),
    };
  };

  function pointerDown(id, pt) {
    if (drag || tap) {
      return false;
    }
    const part = world.pickPart(pt);
    if (!part) {
      return false;
    }
    const state = getState();
    const used = scene.carry.includes(part) || scene.press.includes(part);
    if (!used) {
      return false;
    }
    if (!scene.canGrab(state, part)) {
      hint(scene.blockedHint(state, part));
      return false;
    }
    if (scene.press.includes(part)) {
      tap = { id, part, start: pt };
      return true;
    }
    drag = { id, part, start: pt, last: pt, depth: scene.carryDepth(part) };
    scene.onDrag({ phase: 'start', part, point: null, overZone: false });
    pointerMove(id, pt);
    return true;
  }

  function pointerMove(id, pt) {
    if (tap?.id === id && pixels(tap.start, pt) > TAP_PIXELS) {
      tap = null;
    }
    if (!drag || drag.id !== id) {
      return false;
    }
    drag.last = pt;
    const point = world.pointAt(pt, drag.depth);
    if (point) {
      scene.hold(drag.part, point);
    }
    const zone = scene.targetZone(getState());
    const over = Boolean(zone) && scene.pointInZone(zone, world.pointAt(pt, scene.zoneDepth(zone)));
    scene.onDrag({ phase: 'move', part: drag.part, point, overZone: over });
    return true;
  }

  function pointerUp(id, pt) {
    if (tap?.id === id) {
      const done = tap;
      tap = null;
      if (pixels(done.start, pt) > TAP_PIXELS) {
        return { ok: false, kind: 'none' };
      }
      const action = scene.pressAction(getState(), done.part);
      if (!action) {
        hint('Nothing to press there now.');
        return { ok: false, kind: 'press', reason: 'Nothing to press there now.' };
      }
      return act(action, 'press');
    }
    if (!drag || drag.id !== id) {
      return { ok: false, kind: 'none' };
    }
    const done = drag;
    done.last = pt;
    const state = getState();
    const ctx = zoneContext(done.start, pt);
    const action = scene.release(state, done.part, ctx);
    scene.hold(done.part, null);
    scene.onDrag({ phase: 'end', part: done.part, point: null, overZone: false });
    drag = null;
    if (!action) {
      const reason = scene.missHint(state, done.part, ctx);
      hint(reason);
      return { ok: false, kind: 'drop', reason };
    }
    return act(action, 'drop');
  }

  function cancel() {
    if (drag) {
      scene.hold(drag.part, null);
      scene.onDrag({ phase: 'cancel', part: drag.part, point: null, overZone: false });
    }
    drag = null;
    tap = null;
  }

  return {
    pointerDown,
    pointerMove,
    pointerUp,
    pointerCancel(id) {
      if (drag?.id === id || tap?.id === id) {
        cancel();
      }
    },
    keyboard(key) {
      const action = scene.onKey(key, getActions(), getState());
      return action ? act(action, 'key') : { ok: false, kind: 'none' };
    },
    act,
    cancel,
    get holding() {
      return drag?.part ?? null;
    },
  };
}
