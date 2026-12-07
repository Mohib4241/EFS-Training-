import ResourceTracker from '../Shared/ResourceTracker.js';
import {
  createSpring, createLayerSprings, stepLayerSprings, waveFactor,
} from '../Shared/Springs.js';
import { ghost } from '../Shared/Materials.js';
import {
  AIR_SPEED, COLORS, DRY_ONLY, MARKERS, ROTOR_SPEED, SWEEP, WET_ONLY,
} from './Junior429Config.js';
import { buildBody } from './Junior429Body.js';
import { buildTools } from './Junior429Tools.js';
import { buildFlow } from './Junior429Flow.js';
import { buildFloor } from './Junior429Floor.js';
import { createKit } from './Junior429Kit.js';
import { collectMarkers, countCollected, createMarkers, footprintWidth } from './Junior429Pickup.js';

const CHANNELS = ['hover', 'selected', 'fault'];
const SHELL = ['cover', 'tank', 'handle'];
const STRENGTH = { hover: 0.55, selected: 0.32 };

/**
 * The 3D teaching model of the Junior 429, built with three only (no model files, no textures to download, no WebGL needed to build).
 *
 *   const scene = buildScene(THREE, { machine, config? });
 *   scene.root            add this to a THREE.Scene
 *   scene.parts           Map: part id -> Object3D (every id in the machine data, 'overview' is the whole machine)
 *   scene.update(state, dt, { reduced })   move everything to match the page state; returns true while something is still moving
 *   scene.highlight(ids, channel)          channel 'selected' (default), 'hover' or 'fault'; [] clears that channel
 *   scene.setOpening(v)                    set the exploded-view goal (0-100) directly
 *   scene.dispose()                        frees every geometry, material and texture it made
 *
 * `state` is the Junior429State shape (opening, hiddenLayers, pickupMode, floorMode, connected, running, stroke, airflow, cutaway,
 * fault, pass, epoch). The scene only reads it. The numbers are for teaching and are not measured performance.
 */
export function buildScene(THREE, { machine, config = {}, tracker = new ResourceTracker() } = {}) {
  if (!machine || !Array.isArray(machine.parts)) {
    throw new TypeError('buildScene needs the machine data (machine.parts)');
  }
  const root = new THREE.Group();
  root.name = 'junior-429';
  const machineGroup = new THREE.Group();
  machineGroup.name = 'machine';
  root.add(machineGroup);

  const kit = createKit(THREE, { tracker });
  const body = buildBody(THREE, kit, machineGroup);
  const tools = buildTools(THREE, kit, machineGroup);
  machineGroup.remove(tools.scenery);
  root.add(tools.scenery);
  const flow = buildFlow(THREE, kit, root);
  const floor = buildFloor(THREE, tracker);
  root.add(floor.mesh);

  const { groups } = kit;
  const parts = new Map(groups);
  parts.set('overview', machineGroup);
  const missing = machine.parts.filter((part) => !parts.has(part.id)).map((part) => part.id);
  if (missing.length > 0) {
    throw new Error(`No 3D geometry for part(s): ${missing.join(', ')}`);
  }
  groups.forEach((group, id) => {
    group.userData.name = machine.parts.find((part) => part.id === id)?.name ?? id;
  });
  const partList = [...groups.values()];
  tracker.track(root);

  const springs = createLayerSprings();
  const plugSpring = createSpring({ stiffness: 130, damping: 0.8 });
  const markerCount = config.markerCount ?? MARKERS.count;
  const sets = Object.fromEntries(CHANNELS.map((name) => [name, new Set()]));
  const emissive = new THREE.Color();
  const anchors = new Map();

  let goal = 0;
  let time = 0;
  let phaseAir = 0;
  let markers = createMarkers(markerCount);
  let picked = 0;
  let fill = 0;
  let suckUntil = -1;
  let strokeTime = 0;
  let passProgress = 1;
  let passActive = false;
  let parked = null;
  let seenPass = 0;
  let seenEpoch = null;
  let previousZ = null;
  let lastPlug = -1;
  let lastCoverY = NaN;
  let paintedKey = '';
  let markersDirty = true;
  const applied = { mode: null, cutaway: null, floor: null };

  // ---- highlight: a soft glow on the parts that are hovered, selected or named by a fault ----
  function paint(reduced) {
    const faulty = sets.fault.size > 0;
    const pulse = faulty && !reduced;
    const key = CHANNELS.map((name) => [...sets[name]].join(',')).join('|');
    if (!pulse && key === paintedKey) {
      return;
    }
    paintedKey = key;
    const wave = 0.5 + 0.5 * Math.sin(time * 4.2);
    kit.materialsOf.forEach((materials, id) => {
      const channel = sets.fault.has(id) ? 'fault' : sets.hover.has(id) ? 'hover' : sets.selected.has(id) ? 'selected' : null;
      const strength = channel === 'fault' ? 0.3 + 0.55 * (pulse ? wave : 1) : (STRENGTH[channel] ?? 0);
      emissive.set(channel ? COLORS[channel] : '#000000');
      materials.forEach((material) => {
        material.emissive.copy(emissive);
        material.emissiveIntensity = strength;
      });
    });
  }

  function highlight(ids = [], channel = 'selected') {
    if (!CHANNELS.includes(channel)) {
      throw new RangeError(`Unknown highlight channel "${channel}"`);
    }
    const list = (Array.isArray(ids) ? ids : [ids]).filter((id) => typeof id === 'string' && groups.has(id));
    sets[channel] = new Set(list);
    paint(false);
  }

  // ---- the setup (wet or dry) decides which parts are fitted ----
  const fitted = (mode, id) => (mode === 'wet' ? !DRY_ONLY.includes(id) : !WET_ONLY.includes(id));

  function setOpening(value) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
      throw new RangeError('Opening must be a number from 0 to 100');
    }
    goal = value;
  }

  function anchorOf(id) {
    if (!anchors.has(id)) {
      const group = parts.get(id);
      const box = new THREE.Box3().setFromObject(group);
      anchors.set(id, box.getCenter(new THREE.Vector3()).sub(group.position));
    }
    return anchors.get(id);
  }

  /** Where the middle of a part is now, in scene coordinates (a copy). Used for labels and for flying the camera to a part. */
  function anchorWorld(id, out = new THREE.Vector3()) {
    const group = parts.get(id);
    if (!group) {
      return null;
    }
    root.updateMatrixWorld(true);
    return group.localToWorld(out.copy(anchorOf(id)));
  }

  /** Where the middle of a part will be once the machine has settled at this opening (0-100). Lets the camera aim ahead of the movement. */
  function settledAnchor(id, opening, out = new THREE.Vector3()) {
    const group = groups.get(id);
    if (!group || !Number.isFinite(opening)) {
      return null;
    }
    const spread = waveFactor(group.userData.layer, opening / 100);
    return out.copy(group.userData.base).addScaledVector(group.userData.offset, spread).add(anchorOf(id));
  }

  function resetPickup() {
    markers = createMarkers(markerCount);
    picked = 0;
    fill = 0;
    passActive = false;
    passProgress = 1;
    parked = null;
    previousZ = null;
    suckUntil = -1;
    markersDirty = true;
  }

  function update(state, dt = 0, { reduced = false } = {}) {
    if (!state || typeof state !== 'object') {
      throw new TypeError('update needs the machine state');
    }
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.05) : 0;
    time += step;
    if (Number.isFinite(state.opening)) {
      goal = state.opening;
    }
    const mode = state.pickupMode === 'dry' ? 'dry' : 'wet';
    const hiddenLayers = new Set(state.hiddenLayers ?? []);
    const assembled = !(state.opening > 0);
    const fault = state.fault ?? 'clear';
    if (applied.mode !== mode) {
      applied.mode = mode;
      flow.setMode(mode);
      markersDirty = true;
    }
    if (state.epoch !== seenEpoch) {
      seenEpoch = state.epoch;
      resetPickup();
    }

    // layers move in waves, heavier layers later and slower
    let moving = stepLayerSprings(springs, goal / 100, step, reduced);
    groups.forEach((group, id) => {
      const spread = springs[group.userData.layer].value;
      group.position.copy(group.userData.base).addScaledVector(group.userData.offset, spread);
      group.visible = fitted(mode, id) && !hiddenLayers.has(group.userData.layer);
      if (id === 'clips' || id === 'wheels') {
        group.children.forEach((child) => {
          child.userData.originX ??= child.position.x;
          child.position.x = child.userData.originX * (1 + spread * 0.7);
        });
      }
    });
    tools.dryTool.visible = mode === 'dry';
    tools.wetTool.visible = mode === 'wet';
    tools.floorRocker.rotation.x = state.floorMode === 'soft' ? -0.24 : 0.24;
    tools.brushStrip.position.y = state.floorMode === 'soft' ? 0.055 : 0;
    body.rockers.forEach((rocker) => {
      rocker.rotation.x = state.running ? -0.2 : 0.2;
    });
    const floorMode = state.floorMode === 'soft' && mode === 'dry' ? 'soft' : 'hard';
    if (applied.floor !== floorMode) {
      applied.floor = floorMode;
      floor.setMode(floorMode);
    }

    // the plug travels to the socket and the cable follows
    moving = plugSpring.step(step, state.connected ? 1 : 0, reduced) || moving;
    const coverY = groups.get('cover').position.y;
    if (Math.abs(lastPlug - plugSpring.value) > 1e-5 || lastCoverY !== coverY) {
      lastPlug = plugSpring.value;
      lastCoverY = coverY;
      tools.movePlug(plugSpring.value, coverY);
    }

    // the floor tool: it sweeps by itself while the machine runs, or makes one practice pass
    const canPick = Boolean(state.connected && state.running && assembled && fault === 'clear');
    let reducedPass = false;
    if (state.pass !== seenPass) {
      seenPass = state.pass;
      if (canPick) {
        parked = null;
        previousZ = null;
        if (reduced) {
          parked = SWEEP.amplitude;
          reducedPass = true;
        } else {
          passActive = true;
          passProgress = 0;
        }
      }
    }
    if (passActive && !canPick) {
      passActive = false;
    }
    let sweep = 0;
    if (!assembled) {
      parked = null;
    } else if (passActive) {
      passProgress = Math.min(1, passProgress + step / SWEEP.passSeconds);
      sweep = -SWEEP.amplitude + passProgress * 2 * SWEEP.amplitude;
      parked = passProgress === 1 ? sweep : null;
      passActive = passProgress < 1;
      moving = true;
    } else if (state.stroke && !reduced) {
      parked = null;
      strokeTime += step;
      sweep = Math.sin(strokeTime * SWEEP.rate) * SWEEP.amplitude;
      moving = true;
    } else if (parked !== null) {
      sweep = parked;
    }
    const wand = groups.get('wand');
    const tool = groups.get('tool');
    wand.position.z += sweep;
    tool.position.z += sweep;
    tools.moveHose(sweep);
    flow.follow(sweep);
    const gather = (next) => {
      if (next === markers) {
        return;
      }
      const gained = countCollected(next) - picked;
      markers = next;
      picked += gained;
      suckUntil = time + 1.6;
      fill = Math.min(1, fill + (gained / markers.length) * 0.9);
      markersDirty = true;
    };
    if (canPick && reducedPass) {
      // with reduced motion a practice pass is one jump over the whole patch
      gather(collectMarkers(markers, { x: tool.position.x, z: 1.5, width: MARKERS.wetWidth + 0.4, depth: 1.4, active: true }));
    } else if (canPick) {
      const from = previousZ ?? tool.position.z;
      gather(collectMarkers(markers, {
        x: tool.position.x, z: (from + tool.position.z) / 2, width: footprintWidth(mode), depth: MARKERS.depth + Math.abs(from - tool.position.z), active: true,
      }));
    }
    previousZ = canPick ? tool.position.z : null;
    if (markersDirty) {
      markersDirty = false;
      flow.showMarkers(markers, mode);
    }

    // liquid in the tank (wet) or dust in the bag (dry); the float rises with the liquid
    const level = fault === 'full' && mode === 'wet' ? Math.max(fill, 0.95) : fill;
    const tank = groups.get('tank');
    const tankShown = tank.visible;
    body.water.visible = mode === 'wet' && level > 0.01 && tankShown;
    body.water.scale.y = Math.max(0.01, level * 1.15);
    body.water.position.set(tank.position.x, tank.position.y + 0.12 + body.water.scale.y / 2, tank.position.z);
    body.heap.visible = mode === 'dry' && fill > 0.01;
    body.heap.scale.set(0.6 + fill * 0.4, 0.25 + fill * 1.2, 0.6 + fill * 0.4);
    body.heap.position.y = -0.33 + body.heap.scale.y * 0.15;
    body.floatBody.position.y = level * 0.22;

    // motors and fans turn while it runs
    if (state.running && !reduced) {
      body.rotors.forEach((rotor) => {
        rotor.rotation.y += step * ROTOR_SPEED.motor;
      });
      body.blades.forEach((blades) => {
        blades.rotation.y += step * ROTOR_SPEED.fan;
      });
      moving = true;
    }

    // the cutaway: the shell turns see-through (each material keeps its own opacity)
    const see = Boolean(state.cutaway);
    if (applied.cutaway !== see) {
      applied.cutaway = see;
      SHELL.forEach((id) => ghost(groups.get(id), see, 0.065));
    }

    // air path: a dashed line while the airflow view is on, dots while it runs, liquid or dust grains while it picks up
    const speed = AIR_SPEED[fault] ?? 1;
    const showPath = Boolean(state.airflow) && assembled;
    flow.showLines(showPath);
    const grainsOn = canPick && time < suckUntil;
    const dotsOn = Boolean(state.running) && assembled && showPath && speed > 0;
    if (!reduced) {
      phaseAir = (phaseAir + step * 0.16 * speed) % 1;
    }
    flow.place({ air: reduced ? 0 : phaseAir, load: reduced ? 0 : (time * 0.55) % 1 }, { dotsOn, grainsOn });
    moving = (grainsOn && !reduced) || (dotsOn && !reduced) || moving;

    const pulsing = sets.fault.size > 0 && !reduced;
    paint(reduced);
    return moving || pulsing;
  }

  function dispose() {
    tracker.disposeAll();
  }

  return {
    root,
    parts,
    partList,
    floorGroups: [groups.get('base'), groups.get('wheels')],
    update,
    highlight,
    highlighted: (channel = 'selected') => [...(sets[channel] ?? [])],
    setOpening,
    anchorWorld,
    settledAnchor,
    dispose,
    tracker,
    flow,
    tools,
    body,
    get opening() {
      return goal;
    },
    get progress() {
      return springs.reduce((sum, spring) => sum + spring.value, 0) / springs.length;
    },
    get picked() {
      return picked;
    },
    get total() {
      return markers.length;
    },
    get fill() {
      return fill;
    },
    get floorMode() {
      return floor.mode;
    },
    isFitted: (id, mode) => groups.has(id) && fitted(mode, id),
    /** Jump every movement to its end (used for a still picture and by tests). */
    settle(state) {
      return update(state, 0.05, { reduced: true });
    },
  };
}
