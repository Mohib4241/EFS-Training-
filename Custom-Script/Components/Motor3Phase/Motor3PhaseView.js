import { el } from '../../Utils/DOMUtils.js';
import { createRig } from '../Shared/ThreeRig.js';
import { createOrbitCamera } from '../Shared/OrbitCamera.js';
import { createPartPicker } from '../Shared/PartPicker.js';
import { isPartVisible } from './Motor3PhaseState.js';

/**
 * The 3D view of the motor: the studio rig, the orbit camera, the part picker, the hover name card and the part labels.
 * It owns no learning state; the component tells it what to show and it reports hover and selection back.
 *
 *   const view = createView({ THREE, $stage, lifecycle, machine, config, scene, getState, rigOptions, onHover, onSelect })
 *   view.invalidate()   draw again          view.flyToPart(id)   move the camera to a part
 *   view.fit(opening)   keep the whole model in the picture (until the learner zooms by hand)
 *   view.zoomIn() zoomOut() resetCamera()   view.showLabels(bool)   view.camera / view.rig / view.picker
 */
export function createView({ THREE, $stage, lifecycle, machine, config, scene, getState, rigOptions = {}, onHover = () => {}, onSelect = () => {} }) {
  const { CAMERA, FIT } = config;
  const names = new Map(machine.parts.map((part) => [part.id, part]));
  const canvas = el('canvas', {
    class: 'm3p-canvas',
    'aria-label': `${machine.name}, 3D model. Drag to turn it, scroll or pinch to zoom. Arrow keys turn it, Up and Down open and close it.`,
  });
  const $card = el('div', { class: 'm3p-hover', hidden: true, 'aria-hidden': 'true' });
  const $labels = el('div', { class: 'm3p-labels', 'aria-hidden': 'true' });
  $stage.append(canvas, $labels, $card);
  lifecycle.add(() => {
    canvas.remove();
    $labels.remove();
    $card.remove();
  });

  const rig = createRig(THREE, { ...rigOptions, canvas: canvas.get(0), lifecycle });
  rig.scene.add(scene.root);
  rig.trackFloor([...scene.parts.values()]);

  const camera = createOrbitCamera(THREE, {
    rig,
    element: canvas.get(0),
    lifecycle,
    pose: CAMERA.pose,
    minDistance: CAMERA.minDistance,
    maxDistance: CAMERA.maxDistance,
    minElevation: CAMERA.minElevation,
    maxElevation: CAMERA.maxElevation,
    keyStep: CAMERA.keyStep,
    keyZoom: CAMERA.keyZoom,
  });

  const picker = createPartPicker(THREE, {
    rig,
    element: canvas.get(0),
    lifecycle,
    pickables: () => scene.pickables,
    root: scene.root,
    onHover: (id, info) => {
      showCard(id, info?.point);
      onHover(id);
    },
    onSelect: (id) => onSelect(id),
  });

  function showCard(id, point) {
    const part = id ? names.get(id) : null;
    if (!part || !point) {
      $card.prop('hidden', true);
      return;
    }
    $card.empty().append(el('strong', {}, part.name), el('span', {}, part.group ?? ''));
    $card.css({ transform: `translate(${Math.round(point.x + 14)}px, ${Math.round(point.y + 14)}px)` }).prop('hidden', false);
  }

  // ---- name labels (a switch the learner can turn on) ----
  const labelNodes = new Map();
  machine.parts.forEach((part) => {
    const $label = el('span', { class: 'm3p-label', hidden: true }, part.name);
    labelNodes.set(part.id, $label);
    $labels.append($label);
  });
  const point = new THREE.Vector3();
  let labelsOn = false;

  function placeLabels() {
    const state = getState();
    const { width, height } = rig.size;
    labelNodes.forEach(($label, id) => {
      const anchor = labelsOn && isPartVisible(state, id) ? scene.anchorOf(id) : null;
      if (!anchor) {
        $label.prop('hidden', true);
        return;
      }
      point.set(anchor.x, anchor.y, anchor.z).project(rig.camera);
      const inFront = point.z < 1 && Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1;
      $label.prop('hidden', !inFront);
      if (inFront) {
        $label.css({ transform: `translate(${Math.round((point.x * 0.5 + 0.5) * width)}px, ${Math.round((-point.y * 0.5 + 0.5) * height)}px)` });
      }
    });
  }

  // ---- framing: back away as the model opens, until the learner zooms by hand ----
  let zoomedByHand = false;
  let fitted = { opening: 0, width: 0, height: 0 };
  const framing = (opening) => {
    const f = Math.min(1, Math.max(0, opening / 100));
    const mix = (a, b) => a + (b - a) * f;
    const half = Math.tan((rig.camera.fov * Math.PI) / 360);
    const aspect = rig.camera.aspect || 1.6;
    const distance = Math.max(mix(FIT.assembled.x, FIT.exploded.x) / (2 * half * aspect), mix(FIT.assembled.y, FIT.exploded.y) / (2 * half)) * FIT.margin;
    return { distance: Math.min(CAMERA.maxDistance, Math.max(CAMERA.pose.distance, distance)), target: [CAMERA.pose.target[0], mix(...FIT.targetY), CAMERA.pose.target[2]] };
  };
  function fit(opening) {
    const { width, height } = rig.size;
    fitted = { opening, width, height };
    if (!zoomedByHand) {
      const { distance, target } = framing(opening);
      camera.flyTo(target, distance, { duration: FIT.seconds });
    }
  }
  const byHand = () => {
    zoomedByHand = true;
  };
  lifecycle.listen(canvas.get(0), 'wheel', byHand, { passive: true });
  lifecycle.listen(canvas.get(0), 'pointerdown', () => {
    if (camera.pointerCount > 0) {
      byHand(); // a second finger is a pinch
    }
  });
  lifecycle.listen(canvas.get(0), 'keydown', (event) => {
    if (['+', '=', '-', '_'].includes(event.key)) {
      byHand();
    }
  });

  rig.onFrame((dt, _time, { reduced }) => {
    const { width, height } = rig.size;
    if (width !== fitted.width || height !== fitted.height) {
      fit(fitted.opening); // the stage changed shape (the panels opened or closed)
    }
    const moving = scene.update(getState(), dt, { snap: reduced, still: reduced });
    rig.settleFloor();
    placeLabels();
    return moving;
  });

  return {
    rig,
    camera,
    picker,
    canvas,
    invalidate: () => rig.invalidate(),
    fit,
    zoomIn() {
      byHand();
      camera.zoomIn();
    },
    zoomOut() {
      byHand();
      camera.zoomOut();
    },
    resetCamera() {
      zoomedByHand = false;
      const { distance, target } = framing(fitted.opening);
      camera.setPose({ ...CAMERA.pose, distance, target });
    },
    showLabels(on) {
      labelsOn = Boolean(on);
      if (!labelsOn) {
        labelNodes.forEach(($label) => $label.prop('hidden', true));
      }
      rig.invalidate();
    },
    flyToPart(id) {
      const center = scene.centerOf(id);
      if (center) {
        camera.flyTo(center, CAMERA.flyDistance, { duration: CAMERA.flySeconds });
      }
    },
  };
}
