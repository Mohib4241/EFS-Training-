import { createLayerSprings, stepLayerSprings } from '../Shared/Springs.js';
import { ghost } from '../Shared/Materials.js';
import * as DEFAULT_CONFIG from './Motor1PhaseConfig.js';
import { createKit } from './Motor1PhaseKit.js';
import { buildParts } from './Motor1PhaseParts.js';
import { calculateMotor } from './Motor1PhaseState.js';

const TAU = Math.PI * 2;
const PRIORITY = ['fault', 'next', 'select', 'hover']; // the strongest message wins when one part has several

/**
 * Builds the 3D teaching model with plain Three.js solids (no model files, no downloaded textures) and returns:
 *   root        the Group to add to a scene
 *   parts       Map  part id -> Group (every part id of the machine data is here)
 *   pickables   the meshes a pointer can hit; each has userData.part
 *   update(state, dt, {reduced}) -> boolean   moves the model to the state; true while it still moves
 *   highlight(ids | {select, hover, fault, next})   glow on parts; an array means "select"
 *   setOpening(percent)   jump to this opening at once (no spring)
 *   setMarker(id | null)  the amber concern marker over a part
 *   focusOf(id) -> {x, y, z} | null   where the part is now, for a camera fly-to
 *   progress            0..1 average opening of the layers
 *   tracker, dispose()  everything on the GPU is freed by dispose(); it is safe to call twice
 * It needs no WebGL, so it is tested in Node.
 */
export function buildScene(THREE, { machine, config = DEFAULT_CONFIG, createCanvas } = {}) {
  if (!THREE || !machine || !Array.isArray(machine.parts)) {
    throw new TypeError('buildScene needs THREE and a machine with parts');
  }
  const kit = createKit(THREE, { layers: config.PART_LAYERS });
  const { root, parts, tracker } = kit;
  const { plate, arms, field, marker } = buildParts(kit, { machine, config, createCanvas });
  machine.parts.filter((part) => part.id !== 'overview').forEach((part) => {
    if (!parts.has(part.id)) {
      throw new Error(`The 3D model has no part "${part.id}"`);
    }
  });

  // Where each part's middle is, so a camera can fly to it and the marker can sit over it.
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const size = new THREE.Vector3();
  const centre = new THREE.Vector3();
  const anchors = new Map();
  parts.forEach((group, id) => {
    box.setFromObject(group);
    box.getCenter(centre);
    box.getSize(size);
    anchors.set(id, { offset: centre.clone().sub(group.position), top: size.y / 2 });
  });
  tracker.track(root);

  const springs = createLayerSprings();
  const highlighted = new Map(); // id -> kind
  let kinds = { select: [], hover: [], fault: [], next: [] };
  let model = null;
  let modelInputs = null;
  const applied = { xray: null, hidden: '', startOpen: null };
  let markerId = null;
  let disposed = false;

  let lastHidden = [];

  function applyPose(hidden) {
    lastHidden = hidden;
    parts.forEach((group) => {
      const factor = springs[group.userData.layer].value;
      group.position.copy(group.userData.base).addScaledVector(group.userData.offset, factor);
      group.visible = !hidden.includes(group.userData.layer);
      if (group.userData.spread) {
        group.children.forEach((child) => { child.position.x = child.userData.homeX * (1 + factor); });
      }
    });
  }

  function paintMaterials(startOpen) {
    const { HIGHLIGHTS, COLORS } = config;
    kit.materialsOf.forEach((materials, id) => {
      const kind = highlighted.get(id);
      materials.forEach((material) => {
        if (kind) {
          material.emissive.set(HIGHLIGHTS[kind].color);
          material.emissiveIntensity = HIGHLIGHTS[kind].intensity;
        } else if (id === 'auxiliary' && startOpen) {
          material.emissive.set(COLORS.amber);
          material.emissiveIntensity = 0.35;
        } else {
          material.emissive.set('#000000');
          material.emissiveIntensity = 0;
        }
      });
    });
  }

  function highlight(spec) {
    const next = Array.isArray(spec) ? { select: spec } : { ...spec };
    kinds = { select: [], hover: [], fault: [], next: [], ...next };
    highlighted.clear();
    [...PRIORITY].reverse().forEach((kind) => {
      (kinds[kind] ?? []).forEach((id) => {
        if (parts.has(id)) {
          highlighted.set(id, kind);
        }
      });
    });
    paintMaterials(Boolean(applied.startOpen));
  }

  function placeMarker() {
    const group = markerId ? parts.get(markerId) : null;
    marker.visible = Boolean(group) && group.visible;
    if (group) {
      const anchor = anchors.get(markerId);
      marker.position.copy(group.position).add(anchor.offset);
      marker.position.y += anchor.top + 0.25;
    }
  }

  function update(state, dt = 0, { reduced = false } = {}) {
    if (disposed) {
      return false;
    }
    const hidden = state.hiddenLayers ?? [];
    let moving = stepLayerSprings(springs, state.opening / 100, dt, reduced);
    applyPose(hidden);

    if (state.inputs !== modelInputs) {
      modelInputs = state.inputs;
      model = calculateMotor(state.inputs);
    }
    if (applied.xray !== state.xray) {
      applied.xray = state.xray;
      config.SHELL_PARTS.forEach((id) => ghost(parts.get(id), state.xray, config.CUTAWAY_OPACITY));
      if (plate) {
        plate.visible = !state.xray;
      }
    }
    const startOpen = !model.canRun;
    if (applied.startOpen !== startOpen) {
      applied.startOpen = startOpen;
      paintMaterials(startOpen);
    }

    const turning = state.running && model.canRun && !reduced;
    if (turning && dt > 0) {
      const rate = (model.speed / 60) * TAU * config.SPIN.slow;
      kit.spinners.forEach(({ node, axis }) => { node.rotation[axis] += dt * rate; });
      field.rotation.x += (dt * (model.synchronous / 60) * TAU * config.SPIN.slow);
    }
    moving = moving || turning;
    field.visible = Boolean(state.field) || (state.xray && state.running);

    const lift = state.running ? 0.32 : 0.2;
    arms[0].position.y = -lift;
    arms[1].position.y = lift;
    arms[0].rotation.z = state.running ? -0.3 : 0;
    arms[1].rotation.z = state.running ? 0.3 : 0;
    placeMarker();
    return moving;
  }

  return {
    root,
    parts,
    pickables: kit.meshes,
    tracker,
    update,
    highlight,
    getHighlights: () => Object.fromEntries(highlighted),
    setOpening(percent) {
      const value = Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) / 100 : 0;
      springs.forEach((spring) => spring.reset(value));
      applyPose(lastHidden);
      placeMarker();
    },
    setMarker(id) {
      markerId = id && parts.has(id) ? id : null;
      placeMarker();
    },
    focusOf(id) {
      const group = parts.get(id);
      const anchor = anchors.get(id);
      if (!group) {
        return null;
      }
      return { x: group.position.x + anchor.offset.x, y: group.position.y + anchor.offset.y, z: group.position.z + anchor.offset.z };
    },
    get progress() {
      return springs.reduce((sum, spring) => sum + spring.value, 0) / springs.length;
    },
    get disposed() {
      return disposed;
    },
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      root.parent?.remove(root);
      tracker.disposeAll();
    },
  };
}
