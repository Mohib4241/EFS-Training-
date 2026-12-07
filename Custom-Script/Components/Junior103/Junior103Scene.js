import ResourceTracker from '../Shared/ResourceTracker.js';
import { createLayerSprings, createSpring, stepLayerSprings, waveFactor } from '../Shared/Springs.js';
import { ghost } from '../Shared/Materials.js';
import {
  COLOURS, DUST, PART_IDS, SHELL_LAYER, SHELL_PARTS, SPIN, TOOL,
} from './Junior103Config.js';
import { buildAirPath } from './Junior103AirPath.js';
import { buildBody } from './Junior103Body.js';
import { buildEffects } from './Junior103Effects.js';
import { createKit } from './Junior103Kit.js';
import { buildPower } from './Junior103Power.js';
import { canPick, collected, condition } from './Junior103State.js';

/**
 * The 3D teaching model of the Junior 103, built from boxes, cylinders, lathes and tubes (no model files, no downloaded textures).
 * buildScene(THREE, { machine, config?, tracker? }) needs no WebGL, so it runs in Node tests.
 *
 * Returns { root, parts, update(state, dt, {reduced}), highlight(ids), setHover(id), setOpening(v), takeSweep(), focusPoint(id, opening),
 *           labelPoint(id), isShown(id), highlighted, dispose() }
 *  - parts: Map part id -> Group. Every id in the machine data has one.
 *  - update paints a state into the scene and returns true while something is still moving.
 */
const WARM_DUST = '#a88f6c';
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export function buildScene(THREE, { machine, config = {}, tracker = new ResourceTracker() } = {}) {
  const tool = { ...TOOL, ...(config.tool ?? {}) };
  const spin = { ...SPIN, ...(config.spin ?? {}) };
  const dustCount = config.dust?.count ?? DUST.count;
  const root = new THREE.Group();
  root.name = 'junior-103';
  const kit = createKit(THREE, root);
  const body = buildBody(kit);
  const air = buildAirPath(kit);
  const power = buildPower(kit);
  const fx = buildEffects(THREE, root, air, air.hosePoint(0.55));
  const parts = kit.groups;
  tracker.track(root);
  fx.textures.forEach((texture) => tracker.track(texture));
  (machine?.parts ?? []).filter((item) => item.id !== 'overview' && !parts.has(item.id)).forEach((item) => {
    console.warn(`Junior 103 scene has no part "${item.id}"`);
  });

  // ---- where each part's label points: the middle of its box at rest, relative to the part's own position ----
  const anchors = new Map();
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  parts.forEach((group, id) => {
    box.setFromObject(group);
    anchors.set(id, box.getCenter(new THREE.Vector3()).sub(group.position));
  });
  const radii = new Map();
  parts.forEach((group, id) => radii.set(id, box.setFromObject(group).getSize(new THREE.Vector3()).length() / 2));
  const clipsX = new Map();
  ['clips', 'wheels'].forEach((id) => parts.get(id).children.forEach((child) => clipsX.set(child, child.position.x)));

  // ---- animation state ----
  const springs = createLayerSprings();
  const plugSpring = createSpring({ stiffness: 130, damping: 0.8 });
  let time = 0;
  let strokeClock = 0;
  let offset = 0;
  let manualOffset = null;
  let singlePass = false;
  let passProgress = 0;
  let lastPasses = 0;
  let previousNozzle = null;
  let pendingSweep = null;
  let lastDust = null;
  let lastCollected = 0;
  let suckUntil = -1;
  let bagFill = 0;
  let shellApplied = null;
  let layersApplied = '';
  let clothApplied = null;
  let hovered = null;
  let selected = null;
  let related = new Set();
  let paintKey = '';

  // ---- highlighting ----
  const emissive = new Map();
  const meshesOf = (id) => {
    if (!emissive.has(id)) {
      const list = [];
      parts.get(id).traverse((node) => {
        if (node.isMesh && node.material?.emissive) {
          list.push(node);
        }
      });
      emissive.set(id, list);
    }
    return emissive.get(id);
  };
  function paint(reduced) {
    const pulsing = related.size > 0 && !reduced;
    const key = `${selected}|${hovered}|${[...related]}`;
    if (!pulsing && key === paintKey) {
      return false;
    }
    paintKey = key;
    const wave = 0.5 + 0.5 * Math.sin(time * 4.2);
    parts.forEach((_group, id) => {
      const fault = related.has(id);
      const hover = id === hovered;
      const pick = id === selected;
      const colour = fault ? COLOURS.fault : hover ? COLOURS.hover : pick ? COLOURS.selected : 0;
      const intensity = fault ? 0.3 + 0.55 * (pulsing ? wave : 1) : hover ? 0.55 : pick ? 0.32 : 0;
      meshesOf(id).forEach((node) => {
        node.material.emissive.set(colour);
        node.material.emissiveIntensity = intensity;
      });
    });
    return pulsing;
  }

  const shown = (id) => {
    for (let node = parts.get(id); node; node = node.parent) {
      if (!node.visible) {
        return false;
      }
    }
    return Boolean(parts.get(id));
  };

  function place(opening, snap, dt) {
    const moving = stepLayerSprings(springs, opening / 100, dt, snap);
    parts.forEach((group, id) => {
      if (id === 'plug') {
        return;
      }
      const f = springs[group.userData.layer].value;
      group.position.copy(group.userData.base).addScaledVector(group.userData.offset, f);
      if (id === 'clips' || id === 'wheels') {
        group.children.forEach((child) => {
          child.position.x = clipsX.get(child) * (1 + f * 0.7);
        });
      }
    });
    return moving;
  }

  function applyLayers(hiddenLayers) {
    const key = hiddenLayers.join(',');
    if (key === layersApplied) {
      return;
    }
    layersApplied = key;
    parts.forEach((group) => {
      const layer = group.userData.layer;
      group.visible = layer === SHELL_LAYER || !hiddenLayers.includes(layer);
    });
    const see = hiddenLayers.includes(SHELL_LAYER);
    if (see !== shellApplied) {
      shellApplied = see;
      SHELL_PARTS.forEach((id) => ghost(parts.get(id), see, 0.065));
    }
  }

  function toolTarget(state, reduced) {
    if (state.opening !== 0) {
      manualOffset = null;
      return 0;
    }
    if (state.stroke && !reduced) {
      manualOffset = null;
      return Math.sin(strokeClock * tool.strokeSpeed) * tool.strokeRange;
    }
    return manualOffset ?? 0;
  }

  function update(state, dt = 0, { reduced = false } = {}) {
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    time += step;
    let moving = place(state.opening, reduced, step);
    plugSpring.step(step, state.connected ? 1 : 0, reduced);
    moving = moving || Math.abs(plugSpring.value - (state.connected ? 1 : 0)) > 1e-3;
    applyLayers(state.hiddenLayers);
    power.update(plugSpring.value, parts.get('cover').position.y);

    // switch, tool setting, floor
    body.rocker.rotation.x = state.running ? -0.2 : 0.2;
    air.rocker.rotation.x = state.floor === 'soft' ? -0.24 : 0.24;
    air.bristles.position.y = state.floor === 'soft' ? 0.055 : 0;
    fx.showFloor(state.floor);

    // motor and fan turn only while running; under reduced motion they stand still
    const spinning = state.running && !reduced;
    if (spinning) {
      body.rotor.rotation.y += step * spin.rotor;
      body.blades.rotation.y += step * spin.blades;
    }

    // floor tool: a continuous stroke, or one practice pass
    const picking = canPick(state);
    if (state.passes !== lastPasses) {
      lastPasses = state.passes;
      if (picking) {
        previousNozzle = null;
        passProgress = 0;
        manualOffset = -tool.strokeRange;
        singlePass = !reduced;
        if (reduced) {
          manualOffset = tool.strokeRange;
          pendingSweep = { x: tool.restX, z: tool.restZ, width: tool.nozzleWidth, depth: 1.4 };
        }
      }
    }
    if (singlePass && !picking) {
      singlePass = false;
    }
    if (singlePass) {
      passProgress = Math.min(1, passProgress + step / tool.passSeconds);
      manualOffset = -tool.strokeRange + passProgress * 2 * tool.strokeRange;
      if (passProgress === 1) {
        singlePass = false;
      }
    }
    if (state.stroke && state.opening === 0 && !reduced) {
      strokeClock += step;
    }
    const goal = toolTarget(state, reduced);
    offset = reduced || step === 0 ? goal : offset + (goal - offset) * (1 - Math.exp(-step * 10));
    const sliding = Math.abs(goal - offset) > 1e-3 || singlePass || (state.stroke && state.opening === 0 && !reduced);
    parts.get('wand').position.z += offset;
    parts.get('tool').position.z += offset;
    air.setToolOffset(offset);
    const toolGroup = parts.get('tool');
    if (picking) {
      const from = previousNozzle?.active ? previousNozzle.z : toolGroup.position.z;
      const sweep = { x: toolGroup.position.x, z: (from + toolGroup.position.z) / 2, width: tool.nozzleWidth, depth: tool.nozzleDepth + Math.abs(from - toolGroup.position.z) };
      pendingSweep = pendingSweep ?? sweep;
    }
    previousNozzle = { z: toolGroup.position.z, active: picking };

    // dust on the floor, in the stream and in the bag
    if (state.dust !== lastDust) {
      lastDust = state.dust;
      fx.syncDust(state.dust);
      const count = collected(state);
      if (count > lastCollected) {
        suckUntil = time + DUST.suckSeconds;
      }
      if (count < lastCollected) {
        manualOffset = null;
        previousNozzle = null;
        singlePass = false;
      }
      lastCollected = count;
      bagFill = Math.min(1, (count / Math.max(1, dustCount)) * 0.9);
    }
    const sucking = picking && time < suckUntil && state.opening === 0;
    const streaming = fx.updateStream(sucking, step, reduced);
    body.bagHeap.visible = bagFill > 0.01;
    body.bagHeap.scale.set(0.6 + bagFill * 0.4, 0.25 + bagFill * 1.2, 0.6 + bagFill * 0.4);
    body.bagHeap.position.y = -0.33 + body.bagHeap.scale.y * 0.15;

    // the air path and its three conditions
    const flowing = fx.updateFlow({
      shown: state.airflow && state.opening === 0, running: state.running, condition: condition(state), dt: step, reduced, offset,
    });
    const loaded = state.fault === 'filter';
    if (loaded !== clothApplied) {
      clothApplied = loaded;
      body.cloth.material.color.set(loaded ? WARM_DUST : '#ffffff');
    }
    const pulsing = paint(reduced);
    return moving || sliding || spinning || streaming || flowing || pulsing || singlePass;
  }

  return {
    root,
    parts,
    update,
    /** Parts a condition points at. They glow (and pulse unless motion is reduced). */
    highlight(ids) {
      related = new Set((Array.isArray(ids) ? ids : []).filter((id) => parts.has(id)));
      paintKey = '';
    },
    setHover(id) {
      hovered = id && parts.has(id) ? id : null;
    },
    setSelected(id) {
      selected = id && parts.has(id) ? id : null;
    },
    /** Jump straight to an opening (0-100) without the spring. */
    setOpening(value) {
      if (!Number.isFinite(value)) {
        return;
      }
      place(clamp(value, 0, 100), true, 0);
    },
    /** The region the tool swept since the last call, for the pickup rule. null when nothing swept. */
    takeSweep() {
      const sweep = pendingSweep;
      pendingSweep = null;
      return sweep;
    },
    /** Where the camera should look to see a part once the slider has settled at `opening`. */
    focusPoint(id, opening = 0) {
      const group = parts.get(id);
      if (!group) {
        return null;
      }
      const f = waveFactor(group.userData.layer, clamp(opening, 0, 100) / 100);
      const point = group.userData.base.clone().addScaledVector(group.userData.offset, f).add(anchors.get(id));
      return { point: point.toArray(), radius: radii.get(id) };
    },
    /** World position of a part's label anchor, or null when the part is hidden. */
    labelPoint(id, target = new THREE.Vector3()) {
      const group = parts.get(id);
      return group && shown(id) ? target.copy(anchors.get(id)).add(group.position) : null;
    },
    isShown: shown,
    get highlighted() {
      return [...related];
    },
    get hovered() {
      return hovered;
    },
    get partIds() {
      return PART_IDS.filter((id) => parts.has(id));
    },
    dispose() {
      tracker.disposeAll();
    },
  };
}
