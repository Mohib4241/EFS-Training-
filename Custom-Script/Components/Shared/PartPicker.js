/**
 * Picks parts of a machine with the pointer. Hover and selection are separate: moving the mouse over a part only
 * highlights it (onHover); a clean click or tap selects it (onSelect). A drag, a pinch or any multi-touch gesture never
 * selects, and touch never hovers. Hover is cleared on leave, press, drag, Escape, blur and when the view is hidden.
 *
 * createPartPicker(THREE, { rig?, camera?, element, lifecycle, pickables, root?, invalidate?, onFrame?,
 *   getId?, isPickable?, onHover?, onSelect?, dragThreshold?, deselectOnEmpty? })
 */
const defaultGetId = (object) => {
  for (let node = object; node; node = node.parent) {
    if (node.userData?.part !== undefined) {
      return node.userData.part;
    }
  }
  return null;
};

/** A hit counts only if it and all its parents are visible and its material is not nearly transparent. */
function defaultIsPickable(object) {
  for (let node = object; node; node = node.parent) {
    if (!node.visible) {
      return false;
    }
  }
  const materials = [object.material].flat().filter(Boolean);
  return materials.length === 0 || materials.some((material) => !(material.opacity <= 0.3));
}

export function createPartPicker(THREE, options = {}) {
  const { rig = null, element, lifecycle } = options;
  const camera = options.camera ?? rig?.camera;
  const invalidate = options.invalidate ?? rig?.invalidate ?? (() => {});
  const registerFrame = options.onFrame ?? rig?.onFrame ?? null;
  if (!camera || !element || !lifecycle || options.pickables === undefined) {
    throw new TypeError('createPartPicker needs a camera (or rig), an element, a lifecycle and pickables');
  }
  const {
    root = null, getId = defaultGetId, isPickable = defaultIsPickable, dragThreshold = 6, deselectOnEmpty = false,
    onHover = () => {}, onSelect = () => {},
  } = options;
  let pickables = options.pickables;
  const raycaster = new THREE.Raycaster(); // one raycaster and one vector, reused for every pick
  const ndc = new THREE.Vector2();
  const cleanups = [];
  const pointers = new Map();
  let press = null;
  let multi = false;
  let hoverPoint = null;
  let hovered = null;
  let pending = false;
  let disposed = false;

  const local = (event) => {
    const rect = element.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const distanceFrom = (event) => Math.hypot(event.clientX - press.x, event.clientY - press.y);

  /** Ray from the camera through a point (pixels inside the element). Returns { id, point, object } or null. */
  function hitAt(point) {
    const rect = element.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) {
      return null;
    }
    const x = (point.x / rect.width) * 2 - 1;
    const y = -(point.y / rect.height) * 2 + 1;
    if (!(Math.abs(x) <= 1 && Math.abs(y) <= 1)) {
      return null;
    }
    root?.updateMatrixWorld(true);
    camera.updateMatrixWorld();
    ndc.set(x, y);
    raycaster.setFromCamera(ndc, camera);
    const list = typeof pickables === 'function' ? pickables() : pickables;
    const first = raycaster.intersectObjects(list, true).find((hit) => isPickable(hit.object));
    const id = first ? getId(first.object) : null;
    return first && id !== null && id !== undefined ? { id, point: first.point, object: first.object } : null;
  }

  function setHover(next, info) {
    if (next === hovered) {
      return;
    }
    hovered = next;
    element.style.cursor = next === null ? '' : 'pointer';
    onHover(next, info);
    invalidate();
  }
  function clearHover() {
    hoverPoint = null;
    pending = false;
    setHover(null, null);
  }
  /** Do the one pending hover ray now. Runs inside the rig's frame, so many moves cost one ray and one render. */
  function resolve() {
    if (!pending) {
      return false;
    }
    pending = false;
    if (!hoverPoint) {
      return false;
    }
    const hit = hitAt(hoverPoint);
    setHover(hit ? hit.id : null, { point: { ...hoverPoint }, hit });
    return false;
  }
  function requestHover(point) {
    hoverPoint = point;
    if (!registerFrame) {
      pending = true;
      resolve();
    } else if (!pending) {
      pending = true;
      invalidate();
    }
  }
  if (registerFrame) {
    cleanups.push(registerFrame(resolve));
  }
  if (rig?.onPausedChange) {
    cleanups.push(rig.onPausedChange((paused) => {
      if (paused) {
        clearHover();
      }
    }));
  }

  function endAll() {
    pointers.clear();
    press = null;
    multi = false;
    clearHover();
  }
  const on = (target, name, handler) => cleanups.push(lifecycle.listen(target, name, handler));
  const doc = element.ownerDocument;
  const win = doc?.defaultView;

  on(element, 'pointerdown', (event) => {
    pointers.set(event.pointerId, true);
    if (pointers.size > 1) {
      multi = true;
      press = null;
    } else if (!multi) {
      press = { id: event.pointerId, x: event.clientX, y: event.clientY, dragged: false };
    }
    clearHover();
  });
  on(element, 'pointermove', (event) => {
    if (press && press.id === event.pointerId && distanceFrom(event) > dragThreshold) {
      press.dragged = true;
    }
    if (pointers.size === 0 && event.pointerType !== 'touch' && event.buttons === 0) {
      requestHover(local(event));
    } else if (hoverPoint || hovered !== null) {
      clearHover();
    }
  });
  on(element, 'pointerup', (event) => {
    const clean = !multi && press?.id === event.pointerId && !press.dragged && event.button === 0 && distanceFrom(event) <= dragThreshold;
    pointers.delete(event.pointerId);
    if (pointers.size === 0) {
      multi = false;
      press = null;
    }
    if (clean) {
      const hit = hitAt(local(event));
      if (hit) {
        onSelect(hit.id, { point: local(event), hit });
      } else if (deselectOnEmpty) {
        onSelect(null, { point: local(event), hit: null });
      }
    }
    if (event.pointerType !== 'touch') {
      requestHover(local(event));
    }
  });
  on(element, 'pointercancel', endAll);
  on(element, 'pointerleave', clearHover);
  on(element, 'keydown', (event) => {
    if (event.key === 'Escape') {
      clearHover();
    }
  });
  if (win) {
    on(win, 'blur', endAll);
  }
  if (doc) {
    on(doc, 'visibilitychange', () => {
      if (doc.hidden) {
        clearHover();
      }
    });
  }

  function dispose() {
    if (disposed) {
      return;
    }
    disposed = true;
    cleanups.forEach((cleanup) => cleanup());
    pointers.clear();
    hoverPoint = null;
    hovered = null;
    element.style.cursor = '';
  }
  lifecycle.add(dispose);

  return {
    /** Replace the list (or function returning the list) of objects that can be picked. */
    setPickables(next) {
      pickables = next;
      clearHover();
    },
    /** Find the part under a point in pixels inside the element, without changing hover or selection. */
    pick: hitAt,
    clearHover,
    /** Run the pending hover ray now instead of waiting for the next frame. */
    flush: resolve,
    get hovered() {
      return hovered;
    },
    get pointerCount() {
      return pointers.size;
    },
    dispose,
  };
}
