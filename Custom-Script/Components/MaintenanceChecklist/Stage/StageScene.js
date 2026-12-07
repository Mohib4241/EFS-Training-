import { finish, ghost } from '../../Shared/Materials.js';
import TaskScene, { pose } from './TaskScene.js';
import { VIEW, WALL_Z } from './StageLayout.js';

/**
 * The shared scene of the vacuum lessons: a plain room (wall, floor, skirting), the vacuum with its head, two retaining clips and cable,
 * the mains plug in a wall socket, a stool to park the head on, and a cutaway of the tank. All geometry is simple and made here
 * (these are teaching models, not the machine pages' models). Positions are metres; the machine stands at the origin.
 *
 *   buildRoom(THREE, rig)                          lights tuned for a close view, the wall and the floor
 *   buildVacuumModel(THREE, scene, tracker, opts)  -> { body, head, clips, plug, cable, inside, stool, materials, setCutaway(on), updateCable() }
 *   class VacuumScene extends TaskScene            the machine and the practice steps every vacuum task starts with:
 *                                                  pull the plug (isolate), release the clips, lift the head to the stool, put it back, lock the clips.
 *                                                  The four task scenes extend it. It is also the neutral scene used when a task has none of its own.
 */
export const TANK = Object.freeze({ radius: 0.185, height: 0.4 });
export const HEAD_REST = Object.freeze([0.5, 0.47, -0.02]);
export const SOCKET = Object.freeze([-0.7, 0.27]);
export const UNPLUG_DISTANCE = 0.2; // metres the plug must be pulled before it counts as unplugged
const WALL_PLUG_Z = -0.723; // plug centre when its pins are in the socket
const PLUG_GRIP = Object.freeze([0, -0.041, 0]);
const CUTAWAY_OPACITY = 0.2;
const CLIP_PLACES = {
  clipLeft: { side: 'left', x: -TANK.radius - 0.02, tilt: 0.72 },
  clipRight: { side: 'right', x: TANK.radius + 0.02, tilt: -0.72 },
};

/** Make a mesh, add it to a parent and (optionally) place it. */
function make(THREE, geometry, material, parent, [x, y, z] = [0, 0, 0], [rx, ry, rz] = [0, 0, 0]) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  parent.add(mesh);
  return mesh;
}

const lathe = (THREE, points, segments = 56) => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segments);

/** The room and the camera optics. The rig keeps its own lights; this tightens the shadow box to the size of the stage. */
export function buildRoom(THREE, rig) {
  const room = new THREE.Group();
  room.name = 'stage-room';
  const wall = make(THREE, new THREE.PlaneGeometry(16, 7), new THREE.MeshStandardMaterial({ color: '#e1e9e6', roughness: 0.95 }), room, [0, 3.5, WALL_Z]);
  const floor = make(THREE, new THREE.PlaneGeometry(16, 10), new THREE.MeshStandardMaterial({ color: '#c8d4d0', roughness: 0.85 }), room, [0, -0.002, 4.25], [-Math.PI / 2, 0, 0]);
  make(THREE, new THREE.BoxGeometry(16, 0.09, 0.012), new THREE.MeshStandardMaterial({ color: '#cfd9d5', roughness: 0.6 }), room, [0, 0.045, WALL_Z + 0.006]);
  wall.receiveShadow = true;
  floor.receiveShadow = true;
  rig.scene.add(room);
  rig.track(room);
  rig.camera.fov = VIEW.fov;
  rig.camera.near = 0.05;
  rig.camera.far = 30;
  rig.camera.updateProjectionMatrix();
  rig.key.shadow.camera.updateProjectionMatrix();
  return room;
}

function buildTank(THREE, parent) {
  const body = new THREE.Group();
  const paint = finish(THREE, 'lacquer', '#2f4f58', { side: THREE.DoubleSide });
  const stripe = finish(THREE, 'lacquer', '#e8efec', { side: THREE.DoubleSide });
  const plastic = finish(THREE, 'lacquer', '#26363c');
  const rubber = finish(THREE, 'rubber');
  make(THREE, lathe(THREE, [[0.12, 0.036], [0.165, 0.042], [0.178, 0.07], [0.185, 0.12], [0.1865, 0.34], [0.189, 0.385], [0.1915, 0.396], [0.188, 0.404],
    [0.18, 0.406], [0.176, 0.399], [0.1745, 0.39], [0.1725, 0.1], [0.16, 0.064], [0, 0.06]]), paint, body);
  make(THREE, new THREE.CylinderGeometry(0.1872, 0.1872, 0.07, 64, 1, true), stripe, body, [0, 0.2, 0]);
  make(THREE, new THREE.CylinderGeometry(0.2, 0.2, 0.032, 48), plastic, body, [0, 0.03, 0]);
  [0.35, Math.PI * 0.8 + 0.35, Math.PI * 1.4 + 0.35].forEach((angle) => {
    make(THREE, new THREE.CylinderGeometry(0.03, 0.03, 0.022, 20), rubber, body, [Math.cos(angle) * 0.15, 0.03, Math.sin(angle) * 0.15], [0, 0, Math.PI / 2]);
  });
  parent.add(body);
  return body;
}

function buildHead(THREE, parent) {
  const head = new THREE.Group();
  const shell = finish(THREE, 'lacquer', '#2d444c', { side: THREE.DoubleSide });
  const dark = finish(THREE, 'lacquer', '#1b2b31');
  const orange = finish(THREE, 'lacquer', '#ee8c45');
  const steel = finish(THREE, 'steel', '#c4cfd0');
  const gasket = finish(THREE, 'rubber');
  make(THREE, lathe(THREE, [[0, 0], [0.19, 0], [0.195, 0.012], [0.195, 0.028], [0.186, 0.04], [0.172, 0.072], [0.15, 0.098], [0.12, 0.118], [0.085, 0.13], [0.045, 0.137], [0, 0.139]], 64), shell, head);
  make(THREE, new THREE.TorusGeometry(0.085, 0.0115, 12, 36, Math.PI), dark, head, [0, 0.135, 0]);
  [0.085, -0.085].forEach((x) => make(THREE, new THREE.CylinderGeometry(0.0115, 0.0115, 0.065, 12), dark, head, [x, 0.1, 0]));
  make(THREE, new THREE.BoxGeometry(0.05, 0.02, 0.032), orange, head, [0.1, 0.092, 0.098], [-0.5, 0.5, 0]);
  make(THREE, new THREE.TorusGeometry(0.188, 0.006, 8, 56), gasket, head, [0, 0.004, 0], [Math.PI / 2, 0, 0]);
  [0.205, -0.205].forEach((x) => make(THREE, new THREE.BoxGeometry(0.018, 0.024, 0.04), steel, head, [x, 0.018, 0]));
  parent.add(head);
  return { head, materials: [shell, dark, orange] };
}

function buildClip(THREE, parent, side) {
  const clip = new THREE.Group();
  const steel = finish(THREE, 'steel', '#c4cfd0');
  const dir = side === 'left' ? -1 : 1;
  make(THREE, new THREE.BoxGeometry(0.016, 0.078, 0.012), steel, clip, [0, 0.039, 0.002]);
  make(THREE, new THREE.BoxGeometry(0.026, 0.012, 0.016), steel, clip, [-dir * 0.006, 0.074, 0.002]);
  make(THREE, new THREE.CylinderGeometry(0.009, 0.009, 0.034, 14), steel, clip, [0, 0, 0], [0, 0, Math.PI / 2]);
  parent.add(clip);
  return { clip, material: steel };
}

function buildPlug(THREE, parent) {
  const plug = new THREE.Group();
  const shell = finish(THREE, 'lacquer', '#eef1ee');
  const brass = finish(THREE, 'steel', '#c9a861');
  const grip = finish(THREE, 'lacquer', '#d9ddd9');
  make(THREE, new THREE.BoxGeometry(0.05, 0.064, 0.03), shell, plug);
  make(THREE, new THREE.BoxGeometry(0.022, 0.016, 0.02), grip, plug, [0, -0.036, 0]);
  make(THREE, new THREE.CylinderGeometry(0.0068, 0.0068, 0.012, 14), grip, plug, [0, -0.047, 0]);
  make(THREE, new THREE.BoxGeometry(0.004, 0.008, 0.0227), brass, plug, [0, 0.011, -0.02635]);
  [0.011, -0.011].forEach((x) => make(THREE, new THREE.BoxGeometry(0.00635, 0.004, 0.0177), brass, plug, [x, -0.011, -0.02385]));
  parent.add(plug);
  return { plug, material: shell };
}

function buildSocket(THREE, parent, [x, y]) {
  const plate = finish(THREE, 'lacquer', '#f3f5f3');
  const slot = finish(THREE, 'rubber');
  const group = new THREE.Group();
  make(THREE, new THREE.BoxGeometry(0.09, 0.09, 0.012), plate, group, [x, y, WALL_Z + 0.006]);
  make(THREE, new THREE.BoxGeometry(0.004, 0.009, 0.002), slot, group, [x, y + 0.011, WALL_Z + 0.013]);
  [0.011, -0.011].forEach((dx) => make(THREE, new THREE.BoxGeometry(0.0065, 0.004, 0.002), slot, group, [x + dx, y - 0.011, WALL_Z + 0.013]));
  parent.add(group);
  return group;
}

function buildStool(THREE, parent, [x, y, z]) {
  const wood = finish(THREE, 'lacquer', '#b79f7e');
  const stool = new THREE.Group();
  make(THREE, new THREE.CylinderGeometry(0.22, 0.22, 0.03, 40), wood, stool, [x, y - 0.015, z]);
  [0, 1, 2, 3].forEach((i) => {
    const angle = Math.PI / 4 + (i * Math.PI) / 2;
    make(THREE, new THREE.CylinderGeometry(0.016, 0.016, y - 0.03, 10), wood, stool, [x + Math.cos(angle) * 0.17, (y - 0.03) / 2, z + Math.sin(angle) * 0.17]);
  });
  parent.add(stool);
  return stool;
}

/** A cable from the back of the machine to the plug: a tube along a smooth curve that stays near the floor. Rebuilt when the plug moves. */
function createCable(THREE, scene, tracker, start) {
  const material = finish(THREE, 'rubber');
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  scene.add(mesh);
  tracker.track(mesh);
  let key = '';
  return {
    mesh,
    update(end) {
      const next = end.map((n) => n.toFixed(4)).join(',');
      if (next === key) {
        return false;
      }
      key = next;
      const a = [end[0] * 0.15, 0.012, -0.3];
      const b = [a[0] + (end[0] - a[0]) * 0.75, 0.012, a[2] + (end[2] - a[2]) * 0.75];
      const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(...start), new THREE.Vector3(...a), new THREE.Vector3(...b), new THREE.Vector3(...end)], false, 'centripetal');
      const old = mesh.geometry;
      mesh.geometry = tracker.track(new THREE.TubeGeometry(curve, 36, 0.0055, 6, false));
      tracker.release(old);
      return true;
    },
  };
}

/** The machine, plug, socket, cable and stool, added to `scene`. Tracked by `tracker`. */
export function buildVacuumModel(THREE, scene, tracker, { rest = HEAD_REST, socket = SOCKET } = {}) {
  const root = new THREE.Group();
  root.name = 'vacuum-model';
  const body = buildTank(THREE, root);
  const { head, materials: headMaterials } = buildHead(THREE, root);
  const left = buildClip(THREE, root, 'left');
  const right = buildClip(THREE, root, 'right');
  const plug = buildPlug(THREE, root);
  const inside = new THREE.Group();
  inside.name = 'tank-inside';
  inside.position.set(0, 0, 0);
  root.add(inside);
  buildSocket(THREE, root, socket);
  buildStool(THREE, root, rest);
  scene.add(root);
  tracker.track(root);
  const cable = createCable(THREE, scene, tracker, [0, 0.2, -TANK.radius]);
  const grip = new THREE.Vector3();
  return {
    root, body, head, clips: { left: left.clip, right: right.clip }, plug: plug.plug, inside, cable,
    materials: { head: headMaterials, clip: [left.material, right.material], plug: [plug.material] },
    /** See the inside of the tank through its wall (the head is off). */
    setCutaway: (on) => ghost(body, Boolean(on), CUTAWAY_OPACITY),
    updateCable() {
      plug.plug.updateMatrixWorld(true);
      return cable.update(grip.set(...PLUG_GRIP).applyMatrix4(plug.plug.matrixWorld).toArray());
    },
  };
}

const HEAD_ANCHOR = [0, 0.22, 0];
const CLIP_ANCHOR = [0, 0.07, 0.004];

/**
 * The machine and the steps every vacuum task starts with. State fields used: isolated, clips { left, right }, headOpen, phase.
 * Fields a state does not have (the connector task has no clips) are simply not shown.
 */
export default class VacuumScene extends TaskScene {
  model = null;

  build(THREE, scene, tracker) {
    const rest = HEAD_REST;
    this.model = buildVacuumModel(THREE, scene, tracker, { rest, socket: SOCKET });
    const { model } = this;
    this.addPart('head', {
      group: model.head, materials: model.materials.head, anchor: HEAD_ANCHOR, initial: 'seated',
      places: { seated: pose([0, TANK.height, 0]), rest: pose([...rest], [0, 0.18, 0]) },
    });
    Object.entries(CLIP_PLACES).forEach(([id, spec]) => {
      this.addPart(id, {
        group: spec.side === 'left' ? model.clips.left : model.clips.right, materials: model.materials.clip, anchor: CLIP_ANCHOR, initial: 'locked',
        places: { locked: pose([spec.x, 0.378, 0]), released: pose([spec.x, 0.378, 0], [0, 0, spec.tilt]) },
      });
    });
    this.addPart('plug', {
      group: model.plug, materials: model.materials.plug, anchor: [0, 0, 0], initial: 'in',
      places: { in: pose([SOCKET[0], SOCKET[1], WALL_PLUG_Z]), out: pose([-0.36, 0.016, -0.2], [Math.PI / 2 - 0.15, 0.6, 0]) },
    });
    this.zones = {
      rest: { x0: rest[0] - 0.2, x1: rest[0] + 0.2, y0: rest[1] - 0.01, y1: rest[1] + 0.28, z: rest[2], ring: { x: rest[0], y: rest[1] + 0.004, z: rest[2], rx: 0.21, rz: 0.21 } },
      head: { x0: -0.22, x1: 0.22, y0: 0.4, y1: 0.75, z: 0, ring: { x: 0, y: 0.408, z: 0, rx: 0.215, rz: 0.215 } },
    };
    model.updateCable();
  }

  placesFor(state) {
    return {
      head: state.headOpen ? 'rest' : 'seated',
      clipLeft: state.clips?.left === false ? 'released' : 'locked',
      clipRight: state.clips?.right === false ? 'released' : 'locked',
      plug: state.isolated ? 'out' : 'in',
    };
  }

  showState(state) {
    this.model.setCutaway(Boolean(state.headOpen));
  }

  focusFor(state) {
    switch (state?.phase) {
      case 'isolate':
        return 'plug';
      case 'release':
      case 'secure':
        return 'clips';
      case 'open':
      case 'close':
        return 'head';
      default:
        return 'machine';
    }
  }

  update(dt, time, reduced) {
    const moving = super.update(dt, time, reduced);
    this.model.updateCable();
    return moving;
  }

  // ---- the lesson: how a hand shows each of the shared steps -------------------------------------------------------------
  script(frame, { scripts, anchorAt, places }) {
    const action = frame.action ?? {};
    const before = places(frame.from);
    const after = places(frame.to);
    const clip = action.clip === 'left' ? 'clipLeft' : 'clipRight';
    const side = action.clip === 'left' ? 'left' : 'right';
    switch (action.type) {
      case 'isolate':
        return scripts.carry({ part: 'plug', from: anchorAt('plug', before.plug), to: anchorAt('plug', after.plug), hands: [{ side: 'right', attach: [0, 0, 0] }], lift: 0.03, straight: true });
      case 'unclip':
        return scripts.press({ part: clip, point: anchorAt(clip, 'locked'), side });
      case 'secure':
        return scripts.press({ part: clip, point: anchorAt(clip, 'released'), side });
      case 'open':
      case 'close':
        return scripts.carry({
          part: 'head', from: anchorAt('head', before.head), to: anchorAt('head', after.head), pose: 'grip', lift: 0.12,
          hands: [{ side: 'left', attach: [-0.17, -0.14, 0.01] }, { side: 'right', attach: [0.17, -0.14, 0.01] }],
        });
      default:
        return null;
    }
  }

  // ---- practice ---------------------------------------------------------------------------------------------------------
  get carry() {
    return ['plug', 'head'];
  }

  get press() {
    return ['clipLeft', 'clipRight'];
  }

  #clipSide = (id) => (id === 'clipLeft' ? 'left' : 'right');

  canGrab(state, id) {
    if (id === 'plug') {
      return state.phase === 'isolate' && !state.isolated;
    }
    if (id === 'head') {
      return state.phase === 'open' || state.phase === 'close';
    }
    const locked = state.clips?.[this.#clipSide(id)];
    return (state.phase === 'release' && locked === true) || (state.phase === 'secure' && locked === false);
  }

  targetPart(state) {
    if (state.phase === 'isolate' && !state.isolated) {
      return 'plug';
    }
    if (state.phase === 'open' || state.phase === 'close') {
      return 'head';
    }
    return ['clipLeft', 'clipRight'].find((id) => this.canGrab(state, id)) ?? null;
  }

  targetZone(state) {
    return { open: 'rest', close: 'head' }[state.phase] ?? null;
  }

  pressAction(state, id) {
    return id === 'plug' || id === 'head' ? null : { type: state.phase === 'secure' ? 'secure' : 'unclip', clip: this.#clipSide(id) };
  }

  release(state, id, ctx) {
    if (id === 'plug') {
      return state.phase === 'isolate' && ctx.pulled >= UNPLUG_DISTANCE ? { type: 'isolate' } : null;
    }
    if (id === 'head') {
      if (state.phase === 'open' && ctx.inZone('rest')) {
        return { type: 'open' };
      }
      return state.phase === 'close' && ctx.inZone('head') ? { type: 'close' } : null;
    }
    return null;
  }

  label(id) {
    return { plug: 'the plug', head: 'the motor head', clipLeft: 'the left clip', clipRight: 'the right clip' }[id] ?? id;
  }

  zoneLabel(zone) {
    return { rest: 'on the stool', head: 'back on the tank' }[zone] ?? zone;
  }

  missHint(state, id, ctx) {
    return id === 'plug' && state.phase === 'isolate' && ctx.pulled < UNPLUG_DISTANCE
      ? 'Pull the plug further away from the socket.'
      : super.missHint(state, id, ctx);
  }
}
