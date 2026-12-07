import ResourceTracker from '../Shared/ResourceTracker.js';
import { createLayerSprings, stepLayerSprings } from '../Shared/Springs.js';
import { ghost } from '../Shared/Materials.js';
import * as DEFAULT_CONFIG from './Motor3PhaseConfig.js';
import { calculateMotor } from './Motor3PhaseState.js';
import { createKit } from './Motor3PhaseKit.js';
import { buildParts } from './Motor3PhaseParts.js';

/**
 * buildScene(THREE, { machine, config, createCanvas? }) -> { root, parts, pickables, update, highlight, setOpening, centerOf,
 *   anchorOf, angles, dispose }
 * Pure construction: it needs the THREE module, not a renderer or a page, so it runs in Node.
 *   parts      Map of part id -> Object3D (every id of machine.parts has one)
 *   update(state, dt, { snap, still })  move everything to match the state; returns true while something is still moving.
 *              snap jumps the teardown to its end (reduced motion, tests); still stops the turning (reduced motion).
 *   highlight(ids, tone)  tone is 'select' | 'hover' | 'fault' | 'next'. Each tone keeps its own list of part ids.
 *   centerOf(id) / anchorOf(id)  world points ({x,y,z}) of a part's middle and of its label
 *   dispose()  frees every geometry, material and texture the scene made (once)
 */
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export function buildScene(THREE, { machine, config = DEFAULT_CONFIG, createCanvas } = {}) {
  if (!machine?.parts) {
    throw new TypeError('buildScene needs the machine data');
  }
  const { COLORS, HIGHLIGHT, MOTION, CUTAWAY_PARTS, CUTAWAY_OPACITY, OPENING, END_SHIELD_SPREAD } = config;
  const tracker = new ResourceTracker();
  const kit = createKit(THREE, config);
  const extras = buildParts(THREE, kit, { machine, config, createCanvas });
  const { root, groups: parts, pickables } = kit;
  machine.parts.forEach((part) => {
    if (!parts.has(part.id)) {
      throw new Error(`The scene has no model for part "${part.id}"`);
    }
  });
  tracker.track(root);

  const glowing = new Map(); // part id -> its materials that can glow
  parts.forEach((node, id) => {
    const set = new Set();
    node.traverse((object) => {
      if (object.isMesh && object.material?.emissive) {
        set.add(object.material);
      }
    });
    glowing.set(id, set);
  });

  const springs = createLayerSprings();
  const tones = Object.fromEntries(HIGHLIGHT.priority.map((tone) => [tone, new Set()]));
  const angles = { field: 0, rotor: 0 };
  const seen = { cutaway: null, poles: null, lamp: null, hidden: '' };
  let opening = OPENING.assembled;

  function setOpening(value) {
    if (Number.isFinite(value)) {
      opening = clamp(value, OPENING.min, OPENING.max);
    }
    return opening;
  }

  function place() {
    parts.forEach((node) => {
      const { base, offset, layer } = node.userData;
      const amount = springs[layer].value;
      node.position.set(base.x + offset.x * amount, base.y + offset.y * amount, base.z + offset.z * amount);
    });
    const spread = springs[0].value * END_SHIELD_SPREAD;
    extras.endShields.forEach((half) => half.position.setX(half.userData.homeX + Math.sign(half.userData.homeX) * spread));
  }

  function showPoles(count) {
    extras.poles.forEach((node, n) => {
      node.visible = n < count;
      if (n < count) {
        const angle = (n / count) * Math.PI * 2;
        node.position.set(0, Math.sin(angle) * 0.445, Math.cos(angle) * 0.445);
        node.rotation.set(Math.PI / 2 - angle, 0, 0);
      }
    });
  }

  function paintStatus(state) {
    const key = `${state.connected}|${state.running}`;
    if (key === seen.lamp) {
      return;
    }
    seen.lamp = key;
    extras.lamp.material.color.set(state.running ? COLORS.lampOn : state.connected ? COLORS.lampReady : COLORS.lampOff);
    extras.leads.forEach((lead) => lead.mesh.material.color.set(state.connected ? lead.color : COLORS.idle));
  }

  function paintGlow() {
    parts.forEach((_node, id) => {
      const tone = HIGHLIGHT.priority.find((name) => tones[name].has(id));
      glowing.get(id).forEach((material) => {
        if (tone) {
          material.emissive.set(HIGHLIGHT[tone].color);
          material.emissiveIntensity = HIGHLIGHT[tone].intensity;
        } else {
          material.emissive.set('#000000');
          material.emissiveIntensity = 0;
        }
      });
    });
  }

  function highlight(ids, tone = 'select') {
    if (!tones[tone]) {
      throw new RangeError(`Unknown highlight "${tone}"`);
    }
    const list = ids === null || ids === undefined ? [] : typeof ids === 'string' ? [ids] : [...ids];
    tones[tone] = new Set(list.filter((id) => parts.has(id)));
    paintGlow();
  }

  function update(state, dt = 0, { snap = false, still = false } = {}) {
    setOpening(state.opening);
    const calc = calculateMotor(state.inputs);
    const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const moving = stepLayerSprings(springs, opening / 100, step, snap);
    place();

    const hidden = state.hiddenLayers.join();
    if (hidden !== seen.hidden) {
      seen.hidden = hidden;
      parts.forEach((node) => {
        node.visible = !state.hiddenLayers.includes(node.userData.layer);
      });
    }
    if (seen.cutaway !== state.cutaway) {
      seen.cutaway = state.cutaway;
      CUTAWAY_PARTS.forEach((id) => ghost(parts.get(id), state.cutaway, CUTAWAY_OPACITY));
      extras.plate.visible = !state.cutaway; // the lettered plate is not a lit material, so it would float in the cutaway
    }
    if (seen.poles !== state.inputs.poles) {
      seen.poles = state.inputs.poles;
      showPoles(Math.min(state.inputs.poles, MOTION.poleSlots));
    }
    paintStatus(state);

    const turning = state.running && calc.canRun;
    extras.field.visible = turning;
    if (turning && !still) {
      angles.field += calc.fieldRate * step;
      angles.rotor += calc.rotorRate * step;
    }
    extras.field.rotation.x = angles.field;
    kit.turning.forEach((node) => {
      node.rotation.x = angles.rotor;
    });
    return moving || (turning && !still);
  }

  function centerOf(id) {
    const node = parts.get(id);
    if (!node) {
      return null;
    }
    root.updateMatrixWorld(true);
    const center = new THREE.Box3().setFromObject(node).getCenter(new THREE.Vector3());
    return { x: center.x, y: center.y, z: center.z };
  }

  function anchorOf(id) {
    const node = parts.get(id);
    const local = config.LABEL_ANCHORS[id];
    if (!node || !local) {
      return null;
    }
    root.updateMatrixWorld(true);
    const point = node.localToWorld(new THREE.Vector3(...local));
    return { x: point.x, y: point.y, z: point.z };
  }

  function dispose() {
    root.removeFromParent();
    tracker.disposeAll();
  }

  update({
    opening: 0, hiddenLayers: [], cutaway: false, running: false, connected: false, inputs: machine.inputs ? Object.fromEntries(machine.inputs.map((input) => [input.key, input.value])) : {},
  }, 0, { snap: true });

  return { root, parts, pickables, tracker, update, highlight, setOpening, centerOf, anchorOf, angles, dispose };
}
