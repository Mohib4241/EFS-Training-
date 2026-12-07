import VacuumScene, { UNPLUG_DISTANCE } from '../StageScene.js';
import { pose } from '../TaskScene.js';

/**
 * The connector check (task id "terminals"): switch off and unplug, lay the plug on an inspection mat, look at three numbered areas
 * (pins and casing, cable entry, heat mark), then choose the safe response. External visual observation only: no testing, wiring,
 * tightening or repair is shown. The plug carries a scorch mark, so "no visible concern" can never pass: the practice rules refuse it.
 *
 * Extends VacuumScene (the machine, the socket and the plug already exist there). Adds the mat on the floor, the heat mark on the
 * plug, three number markers (the parts the learner presses), and a red "do not use" tag that appears when the task is done.
 * Nothing here needs a canvas element: the numbers are drawn into a small data texture, so it also works in tests.
 */
export const AREAS = Object.freeze(['pins', 'cable', 'heat']);
const DEFAULT_LABELS = Object.freeze({ pins: 'Pins and casing', cable: 'Cable entry', heat: 'Heat mark' });

const MAT = Object.freeze({ x: 0.36, z: 0.2, width: 0.4, depth: 0.28, top: 0.0075 });
// The plug lies propped on the mat: pin face toward the viewer and tilted up, the cable end pointing left toward the machine.
const PLUG_TURN = Object.freeze([Math.PI, Math.asin(0.6), Math.PI / 2]);
// Where each marker floats, as an offset from the middle of the plug (metres; +z is toward the viewer).
const MARKER_OFFSET = Object.freeze({ pins: [0.052, 0.03, 0.045], cable: [-0.075, -0.012, 0.045], heat: [-0.012, 0.066, 0.035] });
const MARKER_SIZE = 0.03;
const MARKER_COLOUR = Object.freeze({ todo: '#ee8c45', done: '#5fd6a3' });
const PULSE_SECONDS = 1.2;
const TAG_POSITION = Object.freeze([0.47, 0.0135, 0.27]);

const FOCUS = Object.freeze({
  isolate: Object.freeze({ c: [-0.15, 0.2], w: 0.7, h: 0.36 }),
  inspect: Object.freeze({ c: [0.35, 0.075], w: 0.22, h: 0.15 }),
  decide: Object.freeze({ c: [0.36, 0.08], w: 0.27, h: 0.18 }),
});

// A 3 by 5 bitmap for each number on a marker.
const DIGITS = Object.freeze({ 1: '010110010010111', 2: '111001111100111', 3: '111001111001111' });
const TEXTURE_SIZE = 64;

/** The marker picture: a white disc with a dark number (tinted amber or green by the sprite), drawn pixel by pixel. */
function markerTexture(THREE, number) {
  const size = TEXTURE_SIZE;
  const data = new Uint8Array(size * size * 4);
  const bits = DIGITS[number] ?? DIGITS[1];
  const cell = 6;
  const left = (size - 3 * cell) / 2;
  const top = (size - 5 * cell) / 2;
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      const radius = Math.hypot(col + 0.5 - size / 2, row + 0.5 - size / 2);
      const x = Math.floor((col - left) / cell);
      const y = Math.floor((row - top) / cell);
      const ink = x >= 0 && x < 3 && y >= 0 && y < 5 && bits[y * 3 + x] === '1';
      const shade = ink ? 30 : radius > 27 ? 205 : 255;
      const at = ((size - 1 - row) * size + col) * 4; // DataTexture rows start at the bottom
      data.set([shade, shade, shade, Math.round(255 * Math.min(1, Math.max(0, 31.5 - radius)))], at);
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

export default class TerminalsScene extends VacuumScene {
  #markers = {};
  #tag = null;
  #pop = 0;
  #pulse = 0;
  #clock = 0;

  build(THREE, scene, tracker) {
    super.build(THREE, scene, tracker);
    this.#buildMat(THREE, scene, tracker);
    this.#buildHeatMark(THREE, tracker);
    this.#restPlug(THREE);
    this.#buildMarkers(THREE);
    this.#buildTag(THREE, scene, tracker);
    this.zones = {
      ...this.zones,
      mat: {
        x0: MAT.x - MAT.width / 2 - 0.06, x1: MAT.x + MAT.width / 2 + 0.06, y0: -0.2, y1: 0.3, z: MAT.z,
        ring: { x: MAT.x, y: MAT.top + 0.001, z: MAT.z, rx: 0.22, rz: 0.15 },
      },
    };
  }

  dispose() {
    this.#markers = {};
    this.#tag = null;
    super.dispose();
  }

  // ---- the models -------------------------------------------------------------------------------------------------------
  #buildMat(THREE, scene, tracker) {
    const group = new THREE.Group();
    group.name = 'inspection-mat';
    const edge = new THREE.Mesh(new THREE.BoxGeometry(MAT.width, MAT.top - 0.0015, MAT.depth), new THREE.MeshStandardMaterial({ color: '#2f6f66', roughness: 0.8 }));
    edge.position.set(MAT.x, (MAT.top - 0.0015) / 2, MAT.z);
    const face = new THREE.Mesh(new THREE.BoxGeometry(MAT.width - 0.03, MAT.top, MAT.depth - 0.03), new THREE.MeshStandardMaterial({ color: '#1f3b40', roughness: 0.9 }));
    face.position.set(MAT.x, MAT.top / 2, MAT.z);
    [edge, face].forEach((mesh) => {
      mesh.receiveShadow = true;
      group.add(mesh);
    });
    scene.add(group);
    tracker.track(group);
  }

  /** Dark scorching around one pin and a burnt pin base: the visible warning sign this lesson is about. */
  #buildHeatMark(THREE, tracker) {
    const group = new THREE.Group();
    group.name = 'heat-mark';
    [[0.016, 0.28, '#96642d'], [0.011, 0.55, '#5c3414'], [0.0055, 0.88, '#26160a']].forEach(([radius, opacity, color], layer) => {
      const stain = new THREE.Mesh(
        new THREE.CircleGeometry(radius, 32).rotateY(Math.PI),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 - layer }),
      );
      stain.position.set(0.011, -0.008, -0.0153 - layer * 0.00005);
      stain.renderOrder = 2 + layer;
      group.add(stain);
    });
    const burnt = new THREE.Mesh(new THREE.BoxGeometry(0.0085, 0.0062, 0.01), new THREE.MeshStandardMaterial({ color: '#1a0f07', roughness: 0.9 }));
    burnt.position.set(0.011, -0.011, -0.02);
    group.add(burnt);
    this.model.plug.add(group);
    tracker.track(group);
  }

  /** Where the plug lies on the mat: turned as above and lowered until its lowest point touches the mat. */
  #restPlug(THREE) {
    const { group, places } = this.parts.get('plug');
    const keep = { position: group.position.clone(), quaternion: group.quaternion.clone(), scale: group.scale.x };
    group.position.set(0, 0, 0);
    group.quaternion.setFromEuler(new THREE.Euler(...PLUG_TURN, 'ZYX'));
    group.scale.setScalar(1);
    group.updateMatrixWorld(true);
    const lowest = new THREE.Box3().setFromObject(group).min.y;
    group.position.copy(keep.position);
    group.quaternion.copy(keep.quaternion);
    group.scale.setScalar(keep.scale);
    group.updateMatrixWorld(true);
    places.out = pose([MAT.x, MAT.top - lowest + 0.0004, MAT.z], [...PLUG_TURN]);
  }

  #buildMarkers(THREE) {
    const middle = this.parts.get('plug').places.out.p;
    AREAS.forEach((area, index) => {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: markerTexture(THREE, index + 1), color: MARKER_COLOUR.todo, depthTest: false, transparent: true }));
      sprite.scale.set(MARKER_SIZE, MARKER_SIZE, 1);
      sprite.renderOrder = 20;
      const group = new THREE.Group();
      group.name = `marker-${area}`;
      group.visible = false;
      group.add(sprite);
      const offset = MARKER_OFFSET[area];
      this.addPart(area, { group, materials: [], places: { on: pose(middle.map((n, k) => n + offset[k])) }, anchor: [0, 0, 0], initial: 'on' });
      this.#markers[area] = sprite;
    });
  }

  /** A red tag with a white cross (no words needed) that lies on the mat once the equipment is reported. */
  #buildTag(THREE, scene, tracker) {
    const tag = new THREE.Group();
    tag.name = 'do-not-use-tag';
    const card = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.055, 0.002), new THREE.MeshStandardMaterial({ color: '#d8432f', roughness: 0.7 }));
    const white = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 });
    tag.add(card);
    [0.62, -0.62].forEach((angle) => {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.006, 0.0025), white);
      bar.rotation.z = angle;
      tag.add(bar);
    });
    const string = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 0.05, 6).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#e8e2d6' }));
    string.position.x = -0.08;
    tag.add(string);
    tag.position.set(...TAG_POSITION);
    tag.rotation.set(-1.35, -0.2, 0);
    tag.visible = false;
    scene.add(tag);
    tracker.track(tag);
    this.#tag = tag;
  }

  // ---- showing a state --------------------------------------------------------------------------------------------------
  placesFor(state) {
    return { ...super.placesFor(state), pins: 'on', cable: 'on', heat: 'on' };
  }

  showState(state, options) {
    super.showState(state, options);
    const checks = state.checks ?? [];
    AREAS.forEach((area) => {
      this.parts.get(area).group.visible = Boolean(state.isolated);
      this.#markers[area].material.color.set(checks.includes(area) ? MARKER_COLOUR.done : MARKER_COLOUR.todo);
      this.#markers[area].scale.set(MARKER_SIZE, MARKER_SIZE, 1);
    });
    if (!state.complete) {
      this.#pop = 0;
    } else if (options?.instant) {
      this.#pop = 1;
    }
    this.#tag.visible = Boolean(state.complete);
    this.#tag.scale.setScalar(0.3 + 0.7 * this.#pop);
  }

  focusFor(state) {
    if (state?.complete) {
      return FOCUS.decide;
    }
    return FOCUS[state?.phase] ?? FOCUS.decide;
  }

  setHighlight(part = null, zone = null) {
    const before = this.highlight.part;
    super.setHighlight(part, zone);
    if (part !== before && AREAS.includes(part)) {
      this.#pulse = PULSE_SECONDS;
    }
  }

  /** The tag pops up once and the target marker breathes for a moment; the frame loop is not kept busy after that. */
  update(dt, time, reduced) {
    let moving = super.update(dt, time, reduced);
    if (this.state?.complete && this.#pop < 1) {
      this.#pop = reduced ? 1 : Math.min(1, this.#pop + dt * 3);
      this.#tag.scale.setScalar(0.3 + 0.7 * this.#pop);
      moving = true;
    }
    const target = this.highlight.part;
    if (AREAS.includes(target) && this.#markers[target]) {
      const size = this.#pulse > 0 && !reduced ? MARKER_SIZE * (1 + 0.14 * Math.sin(this.#clock * 6)) : MARKER_SIZE;
      if (this.#pulse > 0 && !reduced) {
        this.#clock += dt;
        this.#pulse -= dt;
        moving = true;
      }
      this.#markers[target].scale.set(size, size, 1);
    }
    return moving;
  }

  // ---- the lesson: how the hand shows each step --------------------------------------------------------------------------
  script(frame, helpers) {
    const { scripts, anchorAt, places } = helpers;
    const action = frame.action ?? {};
    switch (action.type) {
      case 'isolate':
        return scripts.carry({
          part: 'plug', from: anchorAt('plug', places(frame.from).plug), to: anchorAt('plug', places(frame.to).plug),
          hands: [{ side: 'right', attach: [0, 0, 0] }], lift: 0.08, depth: 0.2,
        });
      case 'inspect':
        if (!AREAS.includes(action.area)) {
          throw new RangeError(`No area "${action.area}" to inspect`);
        }
        return scripts.press({ part: action.area, point: anchorAt(action.area, 'on'), side: 'right' });
      case 'decide':
        return scripts.look({ point: anchorAt('heat', 'on'), side: 'right', choice: action.choice ?? 'report' });
      default:
        return super.script(frame, helpers);
    }
  }

  // ---- practice ---------------------------------------------------------------------------------------------------------
  get carry() {
    return ['plug'];
  }

  get press() {
    return AREAS;
  }

  canGrab(state, id) {
    if (state.complete) {
      return false;
    }
    if (id === 'plug') {
      return state.phase === 'isolate';
    }
    return state.phase === 'inspect' && AREAS.includes(id) && !(state.checks ?? []).includes(id);
  }

  targetPart(state) {
    if (state.complete) {
      return null;
    }
    if (state.phase === 'isolate') {
      return 'plug';
    }
    return state.phase === 'inspect' ? (AREAS.find((area) => !(state.checks ?? []).includes(area)) ?? null) : null;
  }

  targetZone(state) {
    return state.phase === 'isolate' && !state.complete ? 'mat' : null;
  }

  pressAction(state, id) {
    return AREAS.includes(id) ? { type: 'inspect', area: id } : null;
  }

  release(state, id, ctx) {
    return id === 'plug' && state.phase === 'isolate' && !state.complete && ctx.inZone('mat') && ctx.pulled >= UNPLUG_DISTANCE ? { type: 'isolate' } : null;
  }

  label(id) {
    const index = AREAS.indexOf(id);
    if (index < 0) {
      return id === 'plug' ? 'the plug' : super.label(id);
    }
    const found = this.task?.areas?.find((area) => area.id === id)?.label ?? DEFAULT_LABELS[id];
    return `marker ${index + 1} · ${found.toLowerCase()}`;
  }

  zoneLabel(zone) {
    return zone === 'mat' ? 'on the inspection mat' : super.zoneLabel(zone);
  }

  missHint(state, id, ctx) {
    if (id !== 'plug') {
      return super.missHint(state, id, ctx);
    }
    return ctx.pulled < UNPLUG_DISTANCE ? 'Pull the plug further away from the socket.' : 'Pull the plug out and lay it on the inspection mat.';
  }

  blockedHint(state, id) {
    if (state.complete) {
      return 'The sequence is complete.';
    }
    if (id === 'plug') {
      return 'The plug is already out. Inspect the marked areas next.';
    }
    if (!state.isolated) {
      return 'Switch off and unplug first: pull the plug out and lay it on the inspection mat.';
    }
    if ((state.checks ?? []).includes(id)) {
      return 'That area is already checked.';
    }
    return 'All three areas are checked. Choose the safe response with the buttons under the model.';
  }

  /** A digit picks that numbered marker (even after another one is done); Enter or Space takes the next step; the choice buttons are 1 and 2. */
  onKey(key, actions, state) {
    if (state?.phase === 'inspect' && /^[1-9]$/.test(key)) {
      return actions.find((item) => !item.done && item.action?.area === AREAS[Number(key) - 1])?.action ?? null;
    }
    return super.onKey(key, actions, state);
  }
}
