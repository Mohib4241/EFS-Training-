import { finish, labelTexture } from '../../../Shared/Materials.js';
import { reducePractice } from '../../PracticeState.js';
import { isRejected } from '../../Tasks/Common.js';
import VacuumScene from '../StageScene.js';
import { pose } from '../TaskScene.js';

/**
 * The dust-bag change, as a 3D lesson and practice scene (ported from the reference bag task).
 * The machine, head, clips and plug come from VacuumScene. This file adds the tray, the bin, the shelf, the tape roll and the two bags,
 * and says where each of them rests in every practice state, how a hand shows each step, and what the learner may do with them.
 *
 * Parts of this scene (ids): used (the used bag), fresh (the clean bag), tape (the sealing tape roll). Zones: tray, bin, machine.
 * The bag is 80% full in the scenario (see task.scenario); the label on the used bag says so. Teaching model only.
 */
export const BAG_PLACES = Object.freeze({
  used: {
    tank: pose([0, 0.385, 0]),
    tray: pose([-0.52, 0.346, 0.1], [-0.1, 0.35, 0]),
    bin: pose([0.98, 0.5, 0.2], [0, 0.5, 0.05]),
  },
  fresh: { shelf: pose([-0.58, 0.8, -0.4], [0, 0.22, 0]), tank: pose([0, 0.385, 0]) },
  tape: { rest: pose([-0.3, 0.02, 0.3]) },
});
const USED_PLACE = Object.freeze({ fitted: 'tank', removed: 'tray', sealed: 'tray', disposed: 'bin' });
const BAG_ANCHOR = [0, -0.004, 0];
const TRAY_AT = [-0.52, 0.12];
const BIN_AT = [0.98, 0.2];
const SHELF_AT = [-0.58, 0.485, -0.46];
const BAG = Object.freeze({ width: 0.2, height: 0.3, depth: 0.085 });
const SEAL_HIDDEN = 0.001;

// What the camera looks at in each phase of the task: { c: [x, y], w, h } (half-width and half-height that must stay in view).
const FOCUS_OF_PHASE = Object.freeze({
  open: { c: [0.28, 0.42], w: 0.54, h: 0.46 },
  remove: { c: [-0.26, 0.45], w: 0.56, h: 0.55 },
  seal: { c: [-0.38, 0.18], w: 0.44, h: 0.38 },
  dispose: { c: [0.2, 0.4], w: 0.95, h: 0.5 },
  fit: { c: [-0.3, 0.65], w: 0.6, h: 0.62 },
  close: { c: [0.28, 0.5], w: 0.56, h: 0.46 },
});

const LABELS = Object.freeze({ used: 'the used bag', fresh: 'the clean bag', tape: 'the sealing tape' });
const ZONE_LABELS = Object.freeze({ tray: 'on the tray', bin: 'in the bin', machine: 'into the machine' });
const GENERIC_REFUSAL = 'See the checklist for the next step.';

function make(THREE, geometry, material, parent, [x, y, z] = [0, 0, 0], [rx, ry, rz] = [0, 0, 0]) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  parent.add(mesh);
  return mesh;
}

function buildTray(THREE, [x, z]) {
  const group = new THREE.Group();
  group.name = 'bag-tray';
  make(THREE, new THREE.BoxGeometry(0.4, 0.03, 0.3), finish(THREE, 'lacquer', '#cfd9d9'), group, [x, 0.015, z]);
  make(THREE, new THREE.BoxGeometry(0.36, 0.01, 0.26), finish(THREE, 'lacquer', '#b9c6c6'), group, [x, 0.035, z]);
  return group;
}

function buildBin(THREE, [x, z]) {
  const group = new THREE.Group();
  group.name = 'bag-bin';
  const profile = [[0.125, 0], [0.13, 0.015], [0.148, 0.25], [0.165, 0.4], [0.172, 0.418], [0.1745, 0.426], [0.168, 0.43], [0.159, 0.418], [0.14, 0.25], [0.12, 0.04], [0, 0.03]]
    .map(([r, y]) => new THREE.Vector2(r * 1.05, y * 1.05));
  make(THREE, new THREE.LatheGeometry(profile, 48), finish(THREE, 'lacquer', '#3f7d62', { side: THREE.DoubleSide }), group, [x, 0, z]);
  return group;
}

function buildShelf(THREE, [x, y, z]) {
  const group = new THREE.Group();
  group.name = 'bag-shelf';
  const paint = finish(THREE, 'lacquer', '#dfe6e6');
  make(THREE, new THREE.BoxGeometry(0.52, 0.03, 0.42), paint, group, [x, y, z]);
  [-0.2, 0.2].forEach((dx) => {
    make(THREE, new THREE.BoxGeometry(0.03, 0.22, 0.012), paint, group, [x + dx, y - 0.085, -0.744]);
    make(THREE, new THREE.BoxGeometry(0.024, 0.3, 0.024), paint, group, [x + dx, y - 0.135, (z - 0.744) / 2 + 0.06], [0.82, 0, 0]);
  });
  return group;
}

function buildTape(THREE) {
  const group = new THREE.Group();
  group.name = 'bag-tape';
  const roll = finish(THREE, 'lacquer', '#e4892f', { roughness: 0.5 });
  make(THREE, new THREE.TorusGeometry(0.034, 0.016, 12, 32), roll, group, [0, 0, 0], [Math.PI / 2, 0, 0]);
  make(THREE, new THREE.CylinderGeometry(0.02, 0.02, 0.032, 24), finish(THREE, 'lacquer', '#c7b184', { roughness: 0.9 }), group);
  return { group, materials: [roll] };
}

/** A soft paper bag: a slightly puffed box that hangs below its top edge (the grip point, the local origin) with a card collar. */
function pillowGeometry(THREE) {
  const geometry = new THREE.BoxGeometry(BAG.width, BAG.height, BAG.depth, 6, 8, 2);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i += 1) {
    const u = position.getX(i) / (BAG.width / 2);
    const v = position.getY(i) / (BAG.height / 2);
    position.setZ(i, position.getZ(i) + Math.sign(position.getZ(i)) * 0.007 * (1 - u * u) * (1 - v * v));
  }
  geometry.translate(0, -0.152, 0);
  geometry.computeVertexNormals();
  return geometry;
}

function collarGeometry(THREE) {
  const [w, h, r] = [0.15, 0.105, 0.012];
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2 + r, -h / 2);
  shape.lineTo(w / 2 - r, -h / 2);
  shape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  shape.lineTo(w / 2, h / 2 - r);
  shape.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
  shape.lineTo(-w / 2 + r, h / 2);
  shape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
  shape.lineTo(-w / 2, -h / 2 + r);
  shape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  const hole = new THREE.Path();
  hole.absarc(0, 0, 0.027, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  return new THREE.ExtrudeGeometry(shape, { depth: 0.004, bevelEnabled: false, curveSegments: 20 }).translate(0, -0.068, 0.05);
}

function buildBag(THREE, tracker, { used, text, band }) {
  const group = new THREE.Group();
  group.name = used ? 'bag-used' : 'bag-fresh';
  const paper = finish(THREE, 'lacquer', '#f6f4ee', { roughness: 0.95, clearcoat: 0 });
  make(THREE, pillowGeometry(THREE), paper, group);
  make(THREE, collarGeometry(THREE), finish(THREE, 'lacquer', '#c7b184', { roughness: 0.9, clearcoat: 0 }), group);
  let map = null;
  try {
    map = tracker.track(labelTexture(THREE, text, { width: 256, height: 128, font: '700 44px sans-serif', color: '#183f48', background: band }));
  } catch {
    map = null; // no canvas (a test): the coloured band still tells used from clean
  }
  const label = make(THREE, new THREE.PlaneGeometry(0.14, 0.07), new THREE.MeshBasicMaterial({ map, color: map ? '#ffffff' : band }), group, [0, -0.2, 0.0535]);
  label.name = 'bag-label';
  let seal = null;
  if (used) {
    seal = make(THREE, new THREE.BoxGeometry(0.212, 0.034, 0.094), finish(THREE, 'lacquer', '#e4892f', { roughness: 0.5 }), group, [0, -0.022, 0]);
    seal.name = 'seal-strip';
    seal.scale.x = SEAL_HIDDEN;
    seal.visible = false;
  }
  return { group, materials: [paper], seal };
}

const lerpTo = (now, want, k) => now + (want - now) * k;

export default class BagScene extends VacuumScene {
  #seal = null;
  #sealed = false;

  build(THREE, scene, tracker) {
    super.build(THREE, scene, tracker);
    const fill = this.task?.scenario?.fillPercent ?? 80;
    [buildTray(THREE, TRAY_AT), buildBin(THREE, BIN_AT), buildShelf(THREE, SHELF_AT)].forEach((prop) => {
      prop.traverse((node) => {
        node.receiveShadow = true;
        node.castShadow = true;
      });
      scene.add(prop);
      tracker.track(prop);
    });
    const used = buildBag(THREE, tracker, { used: true, text: `USED  ${fill}%`, band: '#dcc99a' });
    const fresh = buildBag(THREE, tracker, { used: false, text: 'CLEAN BAG', band: '#bfe0e6' });
    const tape = buildTape(THREE);
    scene.add(used.group, fresh.group, tape.group);
    this.#seal = used.seal;
    this.addPart('used', { group: used.group, materials: used.materials, places: BAG_PLACES.used, anchor: BAG_ANCHOR, carry: [0, 0.35, 0], initial: 'tank' });
    this.addPart('fresh', { group: fresh.group, materials: fresh.materials, places: BAG_PLACES.fresh, anchor: BAG_ANCHOR, carry: [0, 0.22, 0], initial: 'shelf' });
    this.addPart('tape', { group: tape.group, materials: tape.materials, places: BAG_PLACES.tape, anchor: [0, 0, 0], initial: 'rest' });
    this.zones = {
      ...this.zones,
      tray: { x0: -0.74, x1: -0.3, y0: 0, y1: 0.55, z: TRAY_AT[1], ring: { x: TRAY_AT[0], y: 0.042, z: TRAY_AT[1], rx: 0.22, rz: 0.17 } },
      bin: { x0: 0.8, x1: 1.16, y0: 0, y1: 0.7, z: BIN_AT[1], ring: { x: BIN_AT[0], y: 0.455, z: BIN_AT[1], rx: 0.17, rz: 0.17 } },
      machine: { x0: -0.19, x1: 0.19, y0: 0.3, y1: 0.6, z: 0, ring: { x: 0, y: 0.408, z: 0, rx: 0.2, rz: 0.2 } },
    };
  }

  dispose() {
    super.dispose();
    this.#seal = null;
  }

  // ---- showing a state ----------------------------------------------------------------------------------------------------
  placesFor(state) {
    return {
      ...super.placesFor(state),
      used: USED_PLACE[state.usedBag] ?? 'tank',
      fresh: state.newBag === 'fitted' ? 'tank' : 'shelf',
      tape: 'rest',
    };
  }

  showState(state, options = {}) {
    super.showState(state, options);
    this.#sealed = state.usedBag === 'sealed' || state.usedBag === 'disposed';
    if (options.instant && this.#seal) {
      this.#paintSeal(this.#sealed ? 1 : SEAL_HIDDEN);
    }
  }

  #paintSeal(scale) {
    this.#seal.scale.x = scale;
    this.#seal.visible = scale > 0.02;
  }

  focusFor(state) {
    if (state?.complete) {
      return 'wide';
    }
    return FOCUS_OF_PHASE[state?.phase] ?? super.focusFor(state);
  }

  /** The seal strip wraps the bag's opening once the bag is sealed; it grows over a moment (at once under reduced motion). */
  update(dt, time, reduced) {
    let moving = super.update(dt, time, reduced);
    if (this.#seal) {
      const want = this.#sealed ? 1 : SEAL_HIDDEN;
      const now = this.#seal.scale.x;
      if (Math.abs(want - now) > 0.002 && !reduced) {
        this.#paintSeal(lerpTo(now, want, 1 - Math.exp(-dt * 9)));
        moving = true;
      } else if (now !== want) {
        this.#paintSeal(want);
      }
    }
    return moving;
  }

  // ---- the lesson: how a hand shows each step -----------------------------------------------------------------------------
  script(frame, helpers) {
    const { scripts, anchorAt, places } = helpers;
    const action = frame.action ?? {};
    const before = places(frame.from);
    const after = places(frame.to);
    const hands = [{ side: 'right', attach: [0, 0, 0] }];
    switch (action.type) {
      case 'remove':
        // Up and out of the tank first (the bag hangs 30 cm below the hand), then across to the tray.
        return scripts.carry({ part: 'used', from: anchorAt('used', before.used), to: anchorAt('used', after.used), hands, lift: 0.5 });
      case 'dispose':
        // Carried in front of the tank (depth 0.34) so the bag never passes through it.
        return scripts.carry({ part: 'used', from: anchorAt('used', before.used), to: anchorAt('used', after.used), hands, lift: 0.22, depth: 0.34 });
      case 'fit':
        return scripts.carry({ part: 'fresh', from: anchorAt('fresh', before.fresh), to: anchorAt('fresh', after.fresh), hands, lift: 0.4 });
      case 'seal':
        return scripts.press({ part: 'tape', point: anchorAt('tape', 'rest'), side: 'right' });
      default:
        return super.script(frame, helpers);
    }
  }

  // ---- practice -----------------------------------------------------------------------------------------------------------
  get carry() {
    return [...super.carry, 'used', 'fresh'];
  }

  get press() {
    return [...super.press, 'tape'];
  }

  canGrab(state, id) {
    if (state.complete) {
      return false;
    }
    switch (id) {
      case 'used':
        return state.phase === 'remove' || state.phase === 'dispose';
      case 'fresh':
        return state.phase === 'fit';
      case 'tape':
        return state.phase === 'seal';
      default:
        return super.canGrab(state, id);
    }
  }

  targetPart(state) {
    if (state.complete) {
      return null;
    }
    return { remove: 'used', dispose: 'used', fit: 'fresh', seal: 'tape' }[state.phase] ?? super.targetPart(state);
  }

  targetZone(state) {
    if (state.complete) {
      return null;
    }
    return { remove: 'tray', dispose: 'bin', fit: 'machine' }[state.phase] ?? super.targetZone(state);
  }

  pressAction(state, id) {
    return id === 'tape' ? { type: 'seal' } : super.pressAction(state, id);
  }

  release(state, id, ctx) {
    if (id === 'used' && state.phase === 'remove' && ctx.inZone('tray')) {
      return { type: 'remove' };
    }
    if (id === 'used' && state.phase === 'dispose' && ctx.inZone('bin')) {
      return { type: 'dispose', item: 'used' };
    }
    if (id === 'fresh' && state.phase === 'fit' && ctx.inZone('machine')) {
      return { type: 'fit', item: 'new' };
    }
    return id === 'used' || id === 'fresh' || id === 'tape' ? null : super.release(state, id, ctx);
  }

  label(id) {
    return LABELS[id] ?? super.label(id);
  }

  zoneLabel(zone) {
    return ZONE_LABELS[zone] ?? super.zoneLabel(zone);
  }

  /** What the learner meant by using this part now. The practice rules say why that is not allowed yet. */
  #intent(state, id) {
    switch (id) {
      case 'plug':
        return { type: 'isolate' };
      case 'head':
        return { type: state.headOpen ? 'close' : 'open' };
      case 'used':
        return state.usedBag === 'sealed' ? { type: 'dispose', item: 'used' } : { type: 'remove' };
      case 'fresh':
        return { type: 'fit', item: 'new' };
      case 'tape':
        return { type: 'seal' };
      default:
        return { type: state.clips?.[id === 'clipLeft' ? 'left' : 'right'] === false ? 'secure' : 'unclip', clip: id === 'clipLeft' ? 'left' : 'right' };
    }
  }

  blockedHint(state, id) {
    if (!this.task?.ruleId) {
      return super.blockedHint(state, id);
    }
    const next = reducePractice(state, this.#intent(state, id), this.task);
    if (!isRejected(next) || next.reason === GENERIC_REFUSAL) {
      return super.blockedHint(state, id);
    }
    return next.reason;
  }
}
