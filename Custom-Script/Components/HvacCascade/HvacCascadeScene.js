import ResourceTracker from '../Shared/ResourceTracker.js';
import { ghost, labelTexture } from '../Shared/Materials.js';
import { createLayerSprings, stepLayerSprings, waveFactor } from '../Shared/Springs.js';
import * as DEFAULT_CONFIG from './HvacCascadeConfig.js';
import { COLORS, MOTION, UNIT_COUNT } from './HvacCascadeConfig.js';
import { createKit } from './HvacCascadeKit.js';
import { buildParts } from './HvacCascadeParts.js';
import { createFlow } from './HvacCascadeFlow.js';
import { calculate } from './HvacCascadeModel.js';

const SETTLED = 0.04;

/**
 * The HVAC cascade as a Three.js scene, built without WebGL so it can be tested in Node.
 *
 *   const scene = buildScene(THREE, { machine, config?, createCanvas? });
 *   scene.root                 Object3D to add to a rig's scene
 *   scene.parts                Map part id -> group (every part id of the machine data has one)
 *   scene.pickables            meshes the picker may hit (each has userData.part)
 *   scene.update(state, dt, { reduced, time }) -> true while anything still moves
 *   scene.highlight(ids)       parts to mark in amber (a fault or the concern); [] clears
 *   scene.setOpening(v)        jump to an opening (0 to 100) with no easing
 *   scene.settledCenter(id, opening)  where the middle of a part is once the slider has settled
 *   scene.centerOf(id)         world position of the middle of a part now
 *   scene.radiusOf(id)         half the diagonal of a part, for framing it
 *   scene.isShown(id)          true when the part and all its parents are visible
 *   scene.dispose()
 * createCanvas (optional) makes the name plates on the heat pumps; without it the plates are left out.
 *
 * What state shows: fans turn only on units the controller requests (running); the pump impeller turns while flow is proved; the
 * branch valve of an unavailable unit shows isolated; the flow switch lamp and paddle follow the flow-proof input; request lamps and
 * links follow the controller; water dots run along the flow paths of requested units, to the heating circuit and back.
 */
export function buildScene(THREE, { machine, config = DEFAULT_CONFIG, createCanvas = null } = {}) {
  const tracker = new ResourceTracker();
  const layerOf = (id) => config.LAYER_OF?.[id] ?? DEFAULT_CONFIG.LAYER_OF[id] ?? 0;
  const kit = createKit(THREE, { layerOf, layout: config.PART_LAYOUT ?? DEFAULT_CONFIG.PART_LAYOUT });
  const { root, groups, pickables } = kit;

  const names = Object.fromEntries(machine.parts.map((part) => [part.id, part.name]));
  const createPlate = createCanvas
    ? (text) => {
      try {
        const texture = labelTexture(THREE, text, {
          width: 512, height: 160, font: 'bold 56px sans-serif', color: '#254b53', background: '#e7eee9', createCanvas,
        });
        return new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.25), new THREE.MeshBasicMaterial({ map: texture }));
      } catch {
        return null;
      }
    }
    : null;
  const built = buildParts(kit, { names, createPlate });
  const {
    units, impeller, handles, paddle, proofLamp, lamps,
  } = built;

  // Missing parts are a data/scene mismatch: fail loudly so the learner never meets a part with no solid.
  const missing = machine.parts.filter((part) => !groups.has(part.id)).map((part) => part.id);
  if (missing.length > 0) {
    throw new Error(`Cascade scene has no solid for: ${missing.join(', ')}`);
  }

  // Resting centre of each part (local to its group), the height of its top and its size, measured before markers are added.
  root.updateMatrixWorld(true);
  const anchors = new Map();
  const tops = new Map();
  const radii = new Map();
  const box = new THREE.Box3();
  groups.forEach((g, id) => {
    box.setFromObject(g);
    anchors.set(id, box.getCenter(new THREE.Vector3()).sub(g.position));
    tops.set(id, box.max.y - g.position.y);
    radii.set(id, box.getSize(new THREE.Vector3()).length() / 2);
  });

  const flow = createFlow(THREE, { root, curves: built.curves });

  // One small marker per part, made when first needed, sitting on top of it.
  const markers = new Map();
  function markerFor(id) {
    let marker = markers.get(id);
    if (!marker) {
      marker = new THREE.Mesh(new THREE.OctahedronGeometry(0.095), new THREE.MeshBasicMaterial({ color: COLORS.marker }));
      const anchor = anchors.get(id);
      marker.position.set(anchor.x, tops.get(id) + 0.14, anchor.z);
      marker.visible = false;
      groups.get(id).add(marker);
      tracker.track(marker);
      markers.set(id, marker);
    }
    return marker;
  }

  tracker.track(root);

  const springs = createLayerSprings();
  const meshesOf = new Map([...groups].map(([id, g]) => [id, emissiveMeshes(g)]));
  const centre = new THREE.Vector3();
  const unitIds = Array.from({ length: UNIT_COUNT }, (_unused, n) => `unit-${n + 1}`);
  let emphasis = [];
  let paintKey = '';
  let hiddenKey = null;
  let cutawayOn = null;
  let staged = { inputs: null, model: null };

  function emissiveMeshes(g) {
    const list = [];
    g.traverse((node) => {
      if (node.isMesh && node.material?.emissive) {
        list.push(node);
      }
    });
    return list;
  }

  /** The staging for these inputs, worked out once while the inputs stay the same object. */
  function modelOf(inputs) {
    if (staged.inputs !== inputs) {
      staged = { inputs, model: calculate(inputs) };
    }
    return staged.model;
  }

  function place() {
    groups.forEach((g) => {
      g.position.copy(g.userData.base).addScaledVector(g.userData.offset, springs[g.userData.layer].value);
    });
  }

  function applyHidden(hidden) {
    const key = hidden.join();
    if (key === hiddenKey) {
      return;
    }
    hiddenKey = key;
    groups.forEach((g) => {
      g.visible = !hidden.includes(g.userData.layer);
    });
  }

  function applyCutaway(on) {
    if (on === cutawayOn) {
      return;
    }
    cutawayOn = on;
    units.forEach((unit) => ghost(unit.casing, on, config.MOTION?.cutawayOpacity ?? MOTION.cutawayOpacity));
  }

  function paint(state, seconds, pulsing) {
    const target = state.inspect?.on && state.inspect.target && state.inspect.target !== 'overview' ? state.inspect.target : null;
    const key = `${state.hovered}|${state.selected}|${target}|${emphasis.join()}`;
    if (!pulsing && key === paintKey) {
      return;
    }
    paintKey = key;
    const wave = 0.5 + 0.5 * Math.sin(seconds * MOTION.pulseSpeed);
    groups.forEach((_g, id) => {
      const flagged = emphasis.includes(id);
      let tint = 0;
      if (flagged) {
        tint = COLORS.fault;
      } else if (id === state.hovered) {
        tint = COLORS.hover;
      } else if (id === target) {
        tint = COLORS.target;
      } else if (id === state.selected) {
        tint = COLORS.selected;
      }
      let strength = 0.25;
      if (flagged) {
        strength = 0.3 + 0.55 * (pulsing ? wave : 1);
      } else if (id === state.hovered || id === target) {
        strength = 0.45;
      }
      meshesOf.get(id).forEach((node) => {
        node.material.emissive.set(tint);
        node.material.emissiveIntensity = tint ? strength : 0;
      });
    });
  }

  /** Fans, lamps, valve handles and the flow switch for this state. Returns true while a fan or the pump still turns. */
  function animate(state, model, step, reduced) {
    const { inputs } = state;
    const turning = Boolean(state.running) && !reduced && step > 0;
    let moving = false;
    const speed = MOTION.fanSpeed * (0.4 + 0.6 * model.modulation);
    units.forEach((unit, n) => {
      const away = inputs.unavailable === n + 1;
      const active = Boolean(state.running) && model.requested.includes(n);
      if (turning && active) {
        unit.fan.rotation.z -= speed * step;
        moving = true;
      }
      unit.led.material.color.set(away ? COLORS.ledAway : active ? COLORS.ledOn : COLORS.ledOff);
      handles[n].rotation.y = away ? 0 : Math.PI / 2;
      lamps[n].material.color.set(away ? COLORS.ledAway : state.connected && model.requested.includes(n) ? COLORS.ledOn : COLORS.ledOff);
    });
    const pumping = Boolean(state.running) && inputs.flowProved;
    if (turning && pumping) {
      impeller.rotation.y += MOTION.pumpSpeed * step;
      moving = true;
    }
    proofLamp.material.color.set(inputs.flowProved ? COLORS.proved : COLORS.ledAway);
    paddle.rotation.z = pumping ? 0.55 : 0;
    return moving;
  }

  function update(state, dt, { reduced = false, time = 0 } = {}) {
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.05) : 0;
    let moving = stepLayerSprings(springs, state.opening / 100, step, reduced);
    place();
    applyHidden(state.hiddenLayers ?? []);
    applyCutaway(Boolean(state.cutaway));
    const model = modelOf(state.inputs);
    moving = animate(state, model, step, reduced) || moving;

    const settled = Math.max(...springs.map((spring) => spring.value)) < SETTLED;
    const flowing = Boolean(state.running) && model.canRun && model.delivered > 0 && settled;
    const dotsMoving = flow.updateWater({
      showPaths: Boolean(state.flow) && settled,
      flowing,
      requested: model.requested,
      delivered: model.delivered,
      speed: Math.min(1, model.delivered / 120),
      step,
      reduced,
    });
    moving = moving || dotsMoving;

    const kinds = unitIds.map((_id, n) => {
      if (state.inputs.unavailable === n + 1) {
        return 'away';
      }
      return model.requested.includes(n) ? 'on' : 'idle';
    });
    root.updateMatrixWorld(true);
    flow.updateLinks({
      show: Boolean(state.connected),
      from: centerOf('controls'),
      centres: unitIds.map((id) => centerOf(id)),
      kinds,
    });

    const pulsing = emphasis.length > 0 && !reduced;
    paint(state, time / 1000, pulsing);
    return moving || pulsing;
  }

  function highlight(list = []) {
    const known = (Array.isArray(list) ? list : []).filter((id) => groups.has(id));
    emphasis = [...new Set(known)];
    markers.forEach((marker) => {
      marker.visible = false;
    });
    emphasis.forEach((id) => {
      markerFor(id).visible = true;
    });
    paintKey = '';
    return emphasis;
  }

  function setOpening(value) {
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      throw new RangeError('Opening must be a number from 0 to 100');
    }
    stepLayerSprings(springs, value / 100, 1 / 60, true);
    place();
    root.updateMatrixWorld(true);
  }

  function settledCenter(id, opening) {
    const g = groups.get(id);
    if (!g) {
      return null;
    }
    const progress = Number.isFinite(opening) ? opening / 100 : 0;
    return g.userData.base.clone().addScaledVector(g.userData.offset, waveFactor(g.userData.layer, progress)).add(anchors.get(id));
  }

  function centerOf(id) {
    const g = groups.get(id);
    return g ? g.localToWorld(centre.copy(anchors.get(id))).clone() : null;
  }

  const radiusOf = (id) => radii.get(id) ?? 0;

  function isShown(id) {
    for (let node = groups.get(id); node; node = node.parent) {
      if (!node.visible) {
        return false;
      }
    }
    return groups.has(id);
  }

  let disposed = false;
  function dispose() {
    if (disposed) {
      return;
    }
    disposed = true;
    tracker.disposeAll();
    groups.clear();
    markers.clear();
    meshesOf.clear();
    pickables.length = 0;
  }

  return {
    root,
    parts: groups,
    pickables,
    tracker,
    flow,
    update,
    highlight,
    setOpening,
    settledCenter,
    centerOf,
    radiusOf,
    isShown,
    dispose,
    get opening() {
      return springs.reduce((sum, spring) => sum + spring.value, 0) / springs.length;
    },
    get emphasis() {
      return [...emphasis];
    },
  };
}
