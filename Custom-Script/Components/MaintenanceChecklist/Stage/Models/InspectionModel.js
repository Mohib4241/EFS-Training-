/**
 * A model adapter: the one small place that knows how a machine's own 3D scene wants to be told "look at this part". The seven
 * scenes (motors, alternator, megger, multimeter, cascade, scrubber) were built for their own pages and differ in what they offer:
 * some have a "next part" glow and an amber marker, some only an amber pulse; the cutaway is called xray, cutaway or seeInside;
 * the part centre is focusOf, centerOf or centreOf. The stage talks to the adapter only, and each adapter is a handful of lines.
 *
 *   defineModel({ id, camera, bounds?, inside?, build, initialState, state, paint, focus, update }) -> definition
 *     camera        the machine's own CAMERA numbers (pose, minDistance, maxDistance ...)
 *     inside        part ids that sit behind the shell: the shell is made see-through while one is the target or the concern
 *     build(THREE, { machine, createCanvas? })   the machine's own buildScene
 *     initialState(machine)                      the machine's own starting state (assembled, switched off, closed)
 *     state(base, { target, concern, seeThrough }) -> the state to draw for this look
 *     paint(scene, { target, concern })          light the target, mark the concern
 *     focus(scene, partId) -> {x, y, z} | null   where the part is
 *     update(scene, state, dt, { reduced, time }) -> boolean   (true while the scene still moves)
 *   definition.create(THREE, { machine, createCanvas? }) -> model
 *   model: { scene, look, state, show({ target, concern }), update(dt, options), focusOf(part) -> { point, radius } | null, dispose() }
 * The machine's scene is never changed and nothing from the machine's page is used, only its scene, config and starting state.
 */
const REQUIRED = ['build', 'initialState', 'state', 'paint', 'focus', 'update'];

export function defineModel(spec) {
  const missing = REQUIRED.filter((name) => typeof spec?.[name] !== 'function');
  if (!spec?.id || !spec.camera || missing.length > 0) {
    throw new TypeError(`A model adapter needs an id, the camera numbers and ${REQUIRED.join(', ')} (missing: ${missing.join(', ') || 'none'})`);
  }
  const inside = new Set(spec.inside ?? []);

  return Object.freeze({
    id: spec.id,
    camera: spec.camera,
    bounds: spec.bounds ?? null,
    isInside: (part) => inside.has(part),
    create(THREE, { machine, createCanvas = null } = {}) {
      const scene = spec.build(THREE, { machine, ...(createCanvas ? { createCanvas } : {}) });
      const base = spec.initialState(machine);
      const box = new THREE.Box3();
      const size = new THREE.Vector3();
      let state = base;
      let look = { target: null, concern: null, seeThrough: false };
      let disposed = false;
      return {
        scene,
        get look() {
          return look;
        },
        get state() {
          return state;
        },
        /** Light `target`, mark `concern`, and see through the shell when either sits behind it. */
        show({ target = null, concern = null } = {}) {
          look = { target, concern, seeThrough: [target, concern].some((part) => part !== null && inside.has(part)) };
          state = spec.state(base, look);
          spec.paint(scene, look);
        },
        update(dt, options = {}) {
          return !disposed && Boolean(spec.update(scene, state, dt, options));
        },
        focusOf(part) {
          const group = scene.parts.get(part);
          if (!group) {
            return null;
          }
          scene.root.updateMatrixWorld(true);
          const point = spec.focus(scene, part);
          if (!point || ![point.x, point.y, point.z].every(Number.isFinite)) {
            return null;
          }
          const radius = typeof scene.radiusOf === 'function' ? scene.radiusOf(part) : box.setFromObject(group).getSize(size).length() / 2;
          return { point: [point.x, point.y, point.z], radius };
        },
        dispose() {
          if (!disposed) {
            disposed = true;
            scene.dispose();
          }
        },
      };
    },
  });
}
