import { pose } from '../TaskScene.js';
import VacuumScene from '../StageScene.js';
import { DRY_COLOR, TRAY, SINK, SINK_FLOOR, LEVER, RACK, RACK_TRAY_Y, DEPTH, RIM, LIFT, level, buildFilter, buildTray, buildSink, buildRack, buildAirflow, buildStream, buildDrips } from './WetFilterModels.js';

/**
 * The 3D scene of the weekly wet-filter wash (Junior 429, task id "wet-filter"): the shared vacuum scene plus an inspection tray, a
 * utility sink with a tap, a drying rack and the caged filter. The wet work is on the left, the dry stool on the right.
 * Practice order (Tasks/WetFilter.js): plug, clips, head to the stool, filter to the tray, check it is washable, tap on, filter into the
 * sink, tap off, filter on the rack, air-drying preview, confirm dry, filter back in the tank, head back, clips.
 * These are teaching models: the picture does not predict a real drying time.
 */

const FOCUS = Object.freeze({
  tray: { c: [-0.25, 0.28], w: 0.5, h: 0.4 },
  inspect: { c: [-0.5, 0.2], w: 0.3, h: 0.24 },
  sink: { c: [-0.78, 0.46], w: 0.5, h: 0.42 },
  rack: { c: [-0.7, 0.5], w: 0.55, h: 0.42 },
  dry: { c: [-0.38, 0.58], w: 0.32, h: 0.3 },
  fit: { c: [-0.2, 0.5], w: 0.5, h: 0.42 },
});
const FOCUS_OF_PHASE = Object.freeze({ remove: 'tray', inspect: 'inspect', wash: 'sink', drain: 'rack', dry: 'dry', 'check-dry': 'dry', fit: 'fit' });
const LABELS = Object.freeze({ filter: 'the filter', tap: 'the tap lever' });
const ZONE_LABELS = Object.freeze({ tray: 'on the tray', sink: 'into the sink, under the water', rack: 'on the drying rack', machine: 'into the tank' });
const WET_COLOR = '#c8c6b6';


export default class WetFilterScene extends VacuumScene {
  #filter = null;
  #stream = null;
  #air = null;
  #drips = null;
  #levels = { dust: level(1), wet: level(0), water: level(0), air: level(0) };
  #stateAir = 0;
  #effectAir = 0;
  #dripping = false;
  #colors = null;

  build(THREE, scene, tracker) {
    super.build(THREE, scene, tracker);
    const set = new THREE.Group();
    set.name = 'wet-work-area';
    scene.add(set);
    buildTray(THREE, set);
    const sink = buildSink(THREE, set, scene);
    buildRack(THREE, set);
    this.#stream = buildStream(THREE, set, sink.spoutTip);
    this.#air = buildAirflow(THREE, set);
    tracker.track(set);
    this.#drips = buildDrips(THREE, scene);
    tracker.track(this.#drips.drops);
    this.addPart('tap', {
      group: sink.lever, materials: [sink.leverMaterial], anchor: [0, 0.018, 0.062], initial: 'off',
      places: { off: pose([...LEVER]), on: pose([...LEVER], [0, 0.95, 0]) },
    });
    this.#filter = buildFilter(THREE);
    scene.add(this.#filter.group);
    this.#colors = { dry: new THREE.Color(DRY_COLOR), wet: new THREE.Color(WET_COLOR) };
    this.addPart('filter', {
      group: this.#filter.group, materials: this.#filter.materials, anchor: [0, 0, RIM], initial: 'tank',
      places: {
        tank: pose([0, 0.398, 0]),
        tray: pose([TRAY.x, 0.035 + DEPTH, TRAY.z], [0, 0.4, 0]),
        sink: pose([SINK.x, SINK_FLOOR + DEPTH, SINK.z + 0.01], [0, 0.3, 0]),
        rack: pose([RACK.x, RACK.y + 0.005 + DEPTH, RACK.z], [0, 0.2, 0]),
      },
    });
    this.zones = {
      ...this.zones,
      tray: { x0: -0.72, x1: -0.28, y0: 0, y1: 0.44, z: TRAY.z, ring: { x: TRAY.x, y: 0.036, z: TRAY.z, rx: 0.2, rz: 0.16 } },
      sink: { x0: -1.3, x1: -0.8, y0: 0.3, y1: 0.8, z: SINK.z, ring: { x: SINK.x, y: SINK_FLOOR + 0.002, z: SINK.z, rx: 0.17, rz: 0.14 } },
      rack: { x0: -0.58, x1: -0.18, y0: 0.5, y1: 0.88, z: RACK.z, ring: { x: RACK.x, y: RACK.y + 0.006, z: RACK.z, rx: 0.16, rz: 0.1 } },
      machine: { x0: -0.19, x1: 0.19, y0: 0.3, y1: 0.62, z: 0, ring: { x: 0, y: 0.408, z: 0, rx: 0.2, rz: 0.2 } },
    };
  }

  dispose() {
    this.#filter = null;
    this.#stream = null;
    this.#air = null;
    this.#drips = null;
    super.dispose();
  }

  // ---- showing a state ---------------------------------------------------------------------------------------------------
  placesFor(state) {
    return { ...super.placesFor(state), filter: state.filter, tap: state.waterOn ? 'on' : 'off' };
  }

  showState(state, { instant = false } = {}) {
    super.showState(state);
    const { dust, wet, water, air } = this.#levels;
    dust.goal = state.rinsed ? 0 : 1;
    wet.goal = state.wet && !state.dryingPreview ? 1 : 0;
    water.goal = state.waterOn ? 1 : 0;
    this.#stateAir = state.dryingPreview && !state.dryConfirmed && state.filter === 'rack' ? 1 : 0;
    air.goal = Math.max(this.#stateAir, this.#effectAir);
    this.#dripping = Boolean(state.wet && !state.dryingPreview && state.filter !== 'tank');
    if (instant) {
      Object.values(this.#levels).forEach((item) => item.snap());
    }
    this.#paint(0, true);
  }

  /** The air-drying preview of the lesson: the air moves over the rack for the whole step. */
  showEffect(effect) {
    this.#effectAir = effect?.name === 'dry' ? 1 : 0;
    this.#levels.air.goal = Math.max(this.#stateAir, this.#effectAir);
  }

  /** What is drawn now, for tests: 0..1 levels and whether drops fall. */
  get look() {
    const { dust, wet, water, air } = this.#levels;
    return { dust: dust.value, wet: wet.value, water: water.value, air: air.value, dripping: this.#dripping };
  }

  focusFor(state) {
    const name = state?.complete ? null : FOCUS_OF_PHASE[state?.phase];
    return name ? FOCUS[name] : super.focusFor(state);
  }

  #paint(seconds, still) {
    const { dust, wet, water, air } = this.#levels;
    const filter = this.#filter;
    const stream = this.#stream;
    const curls = this.#air;
    filter.dust.opacity = 0.85 * dust.value;
    filter.dustSkin.visible = dust.value > 0.01;
    filter.media.color.lerpColors(this.#colors.dry, this.#colors.wet, wet.value);
    filter.media.roughness = 0.92 - 0.35 * wet.value;
    const running = water.value > 0.02;
    stream.column.visible = running;
    stream.splash.visible = running;
    if (running) {
      const wobble = still ? 1 : 1 + 0.04 * Math.sin(seconds * 23);
      stream.column.scale.set(water.value * wobble, 1, water.value * wobble);
      stream.material.opacity = 0.6 * water.value;
      const splash = still ? 1 : 1 + 0.25 * Math.sin(seconds * 31);
      stream.splash.scale.set(splash, 1, splash);
      stream.splashMaterial.opacity = 0.55 * water.value;
    }
    curls.curls.visible = air.value > 0.01;
    if (curls.curls.visible) {
      curls.material.opacity = 0.5 * air.value * (still ? 1 : 0.65 + 0.35 * Math.sin(seconds * 3));
      curls.curls.position.y = curls.home[1] + (still ? 0 : (seconds * 0.12) % 0.06);
    }
  }

  update(dt, time, reduced) {
    let moving = super.update(dt, time, reduced);
    const seconds = time / 1000;
    const k = reduced ? Infinity : dt;
    const { dust, wet, water, air } = this.#levels;
    const changed = [dust.step(k * (dust.goal < dust.value ? 0.75 : 2.5)), wet.step(k * (wet.goal > wet.value ? 2 : 0.6)), water.step(k * 8), air.step(k * 3)];
    this.#paint(seconds, reduced);
    let source = null;
    if (!reduced && this.#dripping && wet.value > 0.3) {
      const part = this.parts.get('filter');
      part.group.updateMatrixWorld(true);
      const base = new this.THREE.Vector3(0, -DEPTH, 0).applyMatrix4(part.group.matrixWorld);
      const floor = !part.held && part.place === 'sink' ? SINK_FLOOR : !part.held && part.place === 'rack' ? RACK_TRAY_Y : 0;
      source = { at: [base.x, base.y, base.z], spread: RIM * 0.55, floor, rate: part.held ? 1.6 : 1 };
    }
    const falling = this.#drips.update(dt, source);
    const flowing = !reduced && (water.value > 0.02 || air.value > 0.01);
    moving = moving || changed.some(Boolean) || falling || flowing;
    return moving;
  }

  // ---- the lesson: how a hand shows each step ---------------------------------------------------------------------------
  script(frame, helpers) {
    const shared = super.script(frame, helpers);
    if (shared) {
      return shared;
    }
    const { scripts, anchorAt, places } = helpers;
    const action = frame.action ?? {};
    const before = places(frame.from);
    const after = places(frame.to);
    switch (action.type) {
      case 'remove':
      case 'wash':
      case 'rack':
      case 'fit':
        return scripts.carry({
          part: 'filter', from: anchorAt('filter', before.filter), to: anchorAt('filter', after.filter), lift: LIFT[action.type],
          hands: [{ side: action.type === 'fit' ? 'right' : 'left', attach: [0, 0, 0] }],
        });
      case 'tap':
        return scripts.press({ part: 'tap', point: anchorAt('tap', before.tap), side: 'left' });
      case 'inspect':
        return scripts.look({ point: anchorAt('filter', 'tray'), side: 'right', choice: action.choice ?? 'washable' });
      case 'dry':
        return scripts.effect({ name: 'dry', choice: 'dry' });
      case 'confirm-dry':
        return scripts.look({ point: anchorAt('filter', 'rack'), side: 'right', choice: 'dry' });
      default:
        return null;
    }
  }

  // ---- practice ---------------------------------------------------------------------------------------------------------
  get carry() {
    return [...super.carry, 'filter'];
  }

  get press() {
    return [...super.press, 'tap'];
  }

  canGrab(state, id) {
    if (state.complete) {
      return false;
    }
    switch (id) {
      case 'filter':
        return state.phase === 'remove' || (state.phase === 'wash' && state.waterOn) || (state.phase === 'drain' && !state.waterOn)
          || (state.phase === 'fit' && state.dryConfirmed && !state.wet);
      case 'tap':
        return (state.phase === 'wash' && !state.waterOn) || (state.phase === 'drain' && state.waterOn);
      default:
        return super.canGrab(state, id);
    }
  }

  targetPart(state) {
    if (state.complete) {
      return null;
    }
    switch (state.phase) {
      case 'remove':
      case 'fit':
        return 'filter';
      case 'wash':
        return state.waterOn ? 'filter' : 'tap';
      case 'drain':
        return state.waterOn ? 'tap' : 'filter';
      case 'inspect':
      case 'dry':
      case 'check-dry':
        return null; // answered with the step buttons
      default:
        return super.targetPart(state);
    }
  }

  targetZone(state) {
    if (state.complete) {
      return null;
    }
    switch (state.phase) {
      case 'remove':
        return 'tray';
      case 'wash':
        return state.waterOn ? 'sink' : null;
      case 'drain':
        return state.waterOn ? null : 'rack';
      case 'fit':
        return 'machine';
      default:
        return super.targetZone(state);
    }
  }

  pressAction(state, id) {
    return id === 'tap' ? { type: 'tap' } : super.pressAction(state, id);
  }

  release(state, id, ctx) {
    if (id !== 'filter') {
      return super.release(state, id, ctx);
    }
    const drops = { remove: ['tray', 'remove'], wash: ['sink', 'wash'], drain: ['rack', 'rack'], fit: ['machine', 'fit'] }[state.phase];
    return drops && ctx.inZone(drops[0]) ? { type: drops[1] } : null;
  }

  label(id) {
    return LABELS[id] ?? super.label(id);
  }

  zoneLabel(zone) {
    return ZONE_LABELS[zone] ?? super.zoneLabel(zone);
  }

  missHint(state, id, ctx) {
    if (id === 'filter' && state.phase === 'wash') {
      return 'Lower the filter into the sink, under the running water.';
    }
    return super.missHint(state, id, ctx);
  }

  blockedHint(state, id) {
    if (id === 'filter') {
      if (state.phase === 'wash') {
        return 'See the checklist: confirm washable media and turn on clean water before rinsing. Press the tap lever first.';
      }
      if (state.phase === 'drain') {
        return 'See the checklist: turn the tap off before moving the filter to the rack.';
      }
      if (state.phase === 'fit') {
        return 'Refitting is blocked until the rinsed filter is completely dry and the tap is off.';
      }
      if (state.phase === 'inspect') {
        return 'See the checklist: check the media first. Use the step buttons to answer.';
      }
    }
    if (id === 'tap' && ['isolate', 'release', 'open', 'remove', 'inspect'].includes(state.phase)) {
      return 'See the checklist: remove and inspect the filter before using water.';
    }
    if (id === 'tap' && state.phase === 'drain') {
      return 'Water is already off. Move the rinsed filter to the drying rack.';
    }
    return this.targetPart(state) || state.complete ? super.blockedHint(state, id) : 'See the checklist for the next step.';
  }
}
