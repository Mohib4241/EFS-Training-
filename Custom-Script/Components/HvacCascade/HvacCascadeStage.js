import { el } from '../../Utils/DOMUtils.js';
import { loadThree } from '../Shared/ThreeLoader.js';
import { createRig } from '../Shared/ThreeRig.js';
import { createOrbitCamera } from '../Shared/OrbitCamera.js';
import { createPartPicker } from '../Shared/PartPicker.js';
import * as DEFAULT_CONFIG from './HvacCascadeConfig.js';
import { buildScene } from './HvacCascadeScene.js';
import { createLabels } from './HvacCascadeLabels.js';

const ZOOM_STEP = 1.2;

/**
 * Puts the cascade scene on a canvas: renderer rig, orbit camera (drag, wheel, pinch, keys), part picker (hover and click),
 * component labels and the camera actions. The page keeps the state; the stage only draws it.
 *
 *   const stage = await createCascadeStage({ $stage, machine, lifecycle, onSelect(id), onHover(id, info) });
 *   stage.setState(state)       draw this state (call on every change)
 *   stage.highlight(ids)        amber marks on these parts
 *   stage.zoomIn() zoomOut() resetCamera() focusPart(id)
 *   stage.canvas  stage.scene  stage.rig  stage.orbit  stage.picker
 * Everything started here is registered on `lifecycle`. THREE, rigOptions and createCanvas can be injected for tests (fake renderer, no WebGL).
 */
export async function createCascadeStage({
  $stage, machine, lifecycle, config = DEFAULT_CONFIG, onSelect = () => {}, onHover = () => {}, THREE = null, rigOptions = {}, createCanvas = null,
}) {
  const three = THREE ?? await loadThree();
  const { CAMERA } = config;
  const canvas = el('canvas', {
    class: 'cc-canvas',
    'aria-label': `${machine.name}, 3D model. Drag to turn it, scroll or pinch to zoom, arrow keys turn, plus and minus zoom, 0 resets the view.`,
  });
  $stage.append(canvas);
  lifecycle.add(() => canvas.remove());

  const rig = createRig(three, {
    canvas: canvas.get(0), lifecycle, bounds: config.SHADOW_BOUNDS, ...rigOptions,
  });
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
    // The camera stands back as the plant opens, so the pieces stay in view.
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
