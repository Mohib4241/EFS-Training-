import { loadThree } from '../Shared/ThreeLoader.js';
import { createRig } from '../Shared/ThreeRig.js';
import { createOrbitCamera } from '../Shared/OrbitCamera.js';
import { createPartPicker } from '../Shared/PartPicker.js';
import { buildScene } from './Motor1PhaseScene.js';

/**
 * Wires the 3D model to the shared studio: renderer and frame loop, orbit camera, pointer picking. The page talks only to
 * the small object this returns, so a test can give the page a fake stage and the page never touches WebGL directly.
 *
 *   createMotorStage({ canvas, lifecycle, machine, config, onHover(id|null), onSelect(id), createRenderer?, env?, THREE? })
 *   -> { setState(state), highlight(spec), setMarker(id|null), flyTo(id), resetCamera(), zoomIn(), zoomOut(), rotate(dir),
 *        setAutoOrbit(on), project(id) -> {x, y, visible}, onFrame(cb), invalidate(), scene, rig, orbit, picker }
 * Everything is released through the lifecycle.
 */
export async function createMotorStage({ canvas, lifecycle, machine, config, onHover = () => {}, onSelect = () => {}, createRenderer, env, THREE: given }) {
  const THREE = given ?? await loadThree();
  const scene = buildScene(THREE, { machine, config });
  const rig = createRig(THREE, { canvas, lifecycle, bounds: config.CAMERA.bounds, ...(createRenderer ? { createRenderer } : {}), ...(env ? { env } : {}) });
  rig.scene.add(scene.root);
  rig.trackFloor([...scene.parts.values()]);
  lifecycle.add(() => scene.dispose());

  const { pose, minDistance, maxDistance } = config.CAMERA;
  const orbit = createOrbitCamera(THREE, { rig, element: canvas, lifecycle, pose, minDistance, maxDistance, autoOrbit: false });
  const picker = createPartPicker(THREE, {
    rig, element: canvas, lifecycle, root: scene.root, pickables: () => scene.pickables, onHover: (id) => onHover(id), onSelect: (id) => onSelect(id),
  });

  let state = null;
  let framing = 1;
  const callbacks = new Set();
  const vector = new THREE.Vector3();

  rig.onFrame((dt, _time, { reduced }) => {
    if (!state) {
      return false;
    }
    const moving = scene.update(state, dt, { reduced });
    // The camera backs away a little as the model opens, and keeps the learner's own zoom.
    const wanted = 1 + scene.progress * config.CAMERA.framing;
    if (Math.abs(wanted - framing) > 1e-4) {
      orbit.zoomBy(wanted / framing);
      framing = wanted;
    }
    rig.settleFloor();
    callbacks.forEach((callback) => callback());
    return moving;
  });

  return {
    scene,
    rig,
    orbit,
    picker,
    setState(next) {
      state = next;
      rig.invalidate();
    },
    highlight(spec) {
      scene.highlight(spec);
      rig.invalidate();
    },
    setMarker(id) {
      scene.setMarker(id);
      rig.invalidate();
    },
    flyTo(id) {
      const point = scene.focusOf(id);
      if (point) {
        orbit.flyTo(point);
      }
    },
    resetCamera() {
      orbit.setPose({ ...pose, distance: pose.distance * framing });
    },
    zoomIn: () => orbit.zoomIn(),
    zoomOut: () => orbit.zoomOut(),
    rotate(direction) {
      orbit.rotateBy(direction * 0.25, 0);
    },
    setAutoOrbit: (on) => orbit.setAutoOrbit(on),
    /** Where a part is on the canvas, in pixels (for the name labels). */
    project(id) {
      const point = scene.focusOf(id);
      const { width, height } = rig.size;
      if (!point || !width || !height) {
        return { x: 0, y: 0, visible: false };
      }
      rig.camera.updateMatrixWorld();
      vector.set(point.x, point.y, point.z).project(rig.camera);
      const visible = vector.z < 1 && Math.abs(vector.x) <= 1 && Math.abs(vector.y) <= 1 && scene.parts.get(id).visible;
      return { x: (vector.x * 0.5 + 0.5) * width, y: (-vector.y * 0.5 + 0.5) * height, visible };
    },
    onFrame(callback) {
      callbacks.add(callback);
      return () => callbacks.delete(callback);
    },
    invalidate: () => rig.invalidate(),
  };
}
