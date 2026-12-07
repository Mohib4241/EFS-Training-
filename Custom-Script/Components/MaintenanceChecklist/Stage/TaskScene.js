/**
 * THE TASK SCENE INTERFACE
 * ========================
 * A task scene is what a lesson task (filter wash, wet-filter wash, dust-bag change, connector check) adds to the shared stage:
 * its models, where each movable part rests for every practice state, how a hand shows each lesson frame, and what the learner may
 * drag, press or choose in practice. VacuumStage (the stage) owns the canvas, the camera, the clock, the hands and the pointer, and
 * drives the scene through the methods below. A scene extends TaskScene (or VacuumScene in StageScene.js, which already has the
 * machine, the head, the two clips, the plug and the common practice steps) and only fills in what is its own.
 *
 *   class FilterScene extends VacuumScene {
 *     build(THREE, scene, tracker) { super.build(THREE, scene, tracker); ...add the filter, tray, sink; this.addPart('filter', {...}); }
 *     placesFor(state) { return { ...super.placesFor(state), filter: state.filter }; }
 *     ...
 *   }
 *   registerTaskScene('filter', async () => ({ default: FilterScene }));      // in VacuumStage.js
 *
 * LIFE OF A SCENE
 *   new Scene({ task })                  task is the plan (id, steps, scenario, areas, choices ...)
 *   mount(THREE, scene, tracker)         called by the stage; stores them, then calls build(). Do not override.
 *   build(THREE, scene, tracker)         REQUIRED. Create geometry, add it to `scene`, call this.addPart(...) for every movable part.
 *                                        Everything created must be tracked: tracker.track(object | geometry | material | texture).
 *   dispose()                            the stage calls it once; the tracker frees the GPU resources. Override only to drop references.
 *
 * SHOWING A STATE (lesson and practice both call these; state is a practice state, see PracticeState.js)
 *   placesFor(state) -> { partId: placeName }      REQUIRED. Where each part rests in that state. Parts glide there.
 *   showState(state, { instant })                  optional. Other visuals of the state (water, a fill level, a mark). Idempotent.
 *   showEffect(effect | null)                      optional. { name, progress 0..1 } for hand-free lesson steps (air drying, tap running).
 *   focusFor(state) -> 'wide' | 'plug' | ... | { c: [x, y], w, h }   the framing of the camera (see StageLayout.js). Default 'wide'.
 *   applyStep(state, { instant })                  placesFor + showState. Provided. The stage calls it.
 *
 * THE LESSON (hands)
 *   script(frame, helpers) -> script | null        REQUIRED for the hands. helpers = { scripts, anchorAt(part, place), places(state) }.
 *                                                  Return scripts.carry / press / look / effect / pair (DemoSampler.js) or null for none.
 *                                                  The frame has action, from and to, so the script can be built from the data.
 *
 * PRACTICE (pointer, touch and keyboard)
 *   get carry() -> [partId]      parts that are dragged (hold, move, release)
 *   get press() -> [partId]      parts that are pressed (a click or a tap that does not move)
 *   zones = { name: { x0, x1, y0, y1, z, ring?: { x, y, z, rx, rz } } }   drop areas on screen: a rectangle on the plane at depth z
 *   canGrab(state, partId) -> bool            may this part be used now? (default: it is the targetPart)
 *   targetPart(state) -> partId | null        the part to use next (highlighted); targetZone(state) -> zoneName | null (ring)
 *   pressAction(state, partId) -> action | null
 *   release(state, partId, ctx) -> action | null     the meaning of letting go. ctx = { inZone(zoneName) -> bool, pulled: metres }
 *   label(partId), zoneLabel(zoneName)        words for hints ("the plug", "onto the stool")
 *   missHint(state, partId, ctx), blockedHint(state, partId)   optional wording for a wrong drop / a part that is not yet usable
 *   carryDepth(partId) -> metres              the depth a dragged part rides at (default 0.16, toward the viewer)
 *   onDrag({ phase: 'start'|'move'|'end'|'cancel', part, point, overZone })   optional: react to a drag (tint, sound-free feedback)
 *   onKey(key, actions, state) -> action | null    the keyboard: a digit 1-9 picks that action, Enter or Space the first. Override to change.
 *   actions are the buttons of the practice panel ([{ id, label, action, kind, done? }], from PracticeState.practiceActions).
 *   Every action goes through the practice reducers before it is sent on; a wrong one is refused with the reducer's reason.
 *
 * MOVABLE PARTS (provided; call from build)
 *   addPart(id, { group, materials, places, anchor, carry, initial, pickable })
 *       group      the Object3D that moves; places: { name: pose(position, rotation, scale) }; anchor: the grip point in the part's own frame;
 *       materials  materials to tint when the part is the target; carry: rotation while held; initial: first place name.
 *   setPlaces(map, { instant }), hold(partId, worldAnchor | null), anchorAt(partId, place), anchorNow(partId), partIds, parts.
 */
export const pose = (p, r = [0, 0, 0], s = 1) => ({ p, r, s });

const isVec3 = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);

/**
 * World position of a part's grip anchor when the part sits at a place { p, r: [pitch, yaw, roll], s }.
 * Same rotation order as the scene (X, then Y, then Z), so the renderer, the hands and the tests agree.
 */
export function anchorPoint(anchor, place, out = [0, 0, 0]) {
  const [ax, ay, az] = anchor;
  const [rx, ry, rz] = place.r;
  const s = place.s ?? 1;
  let x = ax;
  let y = ay;
  let z = az;
  let c = Math.cos(rx);
  let n = Math.sin(rx);
  [y, z] = [y * c - z * n, y * n + z * c];
  c = Math.cos(ry);
  n = Math.sin(ry);
  [x, z] = [x * c + z * n, -x * n + z * c];
  c = Math.cos(rz);
  n = Math.sin(rz);
  [x, y] = [x * c - y * n, x * n + y * c];
  out[0] = place.p[0] + x * s;
  out[1] = place.p[1] + y * s;
  out[2] = place.p[2] + z * s;
  return out;
}

const AMBER = '#ee8c45';

export default class TaskScene {
  /** The zone rectangles of the scene (see the header). */
  zones = {};
  #parts = new Map();
  #highlight = { part: null, zone: null };
  #ring = null;
  #euler = null;
  #tmp = null;
  #amber = null;

  constructor({ task = null } = {}) {
    this.task = task;
    this.state = null;
    this.THREE = null;
    this.tracker = null;
    this.scene = null;
  }

  /** Called by the stage. Stores the three things build() needs, makes the highlight ring and calls build(). */
  mount(THREE, scene, tracker) {
    this.THREE = THREE;
    this.scene = scene;
    this.tracker = tracker;
    this.#euler = new THREE.Euler(0, 0, 0, 'ZYX');
    this.#tmp = { v: new THREE.Vector3(), q: new THREE.Quaternion() };
    this.#amber = new THREE.Color(AMBER);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1, 64),
      new THREE.MeshBasicMaterial({ color: AMBER, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.visible = false;
    ring.renderOrder = 3;
    scene.add(ring);
    tracker.track(ring);
    this.#ring = ring;
    this.build(THREE, scene, tracker);
  }

  build() {
    throw new Error('A task scene must implement build(THREE, scene, tracker)');
  }

  dispose() {
    this.#parts.clear();
    this.#ring = null;
    this.state = null;
  }

  // ---- showing a state --------------------------------------------------------------------------------------------------
  placesFor() {
    return {};
  }

  showState() {}

  showEffect() {}

  focusFor() {
    return 'wide';
  }

  script() {
    return null;
  }

  applyStep(state, { instant = false } = {}) {
    this.state = state;
    this.setPlaces(this.placesFor(state), { instant });
    this.showState(state, { instant });
  }

  // ---- practice rules (defaults: nothing can be used) -------------------------------------------------------------------
  get carry() {
    return [];
  }

  get press() {
    return [];
  }

  canGrab(state, id) {
    return this.targetPart(state) === id;
  }

  targetPart() {
    return null;
  }

  targetZone() {
    return null;
  }

  pressAction() {
    return null;
  }

  release() {
    return null;
  }

  label(id) {
    return id;
  }

  zoneLabel(zone) {
    return zone;
  }

  carryDepth() {
    return 0.16;
  }

  missHint(state, id) {
    const zone = this.targetZone(state);
    return zone && this.targetPart(state) === id
      ? `Not quite. Put ${this.label(id)} ${this.zoneLabel(zone)}.`
      : 'Not needed now. See the checklist for the next step.';
  }

  blockedHint(state) {
    const next = this.targetPart(state);
    return next ? `See the checklist: next is ${this.label(next)}.` : 'The sequence is complete.';
  }

  onDrag() {}

  onKey(key, actions) {
    const usable = actions.filter((item) => !item.done);
    if (/^[1-9]$/.test(key)) {
      return usable[Number(key) - 1]?.action ?? null;
    }
    return key === 'Enter' || key === ' ' ? (usable[0]?.action ?? null) : null;
  }

  /** Is a point (a world position on the zone's plane) inside a zone's rectangle? */
  pointInZone(zone, point) {
    const area = this.zones[zone];
    return Boolean(area) && isVec3(point) && point[0] >= area.x0 && point[0] <= area.x1 && point[1] >= area.y0 && point[1] <= area.y1;
  }

  zoneDepth(zone) {
    return this.zones[zone]?.z ?? 0;
  }

  // ---- movable parts ----------------------------------------------------------------------------------------------------
  get partIds() {
    return [...this.#parts.keys()];
  }

  get parts() {
    return this.#parts;
  }

  /** The groups a pointer may pick: every part that is carried or pressed. */
  get pickables() {
    const usable = new Set([...this.carry, ...this.press]);
    return [...this.#parts.values()].filter((part) => part.pickable && usable.has(part.id)).map((part) => part.group);
  }

  /** The id of the part an object belongs to, or null. */
  partOf(object) {
    for (let node = object; node; node = node.parent) {
      if (node.userData?.part) {
        return node.userData.part;
      }
    }
    return null;
  }

  addPart(id, { group, materials = [], places, anchor = [0, 0, 0], carry = [0, 0, 0], initial, pickable = true }) {
    if (this.#parts.has(id)) {
      throw new Error(`Part "${id}" is already added`);
    }
    const first = initial ?? Object.keys(places)[0];
    if (!places?.[first] || !isVec3(anchor)) {
      throw new RangeError(`Part "${id}" needs places and a three-number anchor`);
    }
    const { THREE } = this;
    const part = {
      id, group, materials, places, anchor, carry, pickable, place: first, held: null, settled: true,
      pos: new THREE.Vector3(), quat: new THREE.Quaternion(), scale: 1,
      targetPos: new THREE.Vector3(), targetQuat: new THREE.Quaternion(), targetScale: 1,
    };
    group.userData.part = id;
    group.traverse((node) => {
      if (node.isMesh) {
        node.castShadow = true;
        node.receiveShadow = true;
      }
    });
    this.tracker.track(group);
    this.#aim(part, places[first]);
    part.pos.copy(part.targetPos);
    part.quat.copy(part.targetQuat);
    part.scale = part.targetScale;
    this.#parts.set(id, part);
    this.#write(part);
    return part;
  }

  #aim(part, place) {
    part.targetPos.set(...place.p);
    part.targetQuat.setFromEuler(this.#euler.set(place.r[0], place.r[1], place.r[2]));
    part.targetScale = place.s ?? 1;
  }

  #write(part) {
    part.group.position.copy(part.pos);
    part.group.quaternion.copy(part.quat);
    part.group.scale.setScalar(part.scale);
  }

  /** Where each part rests now ({ id: placeName }); parts glide there unless a hand or a pointer holds them. Unknown names are ignored. */
  setPlaces(map, { instant = false } = {}) {
    Object.entries(map ?? {}).forEach(([id, place]) => {
      const part = this.#parts.get(id);
      if (!part || !part.places[place]) {
        return;
      }
      part.place = place;
      part.settled = false;
      if (!part.held) {
        this.#aim(part, part.places[place]);
      }
      if (instant) {
        part.pos.copy(part.targetPos);
        part.quat.copy(part.targetQuat);
        part.scale = part.targetScale;
        this.#write(part);
      }
    });
  }

  /** Hold a part so its grip anchor is at the world position `anchor` ([x, y, z]); null lets it go (it glides back to its place). */
  hold(id, anchor) {
    const part = this.#parts.get(id);
    if (!part) {
      return;
    }
    part.settled = false;
    if (!anchor) {
      part.held = null;
      this.#aim(part, part.places[part.place]);
      return;
    }
    if (!isVec3(anchor)) {
      return;
    }
    const { v, q } = this.#tmp;
    part.held = part.held ?? new this.THREE.Vector3();
    part.held.set(...anchor);
    q.setFromEuler(this.#euler.set(part.carry[0], part.carry[1], part.carry[2]));
    v.set(...part.anchor).applyQuaternion(q);
    part.targetPos.copy(part.held).sub(v);
    part.targetQuat.copy(q);
    part.targetScale = 1;
  }

  /** The world position of a part's grip anchor when it rests at `place` (pure; hands and tests use it). */
  anchorAt(id, place) {
    const part = this.#parts.get(id);
    if (!part?.places[place]) {
      throw new RangeError(`Part "${id}" has no place "${place}"`);
    }
    return anchorPoint(part.anchor, part.places[place]);
  }

  /** The world position of a part's grip anchor right now. */
  anchorNow(id) {
    const part = this.#parts.get(id);
    part.group.updateMatrixWorld(true);
    return new this.THREE.Vector3(...part.anchor).applyMatrix4(part.group.matrixWorld).toArray();
  }

  /** Tint the part to use next and ring the zone to put it in (either may be null). */
  setHighlight(part = null, zone = null) {
    if (this.#highlight.part === part && this.#highlight.zone === zone) {
      return;
    }
    this.#highlight = { part, zone };
    this.#parts.forEach((item) => item.materials.forEach((material) => material.emissive?.setScalar(0)));
    this.#parts.get(part)?.materials.forEach((material) => material.emissive?.copy(this.#amber).multiplyScalar(0.14));
    const ring = this.zones[zone]?.ring;
    if (ring && this.#ring) {
      this.#ring.visible = true;
      this.#ring.position.set(ring.x, ring.y, ring.z);
      this.#ring.scale.set(ring.rx, ring.rz, 1);
    } else if (this.#ring) {
      this.#ring.visible = false;
    }
  }

  get highlight() {
    return { ...this.#highlight };
  }

  /** One step of easing. Returns true while any part is still moving. `reduced` puts every part straight at its target. */
  update(dt, _time, reduced = false) {
    let moving = false;
    const rate = reduced ? 1 : 1 - Math.exp(-dt * 13);
    const heldRate = reduced ? 1 : 1 - Math.exp(-dt * 24);
    this.#parts.forEach((part) => {
      const error = part.pos.distanceToSquared(part.targetPos);
      if (part.settled && error <= 1e-9 && !part.held) {
        return;
      }
      const k = part.held ? heldRate : rate;
      part.pos.lerp(part.targetPos, k);
      part.quat.slerp(part.targetQuat, k);
      part.scale += (part.targetScale - part.scale) * k;
      const done = part.pos.distanceToSquared(part.targetPos) < 1e-9 && Math.abs(part.quat.dot(part.targetQuat)) > 0.999999 && Math.abs(part.targetScale - part.scale) < 1e-5;
      if (done && !part.held) {
        part.pos.copy(part.targetPos);
        part.quat.copy(part.targetQuat);
        part.scale = part.targetScale;
        part.settled = true;
      } else {
        moving = true;
      }
      this.#write(part);
    });
    return moving;
  }
}

// The pointer and keyboard model of practice mode lives in PracticeInteraction.js; it is re-exported here for the stage and the tests.
export { TAP_PIXELS, createPracticeInteraction } from './PracticeInteraction.js';
