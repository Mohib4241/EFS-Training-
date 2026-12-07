import { el } from '../../Utils/DOMUtils.js';
import { createOrbitCamera } from '../Shared/OrbitCamera.js';
import { createPartPicker } from '../Shared/PartPicker.js';
import { createRig } from '../Shared/ThreeRig.js';
import { placeTip } from '../Shared/Tooltip.js';
import { CAMERA, SHORTCUT_STEP } from './Junior103Config.js';
import { layoutLabels } from './Junior103Labels.js';
import { buildScene } from './Junior103Scene.js';

/**
 * Everything that needs the GPU, wired together: the shared rig (renderer, lights, frame loop), the model, the orbit camera, the part picker,
 * the hover card and the name labels. The page gives it callbacks and reads the state through getState().
 *
 * createView(THREE, { canvas, $stage, lifecycle, machine, getState, options, onHover(id, info), onSelect(id, info), onSweep(sweep), onOpening(value) })
 *  -> { rig, scene, orbit, picker, applyState(state), flyToPart(id), floorView(), frameOpening(opening) }
 */
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export function createView(THREE, {
  canvas, $stage, lifecycle, machine, getState, options = {}, onHover = () => {}, onSelect = () => {}, onSweep = () => {}, onOpening = () => {},
}) {
  // ArrowUp / ArrowDown open and close the machine, also while the canvas has focus (Shift + arrows still tilt the camera).
  // This listener is added before the orbit camera's, so it sees the key first.
  lifecycle.listen(canvas, 'keydown', (event) => {
    if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      event.stopImmediatePropagation();
      onOpening(clamp(getState().opening + (event.key === 'ArrowUp' ? SHORTCUT_STEP : -SHORTCUT_STEP), 0, 100));
    }
  });

  const rig = createRig(THREE, {
    canvas, lifecycle, createRenderer: options.createRenderer, env: options.env, bounds: { l: -5, r: 5, t: 6, b: -4 },
  });
  const scene = buildScene(THREE, { machine });
  rig.scene.add(scene.root);
  lifecycle.add(() => scene.dispose());
  rig.trackFloor(['base', 'wheels', 'tank'].map((id) => scene.parts.get(id)));

  const orbit = createOrbitCamera(THREE, {
    rig, element: canvas, lifecycle, pose: CAMERA.pose, autoSpeed: CAMERA.autoSpeed, ...CAMERA.limits,
  });
  const picker = createPartPicker(THREE, {
    rig,
    element: canvas,
    lifecycle,
    pickables: [...scene.parts.values()],
    root: scene.root,
    onHover: (id, info) => {
      scene.setHover(id);
      showCard(id, info);
      onHover(id);
    },
    onSelect: (id, info) => onSelect(id, info),
  });

  // ---- hover card: the part's name and what it is for, next to the pointer ----
  const info = new Map(machine.parts.map((part) => [part.id, part]));
  const $card = el('div', { class: 'j103-hovercard', role: 'status', hidden: true });
  const $cardName = el('strong');
  const $cardAbout = el('span');
  $card.append($cardName, $cardAbout);
  $stage.append($card);
  lifecycle.add(() => $card.remove());
  function showCard(id, hover) {
    const part = info.get(id);
    if (!part || !hover?.point) {
      $card.prop('hidden', true);
      return;
    }
    $cardName.text(part.name);
    $cardAbout.text(part.title ?? '');
    $card.prop('hidden', false);
    const bounds = { left: 0, top: 0, right: $stage.width() || 0, bottom: $stage.height() || 0 };
    const { x, y } = hover.point;
    const spot = placeTip({ left: x, right: x, top: y, bottom: y, width: 0, height: 0 }, { width: $card.outerWidth() || 0, height: $card.outerHeight() || 0 }, bounds, 14);
    $card.css({ left: `${Math.round(spot.left)}px`, top: `${Math.round(spot.top)}px` });
  }

  // ---- name labels (screen-space chips; the parts list is the accessible way to read the names) ----
  const $labels = el('div', { class: 'j103-labels', 'aria-hidden': 'true' });
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const leaders = document.createElementNS(SVG_NS, 'svg');
  leaders.setAttribute('class', 'j103-leaders');
  $labels.append(leaders);
  $stage.append($labels);
  lifecycle.add(() => $labels.remove());
  const point = new THREE.Vector3();
  let labelsOn = false;
  function updateLabels(state) {
    const ids = state.labels ? [...scene.parts.keys()] : state.selected ? [state.selected] : [];
    if (ids.length === 0) {
      if (labelsOn) {
        $labels.children('.j103-label').remove();
        leaders.replaceChildren();
        labelsOn = false;
      }
      return;
    }
    labelsOn = true;
    const { width, height } = rig.size;
    const items = [];
    ids.forEach((id) => {
      if (!scene.labelPoint(id, point)) {
        return;
      }
      point.project(rig.camera);
      if (point.z < 1) {
        items.push({ id, name: info.get(id)?.name ?? id, x: (point.x * 0.5 + 0.5) * width, y: (-point.y * 0.5 + 0.5) * height });
      }
    });
    const placed = layoutLabels(items, { width, height });
    const $chips = $labels.children('.j103-label');
    placed.forEach((label, index) => {
      let $chip = $chips.eq(index);
      if ($chip.length === 0) {
        $chip = el('span', { class: 'j103-label' });
        $labels.append($chip);
      }
      $chip.text(label.name).toggleClass('is-selected', label.id === state.selected).css({ left: `${label.left}px`, top: `${label.top}px` });
    });
    $chips.slice(placed.length).remove();
    leaders.replaceChildren(...placed.map((label) => {
      const line = document.createElementNS(SVG_NS, 'line');
      line.setAttribute('class', 'j103-leader');
      line.setAttribute('x1', String(label.lineX));
      line.setAttribute('y1', String(label.lineY));
      line.setAttribute('x2', String(Math.round(label.anchorX)));
      line.setAttribute('y2', String(Math.round(label.anchorY)));
      return line;
    }));
  }

  // ---- framing: as the machine opens the camera pulls back a little and lifts, so lifted parts stay in view ----
  let framing = { zoom: 1, lift: 0 };
  function frameOpening(opening) {
    const progress = clamp(opening, 0, 100) / 100;
    const next = { zoom: 1 + CAMERA.framing.zoom * progress, lift: CAMERA.framing.lift * progress };
    if (next.zoom === framing.zoom && next.lift === framing.lift) {
      return;
    }
    const pose = orbit.getPose();
    orbit.flyTo([pose.target[0], pose.target[1] + next.lift - framing.lift, pose.target[2]], (pose.distance * next.zoom) / framing.zoom);
    framing = next;
  }

  rig.onFrame((dt, _time, { reduced }) => {
    const state = getState();
    const moving = scene.update(state, dt, { reduced });
    const sweep = scene.takeSweep();
    if (sweep) {
      onSweep(sweep);
    }
    updateLabels(getState());
    return moving;
  });
  lifecycle.add(orbit.onChange(() => updateLabels(getState())));

  return {
    rig,
    scene,
    orbit,
    picker,
    frameOpening,
    resetFraming() {
      framing = { zoom: 1, lift: 0 };
    },
    /** Slide the camera to look at a part (where it will be once the slider settles). */
    flyToPart(id) {
      const focus = scene.focusPoint(id, getState().opening);
      if (focus) {
        orbit.flyTo(focus.point, clamp(2.4 + focus.radius * 2.2, CAMERA.limits.minDistance, CAMERA.limits.maxDistance));
      }
    },
    floorView() {
      orbit.flyTo(CAMERA.floorPoint, CAMERA.floorDistance);
    },
    applyState(state) {
      scene.setSelected(state.selected);
      orbit.setAutoOrbit(state.autoTurn || state.opening > 35);
      frameOpening(state.opening);
      $labels.toggleClass('is-all', state.labels);
      rig.invalidate();
    },
    $card,
  };
}
