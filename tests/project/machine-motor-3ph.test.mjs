import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createDom } from './helpers/dom.mjs';
import Store from '../../Custom-Script/Components/Shared/Store.js';
import { layerOf } from '../../Custom-Script/Components/Shared/Layers.js';
import { assertMachine } from '../../Custom-Script/Services/Contracts.js';
import * as CONFIG from '../../Custom-Script/Components/Motor3Phase/Motor3PhaseConfig.js';
import { calculateMotor, createInitialState, createReducer, isPartVisible, statusOf, validateInput } from '../../Custom-Script/Components/Motor3Phase/Motor3PhaseState.js';
import { buildScene } from '../../Custom-Script/Components/Motor3Phase/Motor3PhaseScene.js';

const read = (path) => JSON.parse(readFileSync(new URL(`../../Data/${path}`, import.meta.url), 'utf8'));
const machine = assertMachine(read('Machines/motor-3ph.json'));
const maintenance = read('Maintenance/motor-3ph.json');
const guide = read('Guide/motor-3ph.json');

let dom;
let Motor3Phase;
before(async () => {
  dom = createDom('<!doctype html><body></body>');
  Motor3Phase = (await import('../../Custom-Script/Components/Motor3Phase/Motor3Phase.js')).default;
});
after(() => dom.close());

const newStore = () => new Store(createReducer(machine), () => createInitialState(machine));
const run = (store, ...actions) => actions.map((action) => store.dispatch(action));
const refused = (store, action) => {
  const before = store.getState();
  const result = store.dispatch(action);
  assert.equal(result.ok, false, `${JSON.stringify(action)} should be refused`);
  assert.equal(store.getState(), before, 'a refused action leaves the state exactly as it was');
  return result.reason;
};
const powered = () => {
  const store = newStore();
  run(store, { type: 'connect', on: true }, { type: 'run', on: true });
  assert.equal(store.getState().running, true);
  return store;
};

// ---- the data and the config agree ------------------------------------------------------------------------------
test('the motor data is a valid machine with 14 parts and the inputs the lab needs', () => {
  assert.equal(machine.parts.length, 14);
  assert.deepEqual(machine.inputs.map((input) => input.key), ['frequency', 'poles', 'slip', 'airgap', 'sequence', 'supply']);
});

test('the config lists exactly the parts in the data, and its layers agree with the shared layer table', () => {
  assert.deepEqual([...CONFIG.PART_IDS].sort(), machine.parts.map((part) => part.id).sort());
  CONFIG.PART_IDS.forEach((id) => {
    assert.equal(CONFIG.PART_LAYERS[id], layerOf('motor-3ph', id), `${id} layer`);
    assert.ok(CONFIG.LAYOUT[id], `${id} has a place`);
    assert.ok(CONFIG.LABEL_ANCHORS[id], `${id} has a label spot`);
  });
});

// ---- the calculation ---------------------------------------------------------------------------------------------
test('four poles at 50 Hz give a 1500 rpm field, and 4 percent slip leaves the rotor at 1440 rpm', () => {
  const calc = calculateMotor(createInitialState(machine).inputs);
  assert.equal(calc.synchronous, 1500);
  assert.equal(calc.speed, 1440);
  assert.equal(calc.slipSpeed, 60);
  assert.ok(Math.abs(calc.rotorFrequency - 2) < 1e-9);
  assert.ok(Math.abs(calc.copper - 40) < 1e-9);
  assert.ok(Math.abs(calc.converted - 960) < 1e-9);
  assert.equal(calc.direction, 1);
});

test('more poles slow the field, and a higher frequency speeds it up', () => {
  const base = createInitialState(machine).inputs;
  assert.equal(calculateMotor({ ...base, poles: 2, frequency: 60 }).synchronous, 3600);
  assert.equal(calculateMotor({ ...base, poles: 6 }).synchronous, 1000);
  assert.equal(calculateMotor({ ...base, poles: 8, frequency: 25 }).synchronous, 375);
});

test('swapping two phases (ACB) turns the motor the other way, and a lost phase gives no steady speed', () => {
  const base = createInitialState(machine).inputs;
  const reverse = calculateMotor({ ...base, sequence: 'ACB' });
  assert.equal(reverse.direction, -1);
  assert.ok(reverse.fieldRate < 0 && reverse.rotorRate < 0);
  assert.ok(Math.abs(reverse.rotorRate / reverse.fieldRate - 0.96) < 1e-9, 'the rotor turns at 96 percent of the field');
  const lost = calculateMotor({ ...base, supply: 'lost' });
  assert.equal(lost.canRun, false);
  assert.equal(lost.speed, 0);
  assert.equal(lost.rotorRate, 0);
});

// ---- the reducer -------------------------------------------------------------------------------------------------
test('the machine starts assembled, off and simple', () => {
  const state = newStore().getState();
  assert.equal(state.opening, 0);
  assert.equal(state.running, false);
  assert.equal(state.connected, false);
  assert.equal(state.selected, null);
  assert.deepEqual(state.hiddenLayers, []);
  assert.equal(statusOf(state), 'Stopped');
});

test('only parts and faults in the data can be chosen', () => {
  const store = newStore();
  assert.equal(store.dispatch({ type: 'select', id: 'rotor' }).ok, true);
  assert.equal(store.getState().selected, 'rotor');
  refused(store, { type: 'select', id: 'flux-capacitor' });
  refused(store, { type: 'select', id: undefined });
  assert.equal(store.dispatch({ type: 'select', id: null }).ok, true);
  assert.equal(store.dispatch({ type: 'fault', id: 'de-bearing-1-5' }).ok, true);
  refused(store, { type: 'fault', id: 'made-up' });
});

test('the opening must be a real number from 0 to 100', () => {
  const store = newStore();
  [Number.NaN, Infinity, -1, 100.5, '50', null, undefined].forEach((value) => refused(store, { type: 'opening', value }));
  assert.equal(store.dispatch({ type: 'opening', value: 35 }).state.opening, 35);
  assert.equal(store.dispatch({ type: 'opening', value: 0 }).state.opening, 0);
});

test('opening a powered machine switches it off and disconnects it, and says so', () => {
  const store = powered();
  const { state } = store.dispatch({ type: 'opening', value: 20 });
  assert.equal(state.running, false);
  assert.equal(state.connected, false);
  assert.match(state.notice, /switches the virtual supply off/);
});

test('the supply cannot be connected, or the motor started, while the model is open', () => {
  const store = newStore();
  store.dispatch({ type: 'opening', value: 70 });
  assert.match(refused(store, { type: 'connect', on: true }), /Assemble/);
  assert.match(refused(store, { type: 'run', on: true }), /Assemble/);
});

test('the motor starts only when it is connected, and disconnecting stops it', () => {
  const store = newStore();
  assert.match(refused(store, { type: 'run', on: true }), /Connect/);
  store.dispatch({ type: 'connect', on: true });
  assert.equal(store.getState().running, false, 'connected is not the same as running');
  assert.equal(store.dispatch({ type: 'run', on: true }).state.running, true);
  const off = store.dispatch({ type: 'connect', on: false }).state;
  assert.equal(off.running, false);
  assert.equal(off.connected, false);
});

test('a lost phase stops a running motor and stops it starting again', () => {
  const store = powered();
  const { state } = store.dispatch({ type: 'input', key: 'supply', value: 'lost' });
  assert.equal(state.running, false);
  assert.match(state.notice, /tripped/);
  assert.match(refused(store, { type: 'run', on: true }), /phase-loss/);
  assert.equal(store.dispatch({ type: 'input', key: 'supply', value: 'healthy' }).ok, true);
  assert.equal(store.dispatch({ type: 'run', on: true }).state.running, true);
});

test('experiment inputs refuse numbers outside the range or off the step, and unknown keys and choices', () => {
  const store = newStore();
  [
    { key: 'frequency', value: 24 }, { key: 'frequency', value: 61 }, { key: 'frequency', value: Number.NaN }, { key: 'frequency', value: 50.5 },
    { key: 'slip', value: 0 }, { key: 'slip', value: 10.5 }, { key: 'slip', value: 4.2 }, { key: 'slip', value: '4' },
    { key: 'poles', value: 3 }, { key: 'poles', value: '4' }, { key: 'sequence', value: 'BAC' }, { key: 'supply', value: 'maybe' },
    { key: 'airgap', value: 50 }, { key: 'airgap', value: 5100 }, { key: 'airgap', value: Infinity }, { key: 'torque', value: 1 },
  ].forEach(({ key, value }) => refused(store, { type: 'input', key, value }));
  const good = store.dispatch({ type: 'input', key: 'slip', value: 6.5 }).state;
  assert.equal(good.inputs.slip, 6.5);
  assert.equal(store.dispatch({ type: 'input', key: 'poles', value: 6 }).state.inputs.poles, 6);
  assert.equal(store.dispatch({ type: 'input', key: 'sequence', value: 'ACB' }).state.inputs.sequence, 'ACB');
});

test('every input can reach both ends of its range', () => {
  machine.inputs.filter((input) => input.type === 'range').forEach((input) => {
    assert.equal(validateInput(input, input.min), null, `${input.key} min`);
    assert.equal(validateInput(input, input.max), null, `${input.key} max`);
  });
});

test('inputs can be put back to the documented example', () => {
  const store = newStore();
  run(store, { type: 'input', key: 'slip', value: 8 }, { type: 'input', key: 'frequency', value: 60 });
  const { state } = store.dispatch({ type: 'inputs-reset' });
  assert.deepEqual(state.inputs, createInitialState(machine).inputs);
});

test('layers must be a list of layers 0 to 3, and the list is kept sorted and without repeats', () => {
  const store = newStore();
  [[4], [-1], [1.5], ['0'], 'all', null, [Number.NaN]].forEach((hidden) => refused(store, { type: 'layers', hidden }));
  assert.deepEqual(store.dispatch({ type: 'layers', hidden: [2, 0, 2] }).state.hiddenLayers, [0, 2]);
});

test('toggles and the guide only take proper values', () => {
  const store = newStore();
  refused(store, { type: 'cutaway', on: 'yes' });
  refused(store, { type: 'labels' });
  assert.equal(store.dispatch({ type: 'cutaway', on: true }).state.cutaway, true);
  refused(store, { type: 'guide', playing: true, kind: 'dance' });
  assert.equal(store.dispatch({ type: 'guide', playing: true, kind: 'machine' }).state.guide.kind, 'machine');
  assert.equal(store.dispatch({ type: 'guide', playing: false }).state.guide.kind, null);
});

test('starting an inspection isolates the motor and keeps it off until the inspection ends', () => {
  const store = powered();
  refused(store, { type: 'inspection-focus', part: 'cowl' });
  const { state } = store.dispatch({ type: 'inspection', active: true });
  assert.equal(state.running, false);
  assert.equal(state.connected, false);
  assert.equal(statusOf(state), 'Inspecting');
  assert.match(refused(store, { type: 'connect', on: true }), /inspection/);
  assert.match(refused(store, { type: 'run', on: true }), /inspection/);
  refused(store, { type: 'inspection-focus', part: 'nothing' });
  assert.equal(store.dispatch({ type: 'inspection-focus', part: 'cowl' }).state.inspection.focus, 'cowl');
  assert.equal(store.dispatch({ type: 'inspection-focus', part: 'overview' }).state.inspection.focus, null);
  store.dispatch({ type: 'inspection', active: false });
  assert.equal(store.dispatch({ type: 'connect', on: true }).ok, true);
});

test('quiz answers are counted, and a right answer is remembered until reset', () => {
  const store = newStore();
  refused(store, { type: 'quiz', correct: 'yes' });
  store.dispatch({ type: 'quiz', correct: false });
  const { state } = store.dispatch({ type: 'quiz', correct: true });
  assert.deepEqual(state.quiz, { attempts: 2, solved: true });
  assert.deepEqual(store.dispatch({ type: 'quiz-reset' }).state.quiz, { attempts: 0, solved: false });
});

test('reset returns everything to the start, and unknown actions are refused', () => {
  const store = powered();
  run(store, { type: 'select', id: 'rotor' }, { type: 'cutaway', on: true }, { type: 'input', key: 'slip', value: 9 }, { type: 'layers', hidden: [0] });
  assert.deepEqual(store.dispatch({ type: 'reset' }).state, createInitialState(machine));
  refused(store, { type: 'explode-everything' });
  refused(store, null);
});

test('a part inside the shell cannot be seen until the head is open, the shell is see-through or hidden', () => {
  const state = createInitialState(machine);
  assert.equal(isPartVisible(state, 'rotor'), false);
  assert.equal(isPartVisible(state, 'frame'), true);
  assert.equal(isPartVisible({ ...state, opening: 35 }, 'rotor'), true);
  assert.equal(isPartVisible({ ...state, cutaway: true }, 'windings'), true);
  assert.equal(isPartVisible({ ...state, hiddenLayers: [0] }, 'stator'), true);
  assert.equal(isPartVisible({ ...state, hiddenLayers: [3] }, 'rotor'), false);
});

// ---- the scene (real three, no WebGL) ----------------------------------------------------------------------------
const settle = (scene, state) => scene.update(state, 0, { snap: true });
const meshesOf = (node) => {
  const found = [];
  node.traverse((object) => object.isMesh && found.push(object));
  return found;
};

test('every part in the data has a model in the scene, and each can be picked by its own id', () => {
  const scene = buildScene(THREE, { machine });
  machine.parts.forEach((part) => {
    assert.ok(scene.parts.get(part.id)?.isObject3D, `${part.id} has a model`);
    assert.ok(scene.pickables.some((mesh) => mesh.userData.part === part.id), `${part.id} can be picked`);
  });
  scene.pickables.forEach((mesh) => assert.ok(scene.parts.has(mesh.userData.part)));
  scene.dispose();
});

test('a scene for data with a part it cannot draw refuses to build', () => {
  assert.throws(() => buildScene(THREE, { machine: { ...machine, parts: [...machine.parts, { id: 'turbo', name: 'Turbo', body: 'x' }] } }), /turbo/);
  assert.throws(() => buildScene(THREE, {}), TypeError);
});

test('opening the model lifts the shell first and the base parts last, and closing puts everything back', () => {
  const scene = buildScene(THREE, { machine });
  const start = CONFIG.PART_IDS.map((id) => scene.parts.get(id).position.clone());
  const frame = scene.parts.get('frame');
  const base = createInitialState(machine);
  settle(scene, { ...base, opening: 35 });
  assert.ok(frame.position.y > start[0].y + 1.7, 'the frame is clear of the stator at head open');
  assert.equal(scene.parts.get('feet').position.y, start[CONFIG.PART_IDS.indexOf('feet')].y, 'the feet have not moved yet');
  settle(scene, { ...base, opening: 100 });
  assert.ok(scene.parts.get('rotor').position.z > 1.3, 'the rotor slides out when exploded');
  assert.ok(scene.parts.get('fan').position.x > 3, 'the fan moves along the shaft');
  const halves = scene.parts.get('endshields').children;
  assert.ok(halves[0].position.x < -1.5 && halves[1].position.x > 1.5, 'the end shields spread apart');
  settle(scene, { ...base, opening: 0 });
  CONFIG.PART_IDS.forEach((id, index) => assert.ok(scene.parts.get(id).position.distanceTo(start[index]) < 1e-9, `${id} is back`));
  scene.dispose();
});

test('the layers settle one after another while the slider moves, not all at once', () => {
  const scene = buildScene(THREE, { machine });
  const base = createInitialState(machine);
  scene.update({ ...base, opening: 100 }, 0.1);
  const done = (id) => scene.parts.get(id).position.distanceTo(new THREE.Vector3(...CONFIG.LAYOUT[id].at)) / new THREE.Vector3(...CONFIG.LAYOUT[id].offset).length();
  assert.ok(done('frame') > done('stator'), 'the shell leads');
  assert.ok(done('stator') > done('rotor'), 'the heavy inner parts follow');
  let moving = true;
  for (let i = 0; i < 600 && moving; i += 1) {
    moving = scene.update({ ...base, opening: 100 }, 1 / 60);
  }
  assert.equal(moving, false, 'the scene comes to rest, so no frames are wasted');
  scene.dispose();
});

test('hiding a layer hides its parts, and the cutaway makes the shell and stator core see-through', () => {
  const scene = buildScene(THREE, { machine });
  const base = createInitialState(machine);
  settle(scene, { ...base, hiddenLayers: [0] });
  ['frame', 'cowl', 'terminal-box', 'endshields'].forEach((id) => assert.equal(scene.parts.get(id).visible, false, id));
  assert.equal(scene.parts.get('rotor').visible, true);
  settle(scene, { ...base, hiddenLayers: [] });
  assert.equal(scene.parts.get('frame').visible, true);
  const opacityOf = (id) => Math.min(...meshesOf(scene.parts.get(id)).map((mesh) => mesh.material.opacity));
  settle(scene, { ...base, cutaway: true });
  assert.ok(opacityOf('frame') < 0.2 && opacityOf('cowl') < 0.2 && opacityOf('stator') < 0.2);
  assert.equal(opacityOf('rotor'), 1, 'the rotor stays solid');
  assert.equal(opacityOf('windings'), 1, 'the coils stay solid');
  settle(scene, { ...base, cutaway: false });
  assert.equal(opacityOf('frame'), 1);
  scene.dispose();
});

test('highlighting glows the named parts only, and a fault outranks a selection', () => {
  const scene = buildScene(THREE, { machine });
  const glow = (id) => Math.max(...meshesOf(scene.parts.get(id)).filter((mesh) => mesh.material.emissive).map((mesh) => mesh.material.emissiveIntensity));
  scene.highlight(['rotor'], 'select');
  assert.ok(glow('rotor') > 0);
  assert.equal(glow('stator'), 0);
  const selectColour = meshesOf(scene.parts.get('rotor'))[0].material.emissive.getHex();
  scene.highlight(['rotor', 'shaft'], 'fault');
  assert.notEqual(meshesOf(scene.parts.get('rotor'))[0].material.emissive.getHex(), selectColour);
  assert.ok(glow('shaft') > 0);
  scene.highlight([], 'fault');
  assert.equal(meshesOf(scene.parts.get('rotor'))[0].material.emissive.getHex(), selectColour, 'the selection shows again');
  scene.highlight(null, 'select');
  assert.equal(glow('rotor'), 0);
  scene.highlight(['not-a-part'], 'hover');
  assert.throws(() => scene.highlight(['rotor'], 'sparkle'), RangeError);
  scene.dispose();
});

test('the rotating field and rotor follow the inputs: speed, slip, direction and poles', () => {
  const scene = buildScene(THREE, { machine });
  const base = { ...createInitialState(machine), connected: true, running: true };
  scene.update(base, 1);
  const calc = calculateMotor(base.inputs);
  assert.ok(Math.abs(scene.angles.field - calc.fieldRate) < 1e-9);
  assert.ok(scene.angles.rotor > 0 && scene.angles.rotor < scene.angles.field, 'the rotor lags the field');
  assert.ok(Math.abs(scene.angles.rotor / scene.angles.field - 0.96) < 1e-9);
  const rotorCage = meshesOf(scene.parts.get('rotor'))[0].parent;
  assert.equal(rotorCage.rotation.x, scene.angles.rotor);
  assert.equal(scene.parts.get('shaft').children[0].rotation.x, scene.angles.rotor, 'the shaft turns with the rotor');
  assert.equal(scene.root.getObjectByName('rotating-field').visible, true);

  const before = scene.angles.rotor;
  scene.update({ ...base, running: false }, 1);
  assert.equal(scene.angles.rotor, before, 'a stopped motor stops turning');
  assert.equal(scene.root.getObjectByName('rotating-field').visible, false);

  scene.update({ ...base, inputs: { ...base.inputs, sequence: 'ACB' } }, 1);
  assert.ok(scene.angles.rotor < before, 'the reverse sequence turns it back');

  const field = scene.root.getObjectByName('rotating-field');
  const shown = () => field.children.filter((node) => node.isMesh && node.visible).length;
  scene.update({ ...base, inputs: { ...base.inputs, poles: 6 } }, 0);
  assert.equal(shown(), 6);
  scene.update({ ...base, inputs: { ...base.inputs, poles: 2 } }, 0);
  assert.equal(shown(), 2);
  scene.dispose();
});

test('with reduced motion the motor shows its field but does not spin', () => {
  const scene = buildScene(THREE, { machine });
  const state = { ...createInitialState(machine), connected: true, running: true };
  const moving = scene.update(state, 1, { snap: true, still: true });
  assert.equal(moving, false);
  assert.equal(scene.angles.rotor, 0);
  assert.equal(scene.root.getObjectByName('rotating-field').visible, true);
  scene.dispose();
});

test('the status lamp and the supply leads show connected and running', () => {
  const scene = buildScene(THREE, { machine });
  const base = createInitialState(machine);
  const lamp = scene.parts.get('terminal-box').children.find((node) => node.isMesh && node.material.isMeshBasicMaterial);
  settle(scene, base);
  const off = lamp.material.color.getHex();
  settle(scene, { ...base, connected: true });
  const ready = lamp.material.color.getHex();
  settle(scene, { ...base, connected: true, running: true });
  const on = lamp.material.color.getHex();
  assert.equal(new Set([off, ready, on]).size, 3);
  scene.dispose();
});

test('dispose frees every geometry and material once, and leaves nothing tracked', () => {
  const scene = buildScene(THREE, { machine });
  const geometries = new Set();
  const materials = new Set();
  const calls = new Map();
  scene.root.traverse((object) => {
    if (object.geometry) {
      geometries.add(object.geometry);
    }
    [object.material].flat().filter(Boolean).forEach((material) => materials.add(material));
  });
  [...geometries, ...materials].forEach((resource) => {
    resource.addEventListener('dispose', () => calls.set(resource, (calls.get(resource) ?? 0) + 1));
  });
  assert.ok(geometries.size > 20 && materials.size > 20);
  assert.ok(scene.tracker.counts().geometries >= geometries.size - 3, 'the scene tracked what it made');
  scene.dispose();
  [...geometries, ...materials].forEach((resource) => assert.equal(calls.get(resource), 1, 'freed exactly once'));
  const counts = scene.tracker.counts();
  assert.equal(counts.geometries + counts.materials + counts.textures + counts.objects, 0);
  scene.dispose();
  [...geometries].forEach((resource) => assert.equal(calls.get(resource), 1, 'a second dispose frees nothing twice'));
});

test('the scene can place a label and a camera target for every part', () => {
  const scene = buildScene(THREE, { machine });
  machine.parts.forEach((part) => {
    [scene.centerOf(part.id), scene.anchorOf(part.id)].forEach((point) => {
      assert.ok(point && [point.x, point.y, point.z].every(Number.isFinite), `${part.id} point`);
    });
  });
  assert.equal(scene.centerOf('nope'), null);
  scene.dispose();
});

// ---- the page in jsdom -------------------------------------------------------------------------------------------
function fakeWorld() {
  const queue = [];
  let next = 1;
  const media = Object.assign(new EventTarget(), { matches: false });
  const renderer = {
    renders: 0, disposed: 0, shadowMap: { enabled: true },
    render() { this.renders += 1; }, dispose() { this.disposed += 1; }, setPixelRatio() {}, setSize() {},
  };
  const env = {
    raf: (cb) => { const id = next; next += 1; queue.push({ id, cb }); return id; },
    caf: (id) => { const i = queue.findIndex((item) => item.id === id); if (i >= 0) { queue.splice(i, 1); } },
    matchMedia: () => media,
    IntersectionObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
  };
  let clock = 0;
  return {
    renderer, env, queued: () => queue.length,
    frames(count = 1, ms = 16) {
      for (let i = 0; i < count; i += 1) {
        clock += ms;
        queue.splice(0).forEach((item) => item.cb(clock));
      }
    },
  };
}

// every listener added to a node and not removed again (the page must leave none)
function trackListeners() {
  const live = new Map();
  const proto = dom.window.EventTarget.prototype;
  const { addEventListener, removeEventListener } = proto;
  const keyOf = (type, fn, options) => `${type}|${typeof options === 'object' ? Boolean(options?.capture) : Boolean(options)}`;
  proto.addEventListener = function add(type, fn, options) {
    const own = live.get(this) ?? new Map();
    own.set(fn, [...(own.get(fn) ?? []).filter((k) => k !== keyOf(type, fn, options)), keyOf(type, fn, options)]);
    live.set(this, own);
    return addEventListener.call(this, type, fn, options);
  };
  proto.removeEventListener = function remove(type, fn, options) {
    const own = live.get(this);
    if (own?.has(fn)) {
      const left = own.get(fn).filter((k) => k !== keyOf(type, fn, options));
      if (left.length) { own.set(fn, left); } else { own.delete(fn); }
    }
    return removeEventListener.call(this, type, fn, options);
  };
  return {
    count: () => [...live.values()].reduce((sum, own) => sum + [...own.values()].reduce((s, keys) => s + keys.length, 0), 0),
    stop() { proto.addEventListener = addEventListener; proto.removeEventListener = removeEventListener; },
  };
}

async function mountPage(extra = {}) {
  const world = fakeWorld();
  const $host = dom.$('<div class="host"></div>').appendTo(dom.window.document.body);
  const ctx = { data: { getMaintenance: async () => maintenance, getGuide: async () => guide } };
  const component = new Motor3Phase({
    machine, ctx, three: THREE, maintenance, guide, narrator: {}, rigOptions: { createRenderer: () => world.renderer, env: world.env }, ...extra,
  });
  await component.mount($host);
  return { component, world, $host };
}
const key = (target, name, init = {}) => target.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }));
const body = () => dom.window.document.body;
const click = ($node) => $node.get(0).click();

test('the page opens simple: the model, three buttons and the guide, with the panels closed', async () => {
  const { component, $host } = await mountPage();
  assert.equal(component.shell.isOpen(), false);
  assert.equal($host.find('.machine-panels').prop('hidden'), true);
  // The three buttons are now the numbered guide tiles over the stage (View inside, Start the machine, then Experiment and Maintenance);
  // Connect virtual supply stays in the slim row under the stage.
  const names = $host.find('.guide-tile-button').map((_i, node) => node.textContent.trim()).get();
  assert.deepEqual(names, ['View inside', 'Start the machine', 'Experiment', 'Maintenance']);
  assert.deepEqual($host.find('.machine-operate button').map((_i, node) => node.textContent.trim()).get(), ['Connect virtual supply']);
  assert.ok($host.find('canvas').length === 1);
  assert.ok($host.find('.guide-toolbar button').length >= 3, 'the Machine Guide / Page Guide / Guide toolbar is there');
  assert.equal(component.view.rig.reducedMotion, false);
  component.destroy();
});

test('Connect then Start runs the motor, and opening the model switches it off', async () => {
  const { component, $host } = await mountPage();
  const start = $host.find('.machine-start');
  click(start);
  assert.equal(component.state.running, false, 'it will not start before the supply is connected');
  assert.match($host.find('.machine-status').text(), /Connect the virtual supply/);
  assert.equal(start.attr('aria-pressed'), 'false', 'the button shows what the machine really does');
  click($host.find('[data-m3p="connect"]'));
  assert.equal(component.state.connected, true);
  assert.equal(component.state.running, false);
  click(start);
  assert.equal(component.state.running, true);
  assert.equal(start.attr('aria-pressed'), 'true');
  click($host.find('[data-m3p="view"]'));
  assert.equal(component.state.opening, 70);
  assert.equal(component.state.running, false);
  assert.equal(component.state.connected, false);
  assert.match($host.find('.machine-status').text(), /switches the virtual supply off/);
  assert.equal($host.find('[data-m3p="view"]').text(), 'View outside');
  component.destroy();
});

test('keyboard shortcuts drive the opening: Up and Down step, Home assembles, End explodes, R resets, F opens the panels', async () => {
  const { component } = await mountPage();
  key(body(), 'ArrowUp');
  assert.equal(component.state.opening, 10);
  key(body(), 'ArrowUp');
  key(body(), 'ArrowDown');
  assert.equal(component.state.opening, 10);
  key(body(), 'End');
  assert.equal(component.state.opening, 100);
  key(body(), 'Home');
  assert.equal(component.state.opening, 0);
  key(body(), 'f');
  assert.equal(component.shell.isOpen(), true);
  key(body(), 'Escape');
  assert.equal(component.shell.isOpen(), false);
  key(body(), 'End');
  key(body(), 'r');
  assert.deepEqual(component.state, createInitialState(machine));
  component.destroy();
});

test('with the model in focus Up and Down open it instead of tilting the camera', async () => {
  const { component } = await mountPage();
  const canvas = component.view.canvas.get(0);
  const tilt = component.view.camera.getPose().elevation;
  key(canvas, 'ArrowUp');
  assert.equal(component.state.opening, 10);
  assert.equal(component.view.camera.getPose().elevation, tilt);
  key(canvas, 'ArrowLeft');
  assert.notEqual(component.view.camera.getPose().azimuth, CONFIG.CAMERA.pose.azimuth, 'Left still turns the camera');
  component.destroy();
});

test('keys typed in the experiment fields are left alone', async () => {
  const { component, $host } = await mountPage();
  const field = $host.find('[data-key="slip"] input.ep-number').get(0);
  key(field, 'Home');
  key(field, 'r');
  assert.equal(component.state.opening, 0);
  key(body(), 'End');
  key(field, 'r');
  assert.equal(component.state.opening, 100, 'R typed in a field does not reset the machine');
  component.destroy();
});

test('the teardown slider opens the model and the scene follows it frame by frame', async () => {
  const { component, world } = await mountPage();
  component.parts.teardown.change(100);
  assert.equal(component.state.opening, 100);
  const frame = component.scene.parts.get('frame');
  const start = frame.position.y;
  world.frames(120);
  assert.ok(frame.position.y > start + 1.7, 'the frame has lifted off');
  assert.ok(world.renderer.renders > 3);
  const rendered = world.renderer.renders;
  world.frames(5);
  world.frames(5);
  assert.equal(world.renderer.renders, rendered, 'nothing is drawn once everything has settled');
  component.destroy();
});

test('choosing a part in the list selects it, glows it on the model and shows its note', async () => {
  const { component, $host } = await mountPage();
  click($host.find('.part-row[data-part="rotor"]'));
  assert.equal(component.state.selected, 'rotor');
  const glows = component.scene.parts.get('rotor').children[0].children.some((mesh) => mesh.material.emissiveIntensity > 0);
  assert.equal(glows, true);
  assert.match($host.find('.part-notes').text(), /Squirrel-cage rotor/);
  assert.match($host.find('.part-detail, .part-panel').text(), /Conducting bars/);
  click($host.find('.part-row[data-part="overview"]'));
  assert.equal(component.state.selected, null, 'Whole machine clears the selection');
  component.destroy();
});

test('clicking a part on the model selects it, and pointing at it only names it', async () => {
  const { component, world, $host } = await mountPage();
  const canvas = component.view.canvas.get(0);
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 });
  component.view.camera.camera.updateMatrixWorld(true);
  const aim = { x: 400, y: 330 };
  const hit = component.view.picker.pick(aim);
  assert.ok(hit && component.machine.parts.some((part) => part.id === hit.id), 'the middle of the picture is a part');
  const mouse = (type, buttons = 0) => {
    const event = new dom.window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: aim.x, clientY: aim.y, buttons, button: 0 });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    Object.defineProperty(event, 'pointerType', { value: 'mouse' });
    canvas.dispatchEvent(event);
  };
  mouse('pointermove');
  world.frames(2);
  assert.equal($host.find('.m3p-hover').prop('hidden'), false, 'a name card follows the pointer');
  assert.match($host.find('.m3p-hover').text(), new RegExp(component.machine.parts.find((part) => part.id === hit.id).name));
  assert.equal(component.state.selected, null, 'pointing does not select');
  mouse('pointerdown', 1);
  mouse('pointerup');
  assert.equal(component.state.selected, hit.id);
  assert.equal(canvas.getAttribute('tabindex'), '0', 'the model can be reached by keyboard');
  component.destroy();
});

test('with reduced motion the teardown jumps to its end instead of animating', async () => {
  const world = fakeWorld();
  const media = world.env.matchMedia();
  media.matches = true;
  const { component } = await mountPage({ rigOptions: { createRenderer: () => world.renderer, env: world.env } });
  component.parts.teardown.change(100);
  world.frames(1);
  assert.ok(component.scene.parts.get('frame').position.y > 2.8, 'one frame is enough');
  component.destroy();
});

test('the fault finder lights the parts it names, and Clear puts the lights out', async () => {
  const { component, $host } = await mountPage();
  const glow = (id) => component.scene.parts.get(id).children.some((node) => (node.material?.emissiveIntensity ?? 0) > 0 || node.children.some((c) => (c.material?.emissiveIntensity ?? 0) > 0));
  assert.equal(glow('de-bearing'), false);
  assert.equal(component.parts.faults.choose('de-bearing-1-5'), true);
  assert.equal(component.state.fault, 'de-bearing-1-5');
  assert.equal(glow('de-bearing'), true);
  assert.equal(glow('cowl'), false, 'only the named part');
  assert.equal($host.find('.part-row[data-part="de-bearing"]').hasClass('is-related'), true, 'the parts list marks it too');
  assert.equal($host.find('.part-row[data-part="cowl"]').hasClass('is-related'), false);
  assert.equal(component.parts.faults.choose('windings-2-8'), true);
  assert.match($host.find('.machine-status').text(), /inside the shell/, 'a fault inside a closed motor says where to look');
  assert.equal(component.parts.faults.choose('not-a-fault'), false);
  component.parts.faults.choose(null);
  assert.equal(component.state.fault, null);
  assert.equal(glow('de-bearing'), false);
  component.destroy();
});

test('the experiment changes the readouts and the chart, and refuses a bad value', async () => {
  const { component, $host } = await mountPage();
  const readouts = () => $host.find('dl.ep-readouts').text();
  assert.match(readouts(), /1,500/);
  assert.equal(component.parts.experiment.requestChange('poles', 6).ok, true);
  assert.equal(component.state.inputs.poles, 6);
  assert.match(readouts(), /1,000/);
  assert.match($host.find('.m3p-explain').text(), /1000 rpm/);
  assert.match($host.find('figure.experiment-chart').text(), /Synchronous field/);
  const bad = component.parts.experiment.requestChange('slip', 50);
  assert.equal(bad.ok, false);
  assert.equal(component.state.inputs.slip, 4);
  component.parts.experiment.requestChange('sequence', 'ACB');
  assert.match(readouts(), /Backward/);
  component.destroy();
});

test('a lost phase stops the running motor and the page says so', async () => {
  const { component, $host } = await mountPage();
  click($host.find('[data-m3p="connect"]'));
  click($host.find('.machine-start'));
  assert.equal(component.state.running, true);
  component.parts.experiment.requestChange('supply', 'lost');
  assert.equal(component.state.running, false);
  assert.match($host.find('.machine-status').text(), /tripped/);
  assert.equal($host.find('.machine-start').attr('aria-pressed'), 'false');
  assert.match($host.find('dl.ep-readouts').text(), /Inhibited/);
  click($host.find('.machine-start'));
  assert.equal(component.state.running, false);
  component.destroy();
});

test('the layer dock and the cutaway change what the model shows', async () => {
  const { component, world, $host } = await mountPage();
  const opacity = () => Math.min(...component.scene.parts.get('frame').children.filter((node) => node.isMesh).map((mesh) => mesh.material.opacity));
  assert.equal(opacity(), 1);
  click($host.find('[data-m3p="cutaway"]'));
  assert.equal(component.state.cutaway, true);
  assert.equal($host.find('[data-m3p="cutaway"]').attr('aria-pressed'), 'true');
  world.frames(2);
  assert.ok(opacity() < 0.2, 'the shell is see-through');
  component.parts.dock.toggleLayer(0);
  assert.deepEqual(component.state.hiddenLayers, [0]);
  world.frames(2);
  assert.equal(component.scene.parts.get('frame').visible, false, 'the shell layer is hidden');
  assert.equal(component.scene.parts.get('rotor').visible, true);
  component.destroy();
});

test('the inspection uses the motor checks: isolate first, and the motor cannot start meanwhile', async () => {
  const { component, $host } = await mountPage();
  click($host.find('.m3p-inspect-toggle'));
  assert.equal(component.state.inspection.active, true);
  assert.ok($host.find('.mc-inspection').length === 1);
  assert.deepEqual(component.parts.inspect.observe('cowl').ok, false, 'the learner must isolate before observing');
  click($host.find('[data-m3p="connect"]'));
  assert.equal(component.state.connected, false);
  assert.match($host.find('.machine-status').text(), /inspection/);
  click($host.find('.m3p-inspect-toggle'));
  assert.equal(component.state.inspection.active, false);
  assert.equal($host.find('.mc-inspection').length, 0);
  component.destroy();
});

test('the quiz marks an answer and keeps count', async () => {
  const { component, $host } = await mountPage();
  $host.find('.quiz-panel input[type="radio"]').eq(0).get(0).click();
  click($host.find('.quiz-panel [data-action="check"]'));
  assert.deepEqual(component.state.quiz, { attempts: 1, solved: false });
  click($host.find('.quiz-panel [data-action="retry"]'));
  $host.find('.quiz-panel input[type="radio"]').eq(machine.quiz.correct).get(0).click();
  click($host.find('.quiz-panel [data-action="check"]'));
  assert.deepEqual(component.state.quiz, { attempts: 2, solved: true });
  component.destroy();
});

test('the guide steps do what they say, in the order a learner would see them', async () => {
  const { component } = await mountPage();
  assert.equal(component.guide.startGuide('guide'), true);
  assert.equal(component.state.guide.playing, true);
  component.guideStep('inside');
  assert.equal(component.state.opening, 70);
  component.guideStep('outside');
  assert.equal(component.state.opening, 0);
  component.guideStep('connect');
  assert.equal(component.state.connected, true);
  component.guideStep('run');
  assert.equal(component.state.running, true);
  component.guideStep('see');
  assert.equal(component.state.cutaway, true);
  component.guideStep('isolate');
  assert.equal(component.state.running, false);
  assert.equal(component.state.connected, false);
  component.guide.stopGuide();
  component.destroy();
});

test('without WebGL the page still works and says why the model is missing', async () => {
  const original = console.warn;
  console.warn = () => {};
  try {
    const world = fakeWorld();
    const { component, $host } = await mountPage({ rigOptions: { createRenderer: () => { throw new Error('no webgl'); }, env: world.env } });
    assert.equal(component.view, null);
    assert.match($host.find('.m3p-fallback').text(), /WebGL/);
    click($host.find('.part-row[data-part="stator"]'));
    assert.equal(component.state.selected, 'stator');
    key(body(), 'End');
    assert.equal(component.state.opening, 100);
    component.destroy();
  } finally {
    console.warn = original;
  }
});

test('leaving the page frees the model and the renderer and leaves no listener, frame or element behind', async () => {
  const tracker = trackListeners();
  try {
    const baseline = tracker.count();
    const { component, world, $host } = await mountPage();
    component.parts.teardown.change(100);
    key(component.view.canvas.get(0), 'ArrowLeft');
    assert.ok(tracker.count() > baseline, 'the page does listen to things');
    assert.ok(component.lifecycle.listenerCount() > 10);
    const scene = component.scene;
    component.destroy();
    assert.equal(component.lifecycle.listenerCount(), 0);
    assert.equal(tracker.count(), baseline, 'every browser listener was removed');
    assert.equal(world.queued(), 0, 'no frame is waiting');
    assert.ok(world.renderer.disposed >= 1, 'the renderer was released');
    const counts = scene.tracker.counts();
    assert.equal(counts.geometries + counts.materials + counts.objects, 0);
    assert.equal($host.children().length, 0);
    assert.equal(dom.window.document.querySelectorAll('.guide-spotlight, .modal, .tooltip').length, 0);
    key(body(), 'End');
    assert.equal(component.state.opening, 100, 'keys no longer reach the machine (its store is closed)');
  } finally {
    tracker.stop();
  }
});

test('a running motor shows its inside, and the learner own cutaway choice comes back on stop', () => {
  const store = newStore();
  run(store, { type: 'connect', on: true });
  assert.equal(store.dispatch({ type: 'run', on: true }).state.cutaway, true, 'the field is visible while running');
  assert.equal(store.dispatch({ type: 'run', on: false }).state.cutaway, false);
  run(store, { type: 'cutaway', on: true }, { type: 'run', on: true });
  assert.equal(store.dispatch({ type: 'run', on: false }).state.cutaway, true, 'a view the learner chose stays');
  run(store, { type: 'cutaway', on: false }, { type: 'run', on: true }, { type: 'cutaway', on: false });
  assert.equal(store.dispatch({ type: 'run', on: false }).state.cutaway, false);
  run(store, { type: 'cutaway', on: false }, { type: 'run', on: true });
  assert.equal(store.dispatch({ type: 'connect', on: false }).state.cutaway, false, 'disconnecting stops it and restores the view');
});

test('run, connect and inspection only take a real on/off: a truthy word is refused and nothing starts', () => {
  const store = newStore();
  for (const bad of ['yes', 1, 'true', null, undefined]) {
    refused(store, { type: 'run', on: bad });
    refused(store, { type: 'connect', on: bad });
    refused(store, { type: 'inspection', active: bad });
  }
  assert.equal(store.getState().running, false);
  assert.equal(store.getState().connected, false);
  assert.equal(store.getState().inspection.active, false);
  refused(store, { type: 'inspection-focus', part: 'cowl' });
});
