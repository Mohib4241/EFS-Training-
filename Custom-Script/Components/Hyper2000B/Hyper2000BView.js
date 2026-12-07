import { loadThree } from '../Shared/ThreeLoader.js';
import { createRig } from '../Shared/ThreeRig.js';
import { createOrbitCamera } from '../Shared/OrbitCamera.js';
import { createPartPicker } from '../Shared/PartPicker.js';
import { CAMERA, HIDDEN_PARTS } from './Hyper2000BConfig.js';
import { createLabels } from './Hyper2000BLabels.js';

/**
 * Wires the 3D side of the page: the shared rig, the orbit camera, the part picker, the scene and the labels.
 * It owns no learner state. The page gives it the latest state with render(state) and hears about the pointer through callbacks.
 *
 *   const view = await createView({ canvas, $stage, lifecycle, machine, onHover, onSelect, onKey, rigOptions?, sceneOptions? });
 *   view.render(state)  view.highlight(ids)  view.setHover(id)  view.setSelected(id)  view.flyTo(id)  view.zoomIn()  view.zoomOut()  view.resetCamera()
 *   view.setAutoOrbit(bool)
 * Everything it starts is registered on `lifecycle`, so destroying that lifecycle frees the renderer, the scene and every listener.
 */
export async function createView({
  canvas, $stage, lifecycle, machine, onHover = () => {}, onSelect = () => {}, onKey = () => false, rigOptions = {}, sceneOptions = {},
}) {
  const THREE = await loadThree();
  const { buildScene } = await import('./Hyper2000BScene.js');
  if (lifecycle.destroyed) {
    return null;
  }

  const rig = createRig(THREE, { canvas, lifecycle, bounds: { l: -7, r: 7, t: 7, b: -5 }, ...rigOptions });
  const scene = buildScene(THREE, { machine, ...sceneOptions });
  rig.scene.add(scene.root);
  lifecycle.add(() => scene.dispose());
  rig.trackFloor(scene.pickables);

  // The page keys (Up/Down open and close, Home, End, 0) go to the page first, so the orbit camera does not take them.
  const PAGE_KEYS = new Set(['ArrowUp', 'ArrowDown', 'Home', 'End', '0']);
  lifecycle.listen(canvas, 'keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || !PAGE_KEYS.has(event.key)) {
      return;
    }
    if (onKey(event.key) !== false) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  });
  const orbit = createOrbitCamera(THREE, {
    rig, element: canvas, lifecycle, pose: CAMERA.pose, minDistance: CAMERA.minDistance, maxDistance: CAMERA.maxDistance, minElevation: CAMERA.minElevation, maxElevation: CAMERA.maxElevation,
  });

  const picker = createPartPicker(THREE, {
    rig,
    element: canvas,
    lifecycle,
    pickables: () => scene.pickables,
    root: scene.root,
    onHover: (id, info) => {
      scene.setHover(id);
      onHover(id, info);
    },
    onSelect: (id) => onSelect(id),
  });

  let current = null;
  let applied = 1;
  let last = { x: 0, z: 0 };
  const point = new THREE.Vector3();

  const size = () => ({ width: canvas.clientWidth, height: canvas.clientHeight });
  const labels = createLabels({
    $host: $stage,
    lifecycle,
    machine,
    size,
    project(id) {
      const { width, height } = size();
      if (!current || !scene.isVisible(id) || (HIDDEN_PARTS.includes(id) && scene.opening() < 0.15 && !current.seeInside)) {
        return null;
      }
      scene.centreOf(id, point).project(rig.camera);
      return point.z >= 1 ? null : { x: (point.x * 0.5 + 0.5) * width, y: (-point.y * 0.5 + 0.5) * height };
    },
  });

  // A tall, narrow stage sees less to the sides: stand back so the whole machine fits.
  const standBack = () => {
    const { aspect } = rig.camera;
    return aspect < CAMERA.wideAspect ? Math.min(CAMERA.maxStandBack, CAMERA.wideAspect / aspect) : 1;
  };

  lifecycle.add(rig.onFrame((dt, _time, { reduced }) => {
    if (!current) {
      return false;
    }
    let moving = scene.update(current, dt, { reduced });
    const framing = scene.framing() * standBack();
    if (Math.abs(framing / applied - 1) > 1e-4) {
      orbit.zoomBy(framing / applied);
      applied = framing;
      moving = true;
    }
    const pose = scene.pose();
    if (Math.abs(pose.x - last.x) > 1e-4 || Math.abs(pose.z - last.z) > 1e-4) {
      last = { x: pose.x, z: pose.z };
      rig.moveContact(pose.x, pose.z);
    }
    const order = [current.selected, ...(current.fault ? machine.faults.find((fault) => fault.id === current.fault)?.parts ?? [] : []), ...machine.parts.map((part) => part.id)].filter(Boolean);
    labels.update([...new Set(order)]);
    return moving;
  }));
  lifecycle.add(rig.onPausedChange((paused) => {
    if (paused) {
      picker.clearHover();
    }
  }));

  const resetCamera = () => orbit.setPose({ ...CAMERA.pose, distance: CAMERA.pose.distance * applied });

  return {
    rig,
    scene,
    orbit,
    picker,
    render(state) {
      current = state;
      labels.setEnabled(state.labels);
      orbit.setAutoOrbit(state.autoOrbit);
      rig.invalidate();
    },
    highlight(ids) {
      scene.highlight(ids);
      rig.invalidate();
    },
    setHover(id) {
      scene.setHover(id);
      rig.invalidate();
    },
    setSelected(id) {
      scene.setSelected(id);
      rig.invalidate();
    },
    /** Glide the camera to a part, as it will be once the slider settles. */
    flyTo(id) {
      const target = scene.settledCentre(id, current?.opening ?? 0);
      if (!target) {
        return;
      }
      const distance = CAMERA.flyDistance.min + scene.radiusOf(id) * CAMERA.flyDistance.perRadius;
      orbit.flyTo(target, Math.min(CAMERA.maxDistance, Math.max(CAMERA.minDistance, distance)) * applied);
    },
    zoomIn: () => orbit.zoomIn(),
    zoomOut: () => orbit.zoomOut(),
    resetCamera,
    setAutoOrbit: (on) => orbit.setAutoOrbit(on),
  };
}
