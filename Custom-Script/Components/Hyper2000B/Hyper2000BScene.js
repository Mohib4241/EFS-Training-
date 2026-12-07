import ResourceTracker from '../Shared/ResourceTracker.js';
import { createLayerSprings, waveFactor } from '../Shared/Springs.js';
import { ghost } from '../Shared/Materials.js';
import {
  COLORS, CONTACT, FLOOR, FLOWS, OPENING, SHELL_PARTS, SPIN, TANKS, TIMING, TRAVEL, CAMERA,
} from './Hyper2000BConfig.js';
import { createKit } from './Hyper2000BKit.js';
import { buildParts } from './Hyper2000BParts.js';
import { createFloorModel, createFloorView } from './Hyper2000BFloor.js';
import { SCRUB_PATH, scrubPose, turnTo } from './Hyper2000BPath.js';
import { operatingResult } from './Hyper2000BState.js';

/**
 * buildScene(THREE, { machine, createCanvas?, tracker? }) -> { root, parts, pickables, update, highlight, setHover, setSelected, setOpening, ... }
 *
 * Pure construction: it needs the THREE module and nothing from the browser, so it runs (and is tested) in Node without WebGL.
 * It builds the sixteen parts, the flow paths, the tank water levels and the floor the machine cleans. update(state, dt) moves it.
 *   root     Group holding everything; add it to a scene
 *   parts    Map: part id -> Group (every part id in the machine data is here)
 *   dispose  frees every geometry, material and texture it made, once
 */
export function buildScene(THREE, { machine, createCanvas, tracker = new ResourceTracker() } = {}) {
  if (!machine || !Array.isArray(machine.parts)) {
    throw new TypeError('buildScene needs the machine data');
  }
  const root = new THREE.Group();
  root.name = 'hyper-2000b';
  const rig = new THREE.Group(); // the machine itself: it drives about the floor
  rig.name = 'machine';
  root.add(rig);

  const kit = createKit(THREE, createCanvas === undefined ? {} : { createCanvas });
  buildParts(THREE, kit, rig, machine);
  const parts = kit.groups;
  machine.parts.forEach((part) => {
    if (!parts.has(part.id)) {
      throw new Error(`The scene has no model for part "${part.id}"`);
    }
  });
  const groups = [...parts.values()];

  // ---- flow paths: a dashed line and a few drifting dots for each ----
  const flows = [];
  const dotGeometry = new THREE.SphereGeometry(0.045, 8, 6);
  ['solution', 'recovery'].forEach((name) => {
    const spec = FLOWS[name];
    const curve = new THREE.CatmullRomCurve3(spec.points.map((p) => new THREE.Vector3(...p)));
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(curve.getPoints(80)),
      new THREE.LineDashedMaterial({ color: spec.color, dashSize: 0.07, gapSize: 0.05, transparent: true, opacity: 0.85, depthTest: false }),
    );
    line.computeLineDistances();
    line.visible = false;
    line.renderOrder = 3;
    rig.add(line);
    const dotMaterial = new THREE.MeshBasicMaterial({ color: spec.color, depthTest: false });
    const dots = [];
    for (let n = 0; n < spec.count; n += 1) {
      const dot = new THREE.Mesh(dotGeometry, dotMaterial);
      dot.renderOrder = 6;
      dot.visible = false;
      rig.add(dot);
      dots.push({ dot, phase: n / spec.count });
    }
    flows.push({ name, curve, line, dots });
  });

  // ---- the water in each tank ----
  const level = (color, opacity) => {
    const water = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color, roughness: 0.08, metalness: 0.05, transparent: true, opacity, depthWrite: false }));
    water.renderOrder = 2;
    rig.add(water);
    return water;
  };
  const tanks = { solution: level(COLORS.freshWater, 0.62), recovery: level(COLORS.dirtyWater, 0.5) };

  // ---- the floor ----
  const floorModel = createFloorModel({ width: FLOOR.width, depth: FLOOR.depth, pixelsPerMetre: FLOOR.pixelsPerMetre, seed: FLOOR.seed });
  const floor = createFloorView(THREE, floorModel);
  root.add(floor.group);
  tracker.track(root);

  // ---- motion state ----
  const springs = createLayerSprings();
  let goal = 0;
  let travel = 0;
  let roam = 0;
  let wasTravelling = false;
  let usedSolution = 0;
  let usedRecovery = 0;
  let appliedShell = null;
  let appliedHidden = '';
  let paintKey = '';
  let pulse = 0;
  const marks = { fault: new Set(), hover: null, selected: null };
  const lift = { brush: 0, squeegee: 0 };
  const emissiveMeshes = new Map();
  const box = new THREE.Box3();
  const colours = { hover: new THREE.Color(COLORS.hover), selected: new THREE.Color(COLORS.selected), fault: new THREE.Color(COLORS.fault) };

  const meshesOf = (id) => {
    if (!emissiveMeshes.has(id)) {
      const list = [];
      parts.get(id).traverse((node) => {
        if (node.isMesh && node.material?.emissive) {
          list.push(node);
        }
      });
      emissiveMeshes.set(id, list);
    }
    return emissiveMeshes.get(id);
  };

  /** Glow the parts that are hovered, selected or marked by a fault. */
  function paint(wave = 1) {
    parts.forEach((_group, id) => {
      const fault = marks.fault.has(id);
      let colour = null;
      let strength = 0;
      if (fault) {
        colour = colours.fault;
        strength = 0.3 + 0.55 * wave;
      } else if (id === marks.hover) {
        colour = colours.hover;
        strength = 0.45;
      } else if (id === marks.selected) {
        colour = colours.selected;
        strength = 0.25;
      }
      meshesOf(id).forEach((node) => {
        if (colour) {
          node.material.emissive.copy(colour);
        } else {
          node.material.emissive.setRGB(0, 0, 0);
        }
        node.material.emissiveIntensity = colour ? strength : 0;
      });
    });
  }

  const idsOf = (ids) => (Array.isArray(ids) ? ids : [ids]).filter((id) => parts.has(id));
  function repaint() {
    paintKey = '';
  }

  function setOpening(value) {
    if (Number.isFinite(value)) {
      goal = Math.min(OPENING.max, Math.max(OPENING.min, value)) / 100;
    }
  }

  const openingNow = () => springs.reduce((sum, spring) => sum + spring.value, 0) / springs.length;

  function applyLayout(hiddenLayers) {
    groups.forEach((group) => {
      const f = springs[group.userData.layer].value;
      group.position.copy(group.userData.base).addScaledVector(group.userData.offset, f);
      group.position.y += group.userData.lift;
    });
    const hiddenKey = hiddenLayers.join();
    if (hiddenKey !== appliedHidden) {
      appliedHidden = hiddenKey;
      groups.forEach((group) => {
        group.visible = !hiddenLayers.includes(group.userData.layer);
      });
    }
  }

  /**
   * Move everything by dt seconds toward `state`. `reduced` snaps instead of gliding and stops the driving, spinning and drifting.
   * Returns true while something still moves, so the frame loop knows to ask for another frame.
   */
  function update(state, dt = 1 / 60, { reduced = false } = {}) {
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.05) : 0;
    setOpening(state.opening);
    let moving = false;
    springs.forEach((spring, layer) => {
      if (spring.step(step, waveFactor(layer, goal), reduced)) {
        moving = true;
      }
    });
    const opening = openingNow();
    const parked = opening < OPENING.parked;
    const result = operatingResult(state);

    // brush and squeegee rise off the floor when lifted
    ['brush', 'squeegee'].forEach((name) => {
      const wanted = (name === 'brush' ? state.brushDown : state.squeegeeDown) ? 0 : (name === 'brush' ? CONTACT.brushLift : CONTACT.squeegeeLift);
      const next = reduced ? wanted : lift[name] + (wanted - lift[name]) * (1 - Math.exp(-step * CONTACT.ease));
      if (Math.abs(wanted - next) > 0.0005) {
        moving = true;
        lift[name] = next;
      } else {
        lift[name] = wanted;
      }
      parts.get(name).userData.lift = lift[name];
    });
    applyLayout(state.hiddenLayers);

    // the cutaway
    if (appliedShell !== state.seeInside) {
      appliedShell = state.seeInside;
      SHELL_PARTS.forEach((id) => ghost(parts.get(id), appliedShell, 0.09));
    }

    // driving, spinning and the floor
    const turning = result.travelling && !reduced;
    const travelling = turning && parked;
    const goalRoam = state.running && parked ? 1 : 0;
    roam = reduced ? goalRoam : roam + (goalRoam - roam) * (1 - Math.exp(-step * TRAVEL.roamEase));
    if (Math.abs(goalRoam - roam) > 0.002) {
      moving = true;
    }
    if (travelling && !wasTravelling) {
      travel = 0;
      usedSolution = 0;
      usedRecovery = 0;
      floorModel.reset();
    }
    wasTravelling = travelling;
    if (travelling) {
      const lap = Math.floor(travel / SCRUB_PATH.total);
      travel += step * TRAVEL.speed;
      if (Math.floor(travel / SCRUB_PATH.total) > lap) {
        floorModel.reset();
        usedSolution = 0;
        usedRecovery = 0;
      }
    }
    const target = travelling ? scrubPose(travel) : { x: 0, z: 0, yaw: 0 };
    const ease = reduced ? 1 : 1 - Math.exp(-step * (travelling ? TRAVEL.follow : TRAVEL.park));
    rig.position.x += (target.x - rig.position.x) * ease;
    rig.position.z += (target.z - rig.position.z) * ease;
    rig.rotation.y += (turnTo(rig.rotation.y, target.yaw) - rig.rotation.y) * ease;
    if (reduced) {
      rig.position.set(0, 0, 0);
      rig.rotation.y = 0;
    } else if (Math.abs(rig.position.x) > 0.002 || Math.abs(rig.position.z) > 0.002 || Math.abs(rig.rotation.y) > 0.002) {
      moving = true;
    }

    spinnerTurn(state, turning, step);
    floor.group.visible = parked;
    if (travelling) {
      const sin = Math.sin(rig.rotation.y);
      const cos = Math.cos(rig.rotation.y);
      if (result.scrubbing || result.wetting || result.recovering) {
        floorModel.clean(
          { x: rig.position.x + sin * TRAVEL.brushReach, z: rig.position.z + cos * TRAVEL.brushReach, r: TRAVEL.brushRadius },
          { x: rig.position.x - sin * TRAVEL.squeegeeReach, z: rig.position.z - cos * TRAVEL.squeegeeReach, yaw: rig.rotation.y, half: TRAVEL.squeegeeHalf, thick: TRAVEL.squeegeeThickness },
          { scrub: result.scrubbing, wetting: result.wetting, drying: result.recovering },
        );
      }
      if (result.wetting) {
        usedSolution = Math.min(1, usedSolution + (step * TRAVEL.speed) / SCRUB_PATH.total);
      }
      if (result.recovering) {
        usedRecovery = Math.min(1, usedRecovery + (step * TRAVEL.speed) / SCRUB_PATH.total);
      }
    }
    floor.update();
    tankLevels(parked);

    // flow paths
    flows.forEach((flow) => {
      flow.line.visible = state.flow;
      const on = result.flows[flow.name] && parked;
      flow.dots.forEach((item) => {
        item.dot.visible = on;
        if (on) {
          if (!reduced) {
            item.phase = (item.phase + step * FLOWS.speed) % 1;
          }
          flow.curve.getPointAt(item.phase, item.dot.position);
        }
      });
      if (on && !reduced) {
        moving = true;
      }
    });
    if (turning && state.running) {
      moving = true;
    }

    // glow
    const faulty = marks.fault.size > 0 && !reduced;
    if (faulty) {
      pulse += step * TIMING.pulse;
      moving = true;
    }
    const key = `${[...marks.fault]}|${marks.hover}|${marks.selected}`;
    if (faulty || key !== paintKey) {
      paintKey = key;
      paint(faulty ? 0.5 + 0.5 * Math.sin(pulse) : 1);
    }
    return moving;
  }

  function spinnerTurn(state, turning, step) {
    if (!turning) {
      return;
    }
    kit.spinners.forEach(({ object, axis, unit }) => {
      const on = unit === 'brush' ? state.functions.brush : state.functions.suction;
      if (on) {
        object.rotation[axis] += step * SPIN[unit === 'brush' ? 'brush' : 'fan'];
      }
    });
  }

  function tankLevels(parked) {
    const solutionGroup = parts.get('solution');
    const recoveryGroup = parts.get('recovery');
    const fresh = TANKS.solutionFull * (1 - TANKS.solutionUsed * usedSolution);
    const dirty = TANKS.recoveryBase + TANKS.recoveryGain * usedRecovery;
    tanks.solution.visible = parked && solutionGroup.visible;
    tanks.solution.scale.set(1.08, fresh, 1.38);
    tanks.solution.position.set(0, 1 - 0.44 + fresh / 2, 0.06);
    tanks.recovery.visible = parked && recoveryGroup.visible && dirty > TANKS.recoveryShowAbove;
    tanks.recovery.scale.set(1.05, dirty, 1.25);
    tanks.recovery.position.set(0, 1.67 - 0.18 + dirty / 2, -0.05);
  }

  // ---- where a part is, for labels and the camera (worked out once, with the machine parked and closed) ----
  rig.updateMatrixWorld(true);
  const anchors = new Map();
  parts.forEach((group, id) => {
    box.setFromObject(group);
    anchors.set(id, { centre: box.getCenter(new THREE.Vector3()).sub(group.position), radius: box.getSize(new THREE.Vector3()).length() / 2 });
  });

  return {
    root,
    parts,
    pickables: groups,
    floorModel,
    tracker,
    update,
    setOpening,
    /** Mark parts a fault points at (they pulse). Pass [] to clear. Unknown ids are ignored. */
    highlight(ids) {
      marks.fault = new Set(idsOf(ids ?? []));
      repaint();
    },
    setHover(id) {
      marks.hover = id && parts.has(id) ? id : null;
      repaint();
    },
    setSelected(id) {
      marks.selected = id && parts.has(id) ? id : null;
      repaint();
    },
    /** How much farther back the camera stands because the machine is open or driving (1 = closed and parked). */
    framing: () => 1 + openingNow() * CAMERA.openingFraming + roam * CAMERA.travelFraming,
    opening: openingNow,
    pose: () => ({ x: rig.position.x, z: rig.position.z, yaw: rig.rotation.y }),
    isVisible: (id) => {
      for (let node = parts.get(id); node; node = node.parent) {
        if (!node.visible) {
          return false;
        }
      }
      return parts.has(id);
    },
    /** The middle of a part in the world, as it is now. */
    centreOf(id, target = new THREE.Vector3()) {
      if (!parts.has(id)) {
        return null;
      }
      rig.updateMatrixWorld(true);
      return rig.localToWorld(target.copy(parts.get(id).position).add(anchors.get(id).centre));
    },
    /** The middle of a part once the slider has settled at `opening` (0-100), for flying the camera there. */
    settledCentre(id, opening = goal * 100, target = new THREE.Vector3()) {
      if (!parts.has(id)) {
        return null;
      }
      const group = parts.get(id);
      const f = waveFactor(group.userData.layer, opening / 100);
      return target.copy(group.userData.base).addScaledVector(group.userData.offset, f).add(anchors.get(id).centre).add(rig.position);
    },
    radiusOf: (id) => (parts.has(id) ? anchors.get(id).radius : 0),
    dispose() {
      marks.fault.clear();
      emissiveMeshes.clear();
      tracker.disposeAll();
    },
  };
}
