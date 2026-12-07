import { el } from '../../Utils/DOMUtils.js';
import { loadThree } from './ThreeLoader.js';
import { createRig } from './ThreeRig.js';
import { createOrbitCamera } from './OrbitCamera.js';
import { createPartPicker } from './PartPicker.js';

const ZOOM_STEP = 1.2;

/**
 * The 3D stage every orbit-and-pick machine page needs: renderer rig, orbit camera (drag, wheel, pinch, keys), part picker
 * (hover and click), part-name labels and the camera actions. The machine supplies what is its own: its scene builder, its
 * labels, its camera numbers and its CSS class prefix. The page keeps the state; the stage only draws it.
 *
 *   const stage = await createMachineStage({ $stage, machine, lifecycle, config, buildScene, createLabels, classPrefix, onSelect, onHover });
 *   stage.setState(state)  stage.highlight(ids)  stage.zoomIn() zoomOut() resetCamera() focusPart(id)
 *   stage.canvas  stage.scene  stage.rig  stage.orbit  stage.picker  stage.labels
 * `config.CAMERA` holds pose, minDistance, maxDistance, minElevation, maxElevation, explodeFraming, focusDistance.
 * THREE, rigOptions and createCanvas can be injected for tests (fake renderer, no WebGL). Everything started is on `lifecycle`.
 */
export async function createMachineStage({
  $stage, machine, lifecycle, config, buildScene, createLabels, classPrefix, onSelect = () => {}, onHover = () => {},
  THREE = null, rigOptions = {}, createCanvas = null,
}) {
  const three = THREE ?? await loadThree();
  const { CAMERA } = config;
  const canvas = el('canvas', {
    class: `${classPrefix}-canvas`,
    'aria-label': `${machine.name}, 3D model. Drag to turn it, scroll or pinch to zoom, arrow keys turn, plus and minus zoom, 0 resets the view.`,
  });
  $stage.append(canvas);
  lifecycle.add(() => canvas.remove());

  const rig = createRig(three, { canvas: canvas.get(0), lifecycle, ...rigOptions });
  const orbit = createOrbitCamera(three, {
    rig,
    element: canvas.get(0),
    lifecycle,
    pose: { ...CAMERA.pose, target: [...CAMERA.pose.target] },
    minDistance: CAMERA.minDistance,
    maxDistance: CAMERA.maxDistance,
    minElevation: CAMERA.minElevation,
    maxElevation: CAMERA.maxElevation,
    autoOrbit: false,
  });
  const scene = buildScene(three, { machine, config, createCanvas: createCanvas ?? (() => canvas.get(0).ownerDocument.createElement('canvas')) });
  rig.scene.add(scene.root);
  lifecycle.add(() => scene.dispose());
  rig.trackFloor([...scene.parts.values()]);

  let state = null;
  let framing = 1;
  const labels = createLabels({ $stage, THREE: three, scene, camera: rig.camera, machine, lifecycle });
  const picker = createPartPicker(three, {
    rig,
    element: canvas.get(0),
    lifecycle,
    pickables: () => scene.pickables,
    root: scene.root,
    onHover: (id, info) => onHover(id, info),
    onSelect: (id) => onSelect(id),
  });

  lifecycle.add(rig.onFrame((dt, time, { reduced }) => {
    if (!state) {
      return false;
    }
    const moving = scene.update(state, dt, { reduced, time });
    // The camera stands back as the machine opens, so the pieces stay in view.
    const wanted = 1 + scene.opening * CAMERA.explodeFraming;
    if (Math.abs(wanted - framing) > 0.0005) {
      orbit.zoomBy(wanted / framing);
      framing = wanted;
    }
    labels.update(state, rig.size);
    return moving;
  }));

  return {
    canvas,
    rig,
    scene,
    orbit,
    picker,
    labels,
    setState(next) {
      state = next;
      rig.invalidate();
    },
    highlight(ids) {
      scene.highlight(ids);
      rig.invalidate();
    },
    zoomIn() {
      orbit.zoomBy(1 / ZOOM_STEP);
    },
    zoomOut() {
      orbit.zoomBy(ZOOM_STEP);
    },
    resetCamera() {
      framing = 1 + scene.opening * CAMERA.explodeFraming;
      orbit.setPose({ ...CAMERA.pose, target: [...CAMERA.pose.target], distance: CAMERA.pose.distance * framing });
    },
    focusPart(id) {
      const spot = scene.settledCenter(id, state?.opening ?? 0);
      if (!spot) {
        return false;
      }
      const distance = Math.min(CAMERA.maxDistance, Math.max(CAMERA.minDistance, CAMERA.focusDistance + scene.radiusOf(id) * 2.2));
      orbit.flyTo(spot, distance);
      return true;
    },
  };
}
