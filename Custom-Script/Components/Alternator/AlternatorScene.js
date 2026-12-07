import ResourceTracker from '../Shared/ResourceTracker.js';
import { ghost, labelTexture } from '../Shared/Materials.js';
import { createLayerSprings, stepLayerSprings, waveFactor } from '../Shared/Springs.js';
import {
  COLORS, LAYER_OF, MOTION, PART_LAYOUT, SHELL_PARTS, SPINNING_PARTS,
} from './AlternatorConfig.js';
import * as DEFAULT_CONFIG from './AlternatorConfig.js';
import { createKit } from './AlternatorKit.js';
import { buildParts } from './AlternatorParts.js';
import { displaySpin } from './AlternatorModel.js';

const FLOW_DOTS = 4;

/**
 * The alternator as a Three.js scene, built without WebGL so it can be tested in Node.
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
 * createCanvas (optional) makes the brand plate texture; without it the plate is left out.
 */
export function buildScene(THREE, { machine, config = DEFAULT_CONFIG, createCanvas = null } = {}) {
  const tracker = new ResourceTracker();
  const layerOf = (id) => config.LAYER_OF?.[id] ?? LAYER_OF[id] ?? 0;
  const kit = createKit(THREE, { color: machine.color ?? '#eee5c9', layerOf, layout: config.PART_LAYOUT ?? PART_LAYOUT });
  const { root, groups, spinners, pickables } = kit;

  // The brand plate is decoration: where a canvas cannot draw text it is simply left out.
  const createPlate = createCanvas
    ? (text) => {
      try {
        const texture = labelTexture(THREE, text, {
          width: 512, height: 160, font: 'bold 64px sans-serif', color: '#254b53', background: '#e7eee9', createCanvas,
        });
        return new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.25), new THREE.MeshBasicMaterial({ map: texture }));
      } catch {
        return null;
      }
    }
    : null;
  const { field, lamp } = buildParts(kit, { brand: machine.brand ?? '', createPlate });

  // Missing parts are a data/scene mismatch: fail loudly so the learner never meets a part with no solid.
  const missing = machine.parts.filter((part) => !groups.has(part.id)).map((part) => part.id);
  if (missing.length > 0) {
    throw new Error(`Alternator scene has no solid for: ${missing.join(', ')}`);
  }

  // Resting centre of each part (local to its group), and the height of its top, measured before markers are added.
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

  // The teaching path of excitation current: exciter rotor, rectifier, main field.
  const flowCurve = new THREE.CatmullRomCurve3([[1.12, 1.46, 0], [1.45, 1.48, 0], [1.0, 1.57, 0], [0.2, 1.48, 0]].map((p) => new THREE.Vector3(...p)));
  const dots = Array.from({ length: FLOW_DOTS }, (_unused, n) => {
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), new THREE.MeshBasicMaterial({ color: COLORS.flow }));
    dot.visible = false;
    root.add(dot);
    return { dot, phase: n / FLOW_DOTS };
  });

  // Dashed lines from each part's resting place to where it floats now.
  const ids = [...groups.keys()];
  const guideGeometry = new THREE.BufferGeometry();
  guideGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ids.length * 6), 3));
  const guides = new THREE.LineSegments(guideGeometry, new THREE.LineDashedMaterial({
    color: COLORS.guides, dashSize: 0.07, gapSize: 0.05, transparent: true, opacity: 0.8, depthTest: false,
  }));
  guides.frustumCulled = false;
  guides.renderOrder = 4;
  guides.visible = false;
  root.add(guides);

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
  const meshesOf = new Map([...groups].map(([id, g]) => [id, pickablesOf(g)]));
  let emphasis = [];
  let paintKey = '';
  let hiddenKey = null;
  let cutawayOn = null;

  function pickablesOf(g) {
    const list = [];
    g.traverse((node) => {
      if (node.isMesh && node.material?.emissive) {
        list.push(node);
      }
    });
    return list;
  }

  function place() {
    groups.forEach((g) => {
      g.position.copy(g.userData.base).addScaledVector(g.userData.offset, springs[g.userData.layer].value);
    });
  }

  function applyHidden(hidden) {
    const key = hidden.join();
    if (key === hiddenKey) {
      return false;
    }
    hiddenKey = key;
    groups.forEach((g) => {
      g.visible = !hidden.includes(g.userData.layer);
    });
    return true;
  }

  function applyCutaway(on) {
    if (on === cutawayOn) {
      return false;
    }
    cutawayOn = on;
    SHELL_PARTS.forEach((id) => ghost(groups.get(id), on, MOTION.cutawayOpacity));
    return true;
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

  function writeGuides(state) {
    const on = state.guides && state.opening > 0 && springs[0].value > 0.01;
    if (!on) {
      guides.visible = false;
      return;
    }
    const array = guideGeometry.attributes.position.array;
    ids.forEach((id, index) => {
      const g = groups.get(id);
      const a = anchors.get(id);
      array.set([g.userData.base.x + a.x, g.userData.base.y + a.y, g.userData.base.z + a.z, g.position.x + a.x, g.position.y + a.y, g.position.z + a.z], index * 6);
    });
    guideGeometry.attributes.position.needsUpdate = true;
    guides.computeLineDistances();
    guides.visible = true;
  }

  function update(state, dt, { reduced = false, time = 0 } = {}) {
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.05) : 0;
    let moving = stepLayerSprings(springs, state.opening / 100, step, reduced);
    place();
    applyHidden(state.hiddenLayers ?? []);
    applyCutaway(Boolean(state.cutaway));

    const turning = Boolean(state.running) && !reduced && step > 0;
    if (turning) {
      const angle = displaySpin(state.inputs.speed, MOTION.spinScale) * step;
      spinners.forEach((node) => {
        node.rotation.x += angle;
      });
      field.rotation.x += angle;
      moving = true;
    }
    field.visible = Boolean(state.flow) || (Boolean(state.cutaway) && Boolean(state.running));
    lamp.material.color.set(state.running ? COLORS.led : COLORS.ledOff);

    const flowing = Boolean(state.flow) && Boolean(state.running) && state.opening < 5 && springs[0].value < 0.05;
    dots.forEach((entry) => {
      entry.dot.visible = flowing;
      if (flowing) {
        if (!reduced && step > 0) {
          entry.phase = (entry.phase + step * MOTION.flowSpeed) % 1;
        }
        entry.dot.position.copy(flowCurve.getPointAt(entry.phase));
      }
    });
    moving = moving || (flowing && !reduced);

    const pulsing = emphasis.length > 0 && !reduced;
    paint(state, time / 1000, pulsing);
    moving = moving || pulsing;
    writeGuides(state);
    return moving;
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
    return g ? g.localToWorld(anchors.get(id).clone()) : null;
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
    spinners.length = 0;
  }

  return {
    root,
    parts: groups,
    pickables,
    tracker,
    spinning: SPINNING_PARTS,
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
