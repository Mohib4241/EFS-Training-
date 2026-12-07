import { createLayerSprings, stepLayerSprings } from '../Shared/Springs.js';
import { ghost } from '../Shared/Materials.js';
import * as DEFAULT_CONFIG from './MeggerConfig.js';
import { createKit } from './MeggerKit.js';
import { buildInstrument } from './MeggerParts.js';
import { buildFlow, buildItem, buildLeads, buildMarker } from './MeggerLeads.js';
import { readingFor } from './MeggerState.js';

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
  const {
    plate, display, knob, plunger,
  } = buildInstrument(kit, { machine, config, createCanvas });
  const leadSets = buildLeads(kit, { config });
  const { item, cap, lamp } = buildItem(kit, { config, createCanvas });
  const flow = buildFlow(kit, { config, connectedPaths: leadSets.connectedPaths });
  const marker = buildMarker(kit, { config });
  machine.parts.filter((part) => part.id !== 'overview').forEach((part) => {
    if (!parts.has(part.id)) {
      throw new Error(`The 3D model has no part "${part.id}"`);
    }
  });
  tracker.track(root);

  // Where each part's middle is, so a camera can fly to it and the marker can sit over it. The leads have two places.
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const size = new THREE.Vector3();
  const centre = new THREE.Vector3();
  const anchorOf = (group, target = group) => {
    box.setFromObject(target);
    box.getCenter(centre);
    box.getSize(size);
    return { offset: centre.clone().sub(group.position), top: size.y / 2 };
  };
  const anchors = new Map();
  parts.forEach((group, id) => anchors.set(id, anchorOf(group)));
  const leadsGroup = parts.get('leads');
  const leadAnchors = { parked: anchorOf(leadsGroup, leadSets.parked), connected: anchorOf(leadsGroup, leadSets.connected) };
  anchors.set('leads', leadAnchors.parked);

  const voltages = (machine.inputs.find((input) => input.key === 'testVoltage')?.options ?? []).map(([value]) => value);
  const springs = createLayerSprings();
  const highlighted = new Map(); // id -> kind
  const applied = { xray: null, phase: null, glow: -1 };
  let markerId = null;
  let disposed = false;
  let lastHidden = [];
  let dialAngle = null;
  let keyDepth = 0;
  let flowPhase = 0;
  let connected = false;

  const angleFor = (voltage) => {
    const index = voltages.indexOf(voltage);
    const { min, max } = config.DIAL;
    return index < 0 || voltages.length < 2 ? 0 : min + ((max - min) * index) / (voltages.length - 1);
  };

  function applyPose(hidden) {
    lastHidden = hidden;
    parts.forEach((group) => {
      const factor = springs[group.userData.layer].value;
      group.position.copy(group.userData.base).addScaledVector(group.userData.offset, factor);
      group.visible = !hidden.includes(group.userData.layer);
    });
  }

  /** Glow that is not a highlight: the Test control while testing, the discharge block while the stored voltage decays. */
  const specialGlow = (id, state) => {
    if (id === 'test-key' && state?.phase === 'testing') {
      return { color: config.COLORS.safe, intensity: 0.55 };
    }
    if (id === 'discharge' && state?.phase === 'discharging') {
      const share = Math.min(1, state.residualV / Math.max(1, state.inputs.testVoltage));
      return { color: config.COLORS.amber, intensity: 0.2 + 0.6 * share };
    }
    return null;
  };

  let lastState = null;
  function paintMaterials(state) {
    const { HIGHLIGHTS } = config;
    kit.materialsOf.forEach((materials, id) => {
      const kind = highlighted.get(id);
      const glow = kind ? HIGHLIGHTS[kind] : specialGlow(id, state);
      materials.forEach((material) => {
        material.emissive.set(glow ? glow.color : '#000000');
        material.emissiveIntensity = glow ? glow.intensity : 0;
      });
    });
  }

  function highlight(spec) {
    const next = Array.isArray(spec) ? { select: spec } : { ...spec };
    const kinds = { select: [], hover: [], fault: [], next: [], ...next };
    highlighted.clear();
    [...PRIORITY].reverse().forEach((kind) => {
      (kinds[kind] ?? []).forEach((id) => {
        if (parts.has(id)) {
          highlighted.set(id, kind);
        }
      });
    });
    paintMaterials(lastState);
  }

  function placeMarker() {
    const group = markerId ? parts.get(markerId) : null;
    marker.visible = Boolean(group) && group.visible;
    if (group) {
      const anchor = markerId === 'leads' ? (connected ? leadAnchors.connected : leadAnchors.parked) : anchors.get(markerId);
      marker.position.copy(group.position).add(anchor.offset);
      marker.position.y += anchor.top + 0.25;
    }
  }

  const settle = (value, target, rate, dt, reduced) => {
    if (reduced || dt <= 0) {
      return target;
    }
    const next = value + (target - value) * Math.min(1, dt * rate);
    return Math.abs(target - next) < 1e-3 ? target : next;
  };

  function update(state, dt = 0, { reduced = false } = {}) {
    if (disposed) {
      return false;
    }
    lastState = state;
    let moving = stepLayerSprings(springs, state.opening / 100, dt, reduced);
    applyPose(state.hiddenLayers ?? []);
    connected = state.connected;

    if (applied.xray !== state.xray) {
      applied.xray = state.xray;
      config.SHELL_PARTS.forEach((id) => ghost(parts.get(id), state.xray, config.CUTAWAY_OPACITY));
      [plate].forEach((node) => { if (node) { node.visible = !state.xray; } });
    }

    // The selector, the test control and the leads follow the state.
    const wantedAngle = angleFor(state.inputs.testVoltage);
    dialAngle = settle(dialAngle ?? wantedAngle, wantedAngle, config.EASE, dt, reduced);
    knob.rotation.z = -dialAngle;
    const wantedDepth = state.phase === 'testing' ? config.KEY_TRAVEL : 0;
    keyDepth = settle(keyDepth, wantedDepth, config.EASE, dt, reduced);
    plunger.position.z = -keyDepth || 0;
    moving = moving || dialAngle !== wantedAngle || keyDepth !== wantedDepth;
    leadSets.parked.visible = !state.connected;
    leadSets.connected.visible = state.connected;

    display.draw(readingFor(state));

    // The item: the lamp is green when it is marked isolated; the capacitor glows while a stored voltage remains.
    lamp.material.color.set(state.inputs.isolated ? config.COLORS.safe : '#8d979b');
    const share = state.phase === 'idle' ? 0 : Math.min(1, state.residualV / Math.max(1, state.inputs.testVoltage));
    if (Math.abs(share - applied.glow) > 1e-3) {
      applied.glow = share;
      cap.material.emissive.set(config.COLORS.amber);
      cap.material.emissiveIntensity = 0.7 * share;
    }
    if (applied.phase !== state.phase || state.phase === 'discharging') {
      applied.phase = state.phase;
      paintMaterials(state);
    }

    // The test current: the path shows while the leads are on and the view is on; the dots run only during a test.
    flow.path.visible = state.flow && state.connected;
    const running = state.flow && state.phase === 'testing' && state.connected;
    if (running && !reduced && dt > 0) {
      flowPhase = (flowPhase + dt * 0.35) % 1;
    }
    flow.dots.forEach((dot, index) => {
      dot.visible = running;
      if (running) {
        dot.position.copy(flow.curve.getPoint((flowPhase + index / flow.dots.length) % 1));
      }
    });
    moving = moving || (running && !reduced);
    placeMarker();
    return moving;
  }

  return {
    root,
    parts,
    pickables: kit.meshes,
    tracker,
    item,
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
      if (!group) {
        return null;
      }
      const anchor = id === 'leads' ? (connected ? leadAnchors.connected : leadAnchors.parked) : anchors.get(id);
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
