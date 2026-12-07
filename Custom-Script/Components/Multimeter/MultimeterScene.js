import ResourceTracker from '../Shared/ResourceTracker.js';
import { ghost, labelTexture } from '../Shared/Materials.js';
import { createLayerSprings, stepLayerSprings, waveFactor } from '../Shared/Springs.js';
import * as DEFAULT_CONFIG from './MultimeterConfig.js';
import { createKit } from './MultimeterKit.js';
import { buildParts } from './MultimeterParts.js';
import { createLeads } from './MultimeterLeads.js';
import { displayText } from './MultimeterModel.js';

/**
 * The multimeter as a Three.js scene, built without WebGL so it can be tested in Node.
 *
 *   const scene = buildScene(THREE, { machine, config?, createCanvas? });
 *   scene.root                 Object3D to add to a rig's scene
 *   scene.parts                Map part id -> group (every part id of the machine data has one)
 *   scene.pickables            meshes the picker may hit (each has userData.part); the list changes when the leads are redrawn
 *   scene.update(state, dt, { reduced, time }) -> true while anything still moves
 *   scene.highlight(ids)       parts to mark in amber (a fault or the concern); [] clears
 *   scene.setOpening(v)        jump to an opening (0 to 100) with no easing
 *   scene.settledCenter(id, opening)  where the middle of a part is once the slider has settled
 *   scene.centerOf(id)         world position of the middle of a part now
 *   scene.radiusOf(id)         half the diagonal of a part, for framing it
 *   scene.isShown(id)          true when the part and all its parents are visible
 *   scene.dispose()
 * createCanvas (optional) makes the printed labels and the display; without it they are left out.
 */
export function buildScene(THREE, { machine, config = DEFAULT_CONFIG, createCanvas = null } = {}) {
  const tracker = new ResourceTracker();
  const layerOf = (id) => config.LAYER_OF?.[id] ?? DEFAULT_CONFIG.LAYER_OF[id] ?? 0;
  const { COLORS, MOTION, SHELL_PARTS } = config;
  const kit = createKit(THREE, { color: machine.color ?? '#efc92c', layerOf, layout: config.PART_LAYOUT ?? DEFAULT_CONFIG.PART_LAYOUT });
  const { root, groups, pickables } = kit;

  // Printed labels and the display are decoration: where a canvas cannot draw text they are simply left out.
  const createPlate = createCanvas
    ? (text, width, height) => {
      try {
        const texture = labelTexture(THREE, text, {
          width: Math.round(width * 512), height: Math.round(height * 512), font: 'bold 64px sans-serif', color: '#254b53', background: '#e7eee9', createCanvas,
        });
        return new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture }));
      } catch {
        return null;
      }
    }
    : null;

  const createDisplay = createCanvas
    ? () => {
      const canvas = createCanvas();
      canvas.width = 512;
      canvas.height = 224;
      const context = canvas.getContext('2d');
      if (!context) {
        return null;
      }
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.03, 0.49), new THREE.MeshBasicMaterial({ map: texture }));
      let shown = null;
      return {
        mesh,
        /** Draw the text if it changed. */
        draw(text) {
          if (text === shown) {
            return;
          }
          shown = text;
          context.fillStyle = COLORS.lcd;
          context.fillRect(0, 0, 512, 224);
          context.fillStyle = COLORS.lcdInk;
          context.font = 'bold 55px monospace';
          context.textAlign = 'center';
          context.fillText(text, 256, 133);
          texture.needsUpdate = true;
        },
        get text() {
          return shown;
        },
      };
    }
    : null;

  const brand = [machine.brand, String(machine.reference ?? '').split(' · ')[0]].filter(Boolean).join(' ').toUpperCase();
  const {
    lcd, link, lamp, brandPlate,
  } = buildParts(kit, { brand, createPlate, createDisplay });

  // Missing parts are a data/scene mismatch: fail loudly so the learner never meets a part with no solid.
  const missing = machine.parts.filter((part) => !groups.has(part.id)).map((part) => part.id);
  if (missing.length > 0) {
    throw new Error(`Multimeter scene has no solid for: ${missing.join(', ')}`);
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

  const meshesOf = new Map();
  function pickablesOf(g) {
    const list = [];
    g.traverse((node) => {
      if (node.isMesh && node.material?.emissive) {
        list.push(node);
      }
    });
    return list;
  }
  groups.forEach((g, id) => meshesOf.set(id, pickablesOf(g)));

  tracker.track(root);
  let paintKey = '';
  const leads = createLeads(kit, {
    tracker,
    onRebuilt: (g) => {
      meshesOf.set('leads', pickablesOf(g));
      paintKey = '';
    },
  });

  // One small marker per part, made when first needed, sitting on top of it.
  const markers = new Map();
  function markerFor(id) {
    let marker = markers.get(id);
    if (!marker) {
      marker = new THREE.Mesh(new THREE.OctahedronGeometry(0.095), new THREE.MeshBasicMaterial({ color: COLORS.marker }));
      const anchor = anchors.get(id);
      const fixed = id === 'leads' ? config.LEADS.marker : null;
      marker.position.set(...(fixed ?? [anchor.x, tops.get(id) + 0.14, anchor.z]));
      marker.visible = false;
      marker.userData.keep = true;
      groups.get(id).add(marker);
      tracker.track(marker);
      markers.set(id, marker);
    }
    return marker;
  }

  const springs = createLayerSprings();
  let emphasis = [];
  let hiddenKey = null;
  let cutawayOn = null;
  let dialAngle = null;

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
    if (brandPlate) {
      brandPlate.visible = !on;
    }
    return true;
  }

  /** The function switch turns to its mark and settles. Returns true while it still turns. */
  function turnDial(fn, dt, reduced) {
    const goal = config.DIAL_ANGLE[fn];
    const dial = groups.get('dial');
    if (dialAngle === null || reduced) {
      dialAngle = goal;
    } else {
      dialAngle += (goal - dialAngle) * Math.min(1, dt * MOTION.dialRate);
      if (Math.abs(goal - dialAngle) < 0.002) {
        dialAngle = goal;
      }
    }
    dial.rotation.z = dialAngle;
    return dialAngle !== goal;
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
    leads.sync(state);

    moving = turnDial(state.inputs.function, step, reduced) || moving;
    lcd?.draw(displayText(state.inputs, Boolean(state.running)));
    lamp.material.color.set(state.inputs.isolated ? COLORS.lampOff : COLORS.lampOn);
    link.visible = !(state.connected && state.inputs.function === 'A');

    const travelling = Boolean(state.flow) && Boolean(state.connected) && Boolean(state.running) && state.opening < 5 && springs[0].value < 0.05;
    moving = leads.flow({ guides: Boolean(state.flow), travelling, dt: step, reduced }) || moving;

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
  }

  return {
    root,
    parts: groups,
    pickables,
    tracker,
    leads,
    display: lcd,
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
