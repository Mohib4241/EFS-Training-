import { createRig } from '../Shared/ThreeRig.js';
import { createOrbitCamera } from '../Shared/OrbitCamera.js';
import { createPartPicker } from '../Shared/PartPicker.js';
import { buildScene } from './Junior429Scene.js';
import { CAMERA } from './Junior429Config.js';

const ROTATE_STEP = 0.28;

/**
 * Puts the 429 scene into the shared studio: renderer and lights (ThreeRig), the orbit camera, part picking, and the frame loop that
 * moves the scene to match the page state. Nothing here owns state: the page tells the stage what to show (setState) and the stage
 * reports what the learner pointed at (onHover) or clicked (onSelect) and how many markers were picked up (onPickup).
 *
 * createStage({ THREE, canvas, lifecycle, machine, onHover?, onSelect?, onPickup?, onContextLost?, createRenderer?, env? })
 * returns { rig, scene, orbit, picker, setState(state), highlight(ids, channel), cameraAction(name, id?), project(id), onFrame(cb), setActive(bool) }
 * Camera actions: zoom-in, zoom-out, rotate-left, rotate-right, reset, floor, focus (with a part id).
 * createRenderer and env let a test run without WebGL.
 */
export function createStage({
  THREE, canvas, lifecycle, machine, onHover = () => {}, onSelect = () => {}, onPickup = () => {}, onContextLost = () => {}, createRenderer, env,
}) {
  const rig = createRig(THREE, {
    canvas, lifecycle, createRenderer, env, bounds: { l: -5, r: 5, t: 6, b: -4 },
  });
  const scene = buildScene(THREE, { machine, tracker: rig.tracker });
  rig.scene.add(scene.root);
  rig.trackFloor(scene.floorGroups);

  // a tall, narrow view (a phone) needs the camera further back to keep the machine in frame
  const aspect = rig.camera.aspect;
  const back = aspect < 1.15 ? Math.min(1.6, (1.15 / Math.max(aspect, 0.3)) ** 0.7) : 1;
  const orbit = createOrbitCamera(THREE, {
    rig,
    element: canvas,
    lifecycle,
    pose: { ...CAMERA.pose, distance: CAMERA.pose.distance * back },
    minDistance: CAMERA.minDistance,
    maxDistance: CAMERA.maxDistance,
    minElevation: CAMERA.minElevation,
    maxElevation: CAMERA.maxElevation,
  });
  const picker = createPartPicker(THREE, {
    rig,
    element: canvas,
    lifecycle,
    pickables: scene.partList,
    root: scene.root,
    onHover: (id, info) => onHover(id, info),
    onSelect: (id) => onSelect(id),
  });

  let state = null;
  let reported = 0;
  const frameListeners = new Set();
  const lookAt = new THREE.Vector3();
  const spot = new THREE.Vector3();

  /** While the machine opens the camera backs off and aims higher, so the stacked parts stay in view. */
  const lift = () => scene.progress * CAMERA.framing.targetY;
  function frame(pose = orbit.getPose()) {
    const { progress } = scene;
    const distance = pose.distance * (1 + progress * CAMERA.framing.distance);
    const flat = Math.cos(pose.elevation) * distance;
    lookAt.set(pose.target[0], pose.target[1] + lift(), pose.target[2]);
    rig.camera.position.set(lookAt.x + flat * Math.sin(pose.azimuth), lookAt.y + Math.sin(pose.elevation) * distance, lookAt.z + flat * Math.cos(pose.azimuth));
    rig.camera.lookAt(lookAt);
    rig.camera.updateMatrixWorld();
  }
  lifecycle.add(orbit.onChange((pose) => frame(pose)));
  frame();

  let lastProgress = scene.progress;
  lifecycle.add(rig.onFrame((dt, _time, { reduced }) => {
    if (!state) {
      return false;
    }
    const moving = scene.update(state, dt, { reduced });
    if (Math.abs(scene.progress - lastProgress) > 1e-4) {
      lastProgress = scene.progress;
      frame();
    }
    if (scene.picked !== reported) {
      reported = scene.picked;
      onPickup(reported, scene.total);
    }
    frameListeners.forEach((listener) => listener());
    return moving;
  }));
  lifecycle.listen(canvas, 'webglcontextlost', (event) => {
    event.preventDefault();
    onContextLost();
  });

  /** The screen position (pixels inside the canvas) of the middle of a part, or null when it is not drawn or is behind the camera. */
  function project(id) {
    const group = scene.parts.get(id);
    if (!group || !scene.anchorWorld(id, spot)) {
      return null;
    }
    for (let node = group; node; node = node.parent) {
      if (!node.visible) {
        return null;
      }
    }
    spot.project(rig.camera);
    if (spot.z >= 1) {
      return null;
    }
    const { width, height } = rig.size;
    return { x: (spot.x * 0.5 + 0.5) * width, y: (-spot.y * 0.5 + 0.5) * height };
  }

  function cameraAction(name, id = null) {
    if (name === 'zoom-in') {
      orbit.zoomIn();
    } else if (name === 'zoom-out') {
      orbit.zoomOut();
    } else if (name === 'rotate-left') {
      orbit.rotateBy(-ROTATE_STEP, 0);
    } else if (name === 'rotate-right') {
      orbit.rotateBy(ROTATE_STEP, 0);
    } else if (name === 'reset') {
      orbit.reset();
    } else if (name === 'floor') {
      orbit.flyTo(CAMERA.floorPose.target, CAMERA.floorPose.distance);
    } else if (name === 'focus' && scene.settledAnchor(id, state?.opening ?? 0, spot)) {
      orbit.flyTo([spot.x, spot.y - lift(), spot.z], CAMERA.flyDistance);
    }
  }

  return {
    rig,
    scene,
    orbit,
    picker,
    setState(next) {
      state = next;
      orbit.setAutoOrbit(Boolean(next.autoOrbit));
      rig.invalidate();
    },
    highlight: (ids, channel) => scene.highlight(ids, channel),
    cameraAction,
    project,
    onFrame(listener) {
      frameListeners.add(listener);
      return () => frameListeners.delete(listener);
    },
    setActive: (on) => rig.setActive(on),
  };
}
