import VacuumScene from '../StageScene.js';
import { pose } from '../TaskScene.js';
import { TRAY, SINK, RACK, SINK_FLOOR, LEVER, DRIP_FLOOR, SHAPE, approach, buildFilter, buildTap, buildFurniture, buildStream, buildAir, buildDrips } from './FilterModels.js';

/**
 * The lesson scene of the weekly filter wash (the Junior 103 textile basket filter; a task id of "wet-filter" shows the caged filter).
 * Ported from the reference (sim3d/tasks/filter.js, filter-care.js): isolate, release the clips, park the head, lift the filter to the
 * tray, confirm it is washable, tap on, rinse in the sink, tap off, drying rack, air-drying preview, confirm dry, refit, head back, clips.
 * The wet work is on the left (tray, sink, rack) and the dry side on the right (stool); the wall socket is between them, well away from
 * the water. Everything is procedural. The machine, the plug, the clips and the head come from VacuumScene.
 *
 * Parts: filter (places tank, tray, sink, rack), tap (the lever: off, on), plus the parts of VacuumScene.
 * Zones: rest, head (VacuumScene) and tray, sink, rack, machine.
 */

const FOCUS = Object.freeze({
  remove: { c: [-0.25, 0.28], w: 0.56, h: 0.44 },
  inspect: { c: [-0.5, 0.16], w: 0.4, h: 0.32 },
  wash: { c: [-0.85, 0.5], w: 0.55, h: 0.42 },
  drain: { c: [-0.65, 0.5], w: 0.66, h: 0.42 },
  dry: { c: [-0.3, 0.7], w: 0.4, h: 0.4 },
  'check-dry': { c: [-0.3, 0.7], w: 0.4, h: 0.4 },
  fit: { c: [-0.15, 0.5], w: 0.5, h: 0.46 },
  open: { c: [0.2, 0.46], w: 0.6, h: 0.42 },
});

const LABELS = { filter: 'the filter', tap: 'the tap lever' };
const ZONE_LABELS = { tray: 'on the tray', sink: 'into the sink, under the water', rack: 'on the drying rack', machine: 'into the tank' };
const CHOICE_PHASES = ['inspect', 'dry', 'check-dry'];

export default class FilterScene extends VacuumScene {
  #wet = null;
  #goal = { water: 0, dust: 1, wet: 0, air: 0 };
  #level = { water: 0, dust: 1, wet: 0, air: 0 };
  #effectAir = 0;
  #dripping = false;
  #colors = null;
  #filter = null;
  #base = null;

  /** True for the caged filter of the wet-and-dry model (task id "wet-filter"). */
  get caged() {
    return this.task?.id === 'wet-filter';
  }

  get shape() {
    return this.caged ? SHAPE.caged : SHAPE.textile;
  }

  /** What the water, dust, wetness and air are showing right now (0..1), and whether the filter can be seen. For tests and debugging. */
  get visuals() {
    return { ...this.#level, filterVisible: this.#filter?.group.visible ?? false };
  }

  build(THREE, scene, tracker) {
    super.build(THREE, scene, tracker);
    const { depth, rim } = this.shape;
    const area = new THREE.Group();
    area.name = 'filter-wash-area';
    buildFurniture(THREE, area);
    const tap = buildTap(THREE, area);
    const water = buildStream(THREE, area);
    const air = buildAir(THREE, area);
    const drips = buildDrips(THREE, area);
    scene.add(area);
    tracker.track(area);

    const filter = buildFilter(THREE, this.caged);
    scene.add(filter.group);
    scene.add(tap.lever);
    this.#filter = filter;
    this.#wet = { water, air, drips };
    this.#base = new THREE.Vector3();
    this.#colors = { dry: filter.fabric.color.clone(), wet: filter.fabric.color.clone().multiplyScalar(0.7) };

    this.addPart('tap', {
      group: tap.lever, materials: tap.materials, anchor: [0, 0.018, 0.062], initial: 'off',
      places: { off: pose(LEVER), on: pose(LEVER, [0, 0.95, 0]) },
    });
    this.addPart('filter', {
      group: filter.group, materials: filter.materials, anchor: [0, 0, rim], initial: 'tank',
      places: {
        tank: pose([0, 0.398, 0]),
        tray: pose([TRAY[0], 0.035 + depth, TRAY[2]], [0, 0.4, 0]),
        sink: pose([SINK[0], SINK_FLOOR + depth, SINK[2] + 0.01], [0, 0.3, 0]),
        rack: pose([RACK[0], RACK[1] + 0.005 + depth, RACK[2]], [0, 0.2, 0]),
      },
    });
    this.zones = {
      ...this.zones,
      tray: { x0: TRAY[0] - 0.22, x1: TRAY[0] + 0.22, y0: 0, y1: 0.62, z: TRAY[2], ring: { x: TRAY[0], y: 0.045, z: TRAY[2], rx: 0.2, rz: 0.16 } },
      sink: { x0: SINK[0] - 0.26, x1: SINK[0] + 0.26, y0: 0.3, y1: 0.95, z: SINK[2], ring: { x: SINK[0], y: SINK_FLOOR + 0.002, z: SINK[2], rx: 0.18, rz: 0.15 } },
      rack: { x0: RACK[0] - 0.22, x1: RACK[0] + 0.22, y0: 0.5, y1: 1.0, z: RACK[2], ring: { x: RACK[0], y: RACK[1] + 0.006, z: RACK[2], rx: 0.18, rz: 0.12 } },
      machine: { x0: -0.22, x1: 0.22, y0: 0.3, y1: 0.7, z: 0, ring: { x: 0, y: 0.408, z: 0, rx: 0.2, rz: 0.2 } },
    };
    this.#paint(0, 0, true);
  }

  dispose() {
    this.#wet = null;
    this.#filter = null;
    super.dispose();
  }

  // ---- showing a state -----------------------------------------------------------------------------------------------
  placesFor(state) {
    return { ...super.placesFor(state), filter: state.filter ?? 'tank', tap: state.waterOn ? 'on' : 'off' };
  }

  showState(state, { instant = false } = {}) {
    super.showState(state);
    this.#goal = {
      water: state.waterOn ? 1 : 0,
      dust: state.rinsed ? 0 : 1,
      wet: state.wet && !state.dryingPreview ? 1 : 0,
      air: state.dryingPreview && !state.dryConfirmed && state.filter === 'rack' ? 1 : 0,
    };
    this.#dripping = Boolean(state.wet) && !state.dryingPreview && state.filter !== 'tank';
    // inside the closed machine the filter cannot be seen, so it cannot be picked either
    this.#filter.group.visible = !(state.filter === 'tank' && !state.headOpen);
    if (instant) {
      this.#level = { ...this.#goal };
      this.#paint(0, 0, true);
    }
  }

  /** The air-drying preview of the lesson runs as an effect with no hands. */
  showEffect(effect) {
    this.#effectAir = effect?.name === 'dry' ? 1 : 0;
  }

  focusFor(state) {
    if (state?.complete) {
      return 'wide';
    }
    return FOCUS[state?.phase] ?? super.focusFor(state);
  }

  update(dt, time, reduced = false) {
    let moving = super.update(dt, time, reduced);
    const goal = { ...this.#goal, air: Math.max(this.#goal.air, this.#effectAir) };
    const level = this.#level;
    const next = {
      water: approach(level.water, goal.water, dt, 10, reduced),
      dust: approach(level.dust, goal.dust, dt, goal.dust < level.dust ? 0.75 : 2.5, reduced),
      wet: approach(level.wet, goal.wet, dt, goal.wet > level.wet ? 3 : 0.9, reduced),
      air: approach(level.air, goal.air, dt, 3, reduced),
    };
    const changed = Object.keys(next).some((key) => next[key] !== level[key]);
    this.#level = next;
    this.#paint(dt, time, reduced);
    moving = moving || changed || (!reduced && (next.water > 0.02 || next.air > 0.01));
    return this.#drip(dt, reduced) || moving;
  }

  #paint(_dt, time, reduced) {
    const { water, dust, wet, air } = this.#level;
    const filter = this.#filter;
    filter.dust.opacity = dust;
    filter.dust.visible = dust > 0.01;
    filter.fabric.color.lerpColors(this.#colors.dry, this.#colors.wet, wet);
    filter.fabric.roughness = 0.95 - 0.35 * wet;
    this.#wet.water.set(water, time, reduced);
    this.#wet.air.set(air, time, reduced);
  }

  #drip(dt, reduced) {
    const part = this.parts.get('filter');
    let source = null;
    if (!reduced && this.#dripping && this.#level.wet > 0.3) {
      part.group.updateMatrixWorld(true);
      this.#base.set(0, -this.shape.depth, 0).applyMatrix4(part.group.matrixWorld);
      source = { at: this.#base.toArray(), spread: this.shape.rim * 0.55, floor: part.held ? 0 : (DRIP_FLOOR[part.place] ?? 0), rate: part.held ? 1.6 : 1 };
    }
    return this.#wet.drips.update(dt, source);
  }

  // ---- the lesson ------------------------------------------------------------------------------------------------------
  script(frame, helpers) {
    const { scripts, anchorAt, places } = helpers;
    const shared = super.script(frame, helpers);
    if (shared) {
      return shared;
    }
    const action = frame.action ?? {};
    const before = places(frame.from);
    const after = places(frame.to);
    switch (action.type) {
      case 'remove':
      case 'wash':
      case 'rack':
      case 'fit':
        return scripts.carry({
          part: 'filter', from: anchorAt('filter', before.filter), to: anchorAt('filter', after.filter), lift: action.type === 'rack' ? 0.08 : 0.14,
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

  // ---- practice ----------------------------------------------------------------------------------------------------------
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
      default:
        return CHOICE_PHASES.includes(state.phase) ? null : super.targetPart(state);
    }
  }

  targetZone(state) {
    if (state.complete) {
      return null;
    }
    switch (state.phase) {
      case 'remove':
        return 'tray';
      case 'fit':
        return 'machine';
      case 'wash':
        return state.waterOn ? 'sink' : null;
      case 'drain':
        return state.waterOn ? null : 'rack';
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
    const zone = { remove: 'tray', wash: 'sink', drain: 'rack', fit: 'machine' }[state.phase];
    const type = { remove: 'remove', wash: 'wash', drain: 'rack', fit: 'fit' }[state.phase];
    return zone && ctx.inZone(zone) ? { type } : null;
  }

  label(id) {
    return LABELS[id] ?? super.label(id);
  }

  zoneLabel(zone) {
    return ZONE_LABELS[zone] ?? super.zoneLabel(zone);
  }

  missHint(state, id, ctx) {
    if (id === 'filter') {
      return {
        remove: 'Lift the filter by its rim and put it on the tray.',
        wash: 'Lower the filter into the sink, under the running water.',
        drain: 'Put the rinsed filter on the drying rack.',
        fit: 'Lower the dry filter into the tank.',
      }[state.phase] ?? super.missHint(state, id, ctx);
    }
    return super.missHint(state, id, ctx);
  }

  blockedHint(state, id) {
    if (state.complete) {
      return 'The sequence is complete.';
    }
    if (CHOICE_PHASES.includes(state.phase)) {
      return 'This step is a check. Use the buttons under the model.';
    }
    if (id === 'filter' && state.phase === 'wash') {
      return 'Turn on the tap first, then rinse the filter.';
    }
    if (id === 'filter' && state.phase === 'drain') {
      return 'Turn the tap off before moving the filter.';
    }
    return super.blockedHint(state, id);
  }
}

export { FilterScene };
