import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createDom, MACHINE_DATA } from './helpers/dom.mjs';
import Store from '../../Custom-Script/Components/Shared/Store.js';
import Lifecycle from '../../Custom-Script/Components/Shared/Lifecycle.js';
import { layerOf } from '../../Custom-Script/Components/Shared/Layers.js';
import { assertMachine, assertMaintenance } from '../../Custom-Script/Services/Contracts.js';
import { createInitialState, createReducer, faultParts, revealFor } from '../../Custom-Script/Components/Multimeter/MultimeterState.js';
import {
  calculate, connectionIssue, displayText, idealValue, readingCurve,
} from '../../Custom-Script/Components/Multimeter/MultimeterModel.js';
import { buildScene } from '../../Custom-Script/Components/Multimeter/MultimeterScene.js';
import { createMultimeterStage } from '../../Custom-Script/Components/Multimeter/MultimeterStage.js';
import * as CONFIG from '../../Custom-Script/Components/Multimeter/MultimeterConfig.js';

const read = (path) => JSON.parse(readFileSync(new URL(path, MACHINE_DATA), 'utf8'));
const machine = assertMachine(read('Machines/multimeter.json'));
const maintenance = assertMaintenance(read('Maintenance/multimeter.json'));
const guideDto = read('Guide/multimeter.json');

let dom;
let Multimeter;
before(async () => {
  dom = createDom('<!doctype html><body></body>');
  ({ default: Multimeter } = await import('../../Custom-Script/Components/Multimeter/Multimeter.js'));
});
after(() => dom.close());

const newStore = () => new Store(createReducer(machine), () => createInitialState(machine));
const send = (store, action) => store.dispatch(action);
const input = (store, key, value) => send(store, { type: 'input', key, value });
const measure = (store) => {
  assert.equal(send(store, { type: 'connect', on: true }).ok, true);
  return send(store, { type: 'run', on: true });
};

// ---- the reading maths ------------------------------------------------------------------------------------------
test('a 24 V source across 1000 ohm reads 24 V, 24 mA in series, and 1000 ohm with the source isolated', () => {
  const base = { sourceVoltage: 24, loadResistance: 1000, function: 'V', jack: 'VΩ', isolated: false };
  assert.equal(idealValue(base), 24);
  assert.equal(idealValue({ ...base, function: 'A', jack: 'A' }), 24);
  assert.equal(idealValue({ ...base, function: 'Ω', isolated: true }), 1000);
  assert.equal(idealValue({ ...base, loadResistance: 500, function: 'A', jack: 'A' }), 48, 'half the resistance doubles the current');
  assert.equal(idealValue({ ...base, isolated: true }), 0, 'no source, no voltage');
  assert.equal(displayText(base, false), 'OFF');
  assert.equal(displayText(base, true), '24 V');
  assert.equal(displayText({ ...base, function: 'A', jack: 'A' }, true), '24.0 mA');
});

test('the meter flags a wrong jack, and withholds a resistance reading while the source is on', () => {
  const base = { sourceVoltage: 24, loadResistance: 1000, function: 'V', jack: 'VΩ', isolated: false };
  assert.equal(connectionIssue(base), null);
  assert.match(connectionIssue({ ...base, jack: 'A' }), /wrong jack/i);
  assert.match(connectionIssue({ ...base, function: 'A' }), /wrong jack/i, 'current needs the A input');
  assert.match(connectionIssue({ ...base, function: 'Ω' }), /isolated/i);
  assert.equal(connectionIssue({ ...base, function: 'Ω', isolated: true }), null);
  const bad = calculate({ ...base, jack: 'A' });
  assert.equal(bad.canRun, false);
  assert.equal(bad.value, null);
  assert.equal(displayText({ ...base, jack: 'A' }, true), 'CHECK');
  assert.equal(bad.readouts[0].value, null, 'no reading is shown');
});

test('the chart follows the one input the reading depends on and marks the present set-up', () => {
  const inputs = Object.fromEntries(machine.inputs.map((item) => [item.key, item.value]));
  const volts = readingCurve(inputs, machine.inputs);
  assert.equal(volts.xLabel, 'Source voltage (V)');
  assert.deepEqual([volts.points[0].x, volts.points.at(-1).x], [12, 48]);
  assert.deepEqual(volts.marker, { x: 24, y: 24, label: 'Now' });
  const amps = readingCurve({ ...inputs, function: 'A', jack: 'A' }, machine.inputs);
  assert.ok(amps.points[0].y > amps.points.at(-1).y, 'more resistance, less current');
  assert.equal(readingCurve({ ...inputs, jack: 'A' }, machine.inputs).marker, null, 'a flagged set-up has no reading to mark');
});

// ---- the state rules --------------------------------------------------------------------------------------------
test('a learner can open the meter, and every invalid opening is refused without changing anything', () => {
  const store = newStore();
  assert.equal(send(store, { type: 'opening', value: 35 }).ok, true);
  assert.equal(store.getState().opening, 35);
  const before = store.getState();
  [Number.NaN, Infinity, -1, 101, '50', null, undefined].forEach((value) => {
    const result = send(store, { type: 'opening', value });
    assert.equal(result.ok, false, `opening ${String(value)}`);
    assert.equal(store.getState(), before);
  });
});

test('the leads connect only when assembled, and connected is not the same as measuring', () => {
  const store = newStore();
  assert.equal(send(store, { type: 'run', on: true }).ok, false, 'leads are not connected yet');
  assert.equal(send(store, { type: 'connect', on: true }).ok, true);
  assert.deepEqual([store.getState().connected, store.getState().running], [true, false]);
  assert.equal(send(store, { type: 'run', on: true }).ok, true);
  assert.equal(store.getState().running, true);
  send(store, { type: 'opening', value: 40 });
  assert.deepEqual([store.getState().connected, store.getState().running], [false, false], 'opening takes the leads off');
  assert.match(store.getState().message, /disconnected/i);
  assert.equal(send(store, { type: 'connect', on: true }).ok, false, 'cannot connect while open');
  assert.equal(send(store, { type: 'run', on: 'yes' }).ok, false);
  assert.equal(send(store, { type: 'connect', on: 1 }).ok, false);
});

test('a wrong jack or a live resistance test is refused, and each is fixed by changing the set-up', () => {
  const store = newStore();
  input(store, 'jack', 'A');
  const refused = measure(store);
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /wrong jack/i);
  assert.equal(store.getState().running, false);
  input(store, 'function', 'A');
  assert.equal(send(store, { type: 'run', on: true }).ok, true, 'current through the A input is allowed');

  const resistance = newStore();
  input(resistance, 'function', 'Ω');
  assert.match(measure(resistance).reason, /isolated/i, 'resistance needs the circuit isolated');
  input(resistance, 'isolated', true);
  assert.equal(send(resistance, { type: 'run', on: true }).ok, true);
});

test('changing the set-up while measuring stops the measurement when it becomes invalid', () => {
  const store = newStore();
  assert.equal(measure(store).ok, true);
  input(store, 'sourceVoltage', 36);
  assert.equal(store.getState().running, true, 'a different voltage is still fine');
  input(store, 'jack', 'A');
  assert.equal(store.getState().running, false);
  assert.match(store.getState().message, /wrong jack/i);
  assert.equal(store.getState().connected, true, 'the leads stay on');
});

test('inputs are checked against the machine data: range, step, choices, type and unknown keys', () => {
  const store = newStore();
  const before = store.getState();
  [
    ['sourceVoltage', Number.NaN], ['sourceVoltage', Infinity], ['sourceVoltage', 11], ['sourceVoltage', 49], ['sourceVoltage', 24.5], ['sourceVoltage', '24'],
    ['loadResistance', 150], ['loadResistance', 0], ['function', 'mA'], ['function', 1], ['jack', 'COM'], ['isolated', 'yes'], ['isolated', 1], ['speed', 5],
  ].forEach(([key, value]) => {
    assert.equal(input(store, key, value).ok, false, `${key} ${String(value)}`);
    assert.equal(store.getState(), before);
  });
  assert.equal(input(store, 'sourceVoltage', 48).ok, true);
  assert.equal(input(store, 'loadResistance', 5000).ok, true);
  assert.equal(input(store, 'isolated', true).ok, true);
  assert.deepEqual(store.getState().inputs, { sourceVoltage: 48, loadResistance: 5000, function: 'V', jack: 'VΩ', isolated: true });
});

test('part, hover, layer and view changes accept only known values', () => {
  const store = newStore();
  assert.equal(send(store, { type: 'select', id: 'dial' }).ok, true);
  assert.equal(store.getState().opening, 0, 'an outside part needs no opening');
  assert.equal(send(store, { type: 'select', id: 'rotor' }).ok, false);
  assert.equal(send(store, { type: 'select', id: 7 }).ok, false);
  assert.equal(send(store, { type: 'hover', id: 'rotor' }).ok, false);
  assert.equal(send(store, { type: 'hover', id: 'case' }).ok, true);
  assert.equal(send(store, { type: 'layers', hidden: [0, 0] }).ok, false);
  assert.equal(send(store, { type: 'layers', hidden: [4] }).ok, false);
  assert.equal(send(store, { type: 'layers', hidden: 'all' }).ok, false);
  assert.equal(send(store, { type: 'layers', hidden: [2, 0] }).ok, true);
  assert.deepEqual(store.getState().hiddenLayers, [0, 2]);
  assert.equal(send(store, { type: 'view', key: 'cutaway', value: 'yes' }).ok, false);
  assert.equal(send(store, { type: 'view', key: 'glow', value: true }).ok, false);
  assert.equal(send(store, { type: 'view', key: 'flow', value: true }).ok, true);
  assert.equal(send(store, { type: 'unknown' }).ok, false);
  assert.equal(send(store, null).ok, false);
});

test('choosing a part inside the meter opens it just enough, but never opens a meter with live leads', () => {
  const store = newStore();
  send(store, { type: 'select', id: 'fuses' });
  assert.equal(store.getState().opening, revealFor('fuses'));
  assert.equal(revealFor('fuses'), 70);
  assert.equal(revealFor('screen'), 0);
  const live = newStore();
  measure(live);
  send(live, { type: 'select', id: 'battery' });
  assert.equal(live.getState().selected, 'battery');
  assert.deepEqual([live.getState().opening, live.getState().running], [0, true], 'the leads stay on and the meter stays closed');
});

test('a fault takes the leads off, opens the meter to the marked part and names the parts', () => {
  const store = newStore();
  measure(store);
  const fault = machine.faults.find((item) => item.parts.includes('fuses'));
  assert.equal(send(store, { type: 'fault', id: fault.id }).ok, true);
  assert.deepEqual([store.getState().connected, store.getState().running], [false, false]);
  assert.ok(store.getState().opening >= 70);
  assert.deepEqual(faultParts(machine, store.getState()), ['fuses']);
  assert.equal(send(store, { type: 'fault', id: 'no-such-fault' }).ok, false);
  assert.equal(send(store, { type: 'fault', id: null }).ok, true);
  assert.deepEqual(faultParts(machine, store.getState()), []);
});

test('inspection keeps the leads off and cannot measure until it ends', () => {
  const store = newStore();
  measure(store);
  assert.equal(send(store, { type: 'inspect/target', part: 'body' }).ok, false, 'not started');
  send(store, { type: 'inspect/start' });
  assert.deepEqual([store.getState().connected, store.getState().running, store.getState().opening], [false, false, 0]);
  assert.equal(send(store, { type: 'connect', on: true }).ok, false);
  assert.equal(send(store, { type: 'run', on: true }).ok, false);
  assert.equal(send(store, { type: 'inspect/target', part: 'terminals' }).ok, true);
  assert.equal(send(store, { type: 'inspect/target', part: 'engine' }).ok, false);
  send(store, { type: 'inspect/stop' });
  assert.equal(send(store, { type: 'connect', on: true }).ok, true);
});

test('the quiz counts attempts, accepts only a listed answer, and survives a reset', () => {
  const store = newStore();
  assert.equal(send(store, { type: 'quiz/answer', selected: 3 }).ok, false);
  assert.equal(send(store, { type: 'quiz/answer', selected: 0.5 }).ok, false);
  send(store, { type: 'quiz/answer', selected: 0 });
  assert.deepEqual(store.getState().quiz, { attempts: 1, selected: 0, correct: false });
  send(store, { type: 'quiz/answer', selected: machine.quiz.correct });
  assert.equal(store.getState().quiz.correct, true);
  input(store, 'sourceVoltage', 30);
  send(store, { type: 'opening', value: 60 });
  send(store, { type: 'reset' });
  assert.equal(store.getState().opening, 0);
  assert.equal(store.getState().inputs.sourceVoltage, 24, 'inputs return to their start values');
  assert.equal(store.getState().quiz.attempts, 2, 'the quiz result stays');
});

test('a guide takes the meter back to a clean start and gives the learner their view back afterwards', () => {
  const store = newStore();
  send(store, { type: 'opening', value: 70 });
  send(store, { type: 'guide/start', kind: 'machine' });
  assert.deepEqual([store.getState().opening, store.getState().guide.active], [0, true]);
  assert.equal(send(store, { type: 'guide/start', kind: 'quiz' }).ok, false);
  assert.equal(send(store, { type: 'guide/end', interacted: 'no' }).ok, false);
  send(store, { type: 'guide/end', interacted: false });
  assert.equal(store.getState().opening, 70);
});

// ---- config and data agree --------------------------------------------------------------------------------------
test('the config keeps the layer table, the stops and the camera limits the page relies on', () => {
  assert.deepEqual(CONFIG.STOPS.map((stop) => stop.value), [0, 35, 70, 100]);
  assert.ok(CONFIG.CAMERA.minDistance < CONFIG.CAMERA.pose.distance && CONFIG.CAMERA.pose.distance < CONFIG.CAMERA.maxDistance);
  assert.equal(Object.keys(CONFIG.LAYER_OF).length, machine.parts.length);
  machine.parts.forEach((part) => {
    assert.ok(Object.hasOwn(CONFIG.PART_LAYOUT, part.id), part.id);
    assert.equal(CONFIG.LAYER_OF[part.id], layerOf(machine.id, part.id), `${part.id} is on the same layer as in the layer dock`);
  });
  assert.equal(machine.inputs.length, 5);
  assert.ok(machine.faults.length > 0);
});

// ---- the scene (real three, no WebGL) ---------------------------------------------------------------------------
const stateWith = (patch = {}, inputs = {}) => ({
  ...createInitialState(machine), ...patch, inputs: { ...createInitialState(machine).inputs, ...inputs },
});

test('every part of the machine data has a solid in the scene, and each solid can be picked', () => {
  const scene = buildScene(THREE, { machine });
  assert.equal(scene.parts.size, machine.parts.length);
  machine.parts.forEach((part) => {
    const g = scene.parts.get(part.id);
    assert.ok(g, `${part.id} has a group`);
    let meshes = 0;
    g.traverse((node) => { meshes += node.isMesh ? 1 : 0; });
    assert.ok(meshes > 0, `${part.id} has a mesh`);
    assert.ok(scene.pickables.some((node) => node.userData.part === part.id), `${part.id} can be picked`);
    assert.equal(g.userData.layer, layerOf(machine.id, part.id));
  });
  assert.throws(() => buildScene(THREE, { machine: { ...machine, parts: [...machine.parts, { id: 'flywheel' }] } }), /flywheel/);
  scene.dispose();
});

test('opening the meter moves each part along its own path, the outer shell first', () => {
  const scene = buildScene(THREE, { machine });
  const at = (id) => scene.parts.get(id).position.clone();
  const rest = Object.fromEntries(machine.parts.map((part) => [part.id, at(part.id)]));
  scene.setOpening(100);
  machine.parts.forEach((part) => {
    const moved = at(part.id).distanceTo(rest[part.id]);
    assert.ok(part.id === 'leads' || moved > 0.2, `${part.id} moved`);
  });
  assert.ok(at('back').z < rest.back.z, 'the rear cover moves backwards');
  assert.throws(() => scene.setOpening(101), RangeError);
  assert.throws(() => scene.setOpening(Number.NaN), RangeError);
  scene.setOpening(0);
  machine.parts.forEach((part) => assert.ok(at(part.id).distanceTo(rest[part.id]) < 1e-6, `${part.id} returns`));
  assert.ok(scene.settledCenter('pcb', 100).x > scene.settledCenter('pcb', 0).x);
  assert.equal(scene.settledCenter('flywheel', 0), null);
  scene.dispose();
});

test('the function switch turns to its mark and the red lead moves with the selected jack', () => {
  const scene = buildScene(THREE, { machine });
  scene.update(stateWith(), 0.016, { reduced: true });
  assert.equal(scene.parts.get('dial').rotation.z, CONFIG.DIAL_ANGLE.V);
  const firstPoint = (index) => scene.leads.curves[index].getPoint(0).x;
  assert.ok(Math.abs(firstPoint(0) - CONFIG.COM_X) < 1e-6, 'the black lead starts at COM');
  assert.ok(Math.abs(firstPoint(1) - CONFIG.RED_X['VΩ']) < 1e-6);
  scene.update(stateWith({}, { function: 'A', jack: 'A' }), 0.016, { reduced: true });
  assert.equal(scene.parts.get('dial').rotation.z, CONFIG.DIAL_ANGLE.A);
  assert.ok(Math.abs(firstPoint(1) - CONFIG.RED_X.A) < 1e-6, 'the red lead moved to the A socket');
  scene.update(stateWith({}, { function: 'Ω', isolated: true }), 0.016, { reduced: true });
  assert.equal(scene.parts.get('dial').rotation.z, CONFIG.DIAL_ANGLE['Ω']);
  // Slowly, the switch settles; it does not jump unless motion is reduced.
  scene.update(stateWith({}, { function: 'V' }), 0.016, { reduced: false });
  assert.ok(scene.parts.get('dial').rotation.z > CONFIG.DIAL_ANGLE.V, 'still turning');
  scene.dispose();
});

test('connected leads clip across the resistor for volts and in place of the link for current', () => {
  const scene = buildScene(THREE, { machine });
  const link = scene.root.getObjectByName('example-circuit').children.find((node) => node.isMesh && node.geometry.parameters?.width === 0.5);
  const ends = () => scene.leads.curves.map((curve) => curve.getPoint(1).x);
  scene.update(stateWith(), 0.016, { reduced: true });
  const parked = ends();
  scene.update(stateWith({ connected: true }), 0.016, { reduced: true });
  const across = ends();
  assert.notDeepEqual(across, parked, 'connecting moves the clips onto the circuit');
  assert.equal(link.visible, true);
  scene.update(stateWith({ connected: true }, { function: 'A', jack: 'A' }), 0.016, { reduced: true });
  assert.notDeepEqual(ends(), across, 'the current set-up clips elsewhere');
  assert.equal(link.visible, false, 'the link is taken out of the circuit for a series measurement');
  scene.dispose();
});

test('the display shows OFF, the reading, or CHECK', () => {
  let text = '';
  const context = { fillRect() {}, fillText: (value) => { text = value; } };
  const createCanvas = () => ({ getContext: () => context });
  const scene = buildScene(THREE, { machine, createCanvas });
  assert.ok(scene.display, 'the display plane exists when a canvas is available');
  scene.update(stateWith(), 0.016, { reduced: true });
  assert.equal(scene.display.text, 'OFF');
  scene.update(stateWith({ connected: true, running: true }), 0.016, { reduced: true });
  assert.equal(scene.display.text, '24 V');
  assert.equal(text, '24 V');
  scene.update(stateWith({ connected: true, running: true }, { jack: 'A' }), 0.016, { reduced: true });
  assert.equal(scene.display.text, 'CHECK');
  scene.dispose();
});

test('layers can be hidden, the shell goes see-through in the cutaway, and named parts glow', () => {
  const scene = buildScene(THREE, { machine });
  scene.update(stateWith({ hiddenLayers: [0] }), 0.016, { reduced: true });
  assert.equal(scene.isShown('case'), false);
  assert.equal(scene.isShown('pcb'), true);
  scene.update(stateWith(), 0.016, { reduced: true });
  const shellMesh = scene.parts.get('case').children.find((node) => node.isMesh);
  const opaque = shellMesh.material.opacity;
  scene.update(stateWith({ cutaway: true }), 0.016, { reduced: true });
  assert.ok(shellMesh.material.opacity < 0.2, 'the holster is see-through');
  scene.update(stateWith(), 0.016, { reduced: true });
  assert.equal(shellMesh.material.opacity, opaque);

  assert.deepEqual(scene.highlight(['leads', 'no-part', 'leads']), ['leads']);
  scene.update(stateWith(), 0.016, { reduced: true, time: 0 });
  const lit = [];
  scene.parts.get('leads').traverse((node) => node.isMesh && node.material.emissive && lit.push(node.material.emissiveIntensity));
  assert.ok(lit.length > 0 && lit.every((value) => value > 0), 'the marked leads glow');
  scene.update(stateWith({}, { jack: 'A' }), 0.016, { reduced: true, time: 0 });
  const after = [];
  scene.parts.get('leads').traverse((node) => node.isMesh && node.material.emissive && after.push(node.material.emissiveIntensity));
  assert.ok(after.length > 0 && after.every((value) => value > 0), 'the leads still glow after they are redrawn for another jack');
  assert.equal(scene.parts.get('screen').children.find((node) => node.isMesh).material.emissiveIntensity, 0, 'others do not');
  scene.highlight([]);
  scene.update(stateWith(), 0.016, { reduced: true, time: 0 });
  scene.dispose();
});

test('redrawing the leads over and over does not leak, and dispose frees everything exactly once', () => {
  const scene = buildScene(THREE, { machine });
  scene.update(stateWith(), 0.016, { reduced: true });
  const live = scene.tracker.counts().geometries;
  for (let n = 0; n < 12; n += 1) {
    scene.update(stateWith({ connected: n % 2 === 0 }, { jack: n % 3 === 0 ? 'A' : 'VΩ', function: n % 3 === 0 ? 'A' : 'V' }), 0.016, { reduced: true });
  }
  scene.update(stateWith(), 0.016, { reduced: true });
  assert.ok(scene.tracker.counts().geometries <= live + 2, 'old lead tubes are freed when new ones are made');

  const geometries = new Set();
  const materials = new Set();
  scene.root.traverse((node) => {
    node.geometry && geometries.add(node.geometry);
    [node.material].flat().filter(Boolean).forEach((material) => materials.add(material));
  });
  const calls = new Map();
  [...geometries, ...materials].forEach((item) => {
    calls.set(item, 0);
    item.dispose = () => calls.set(item, calls.get(item) + 1);
  });
  assert.ok(geometries.size > 40 && materials.size > 40);
  scene.dispose();
  scene.dispose();
  [...calls.values()].forEach((count) => assert.equal(count, 1));
  const left = scene.tracker.counts();
  assert.deepEqual([left.geometries, left.materials, left.objects], [0, 0, 0]);
  assert.equal(scene.root.parent, null);
});

// ---- the stage on a fake renderer -------------------------------------------------------------------------------
function fakeRenderer() {
  return {
    renders: 0, disposed: 0, shadowMap: { enabled: true },
    render() { this.renders += 1; },
    dispose() { this.disposed += 1; },
    setPixelRatio() {},
    setSize() {},
  };
}

test('the stage draws on a canvas, and frees the renderer and every listener when it is destroyed', async () => {
  const renderer = fakeRenderer();
  const lifecycle = new Lifecycle();
  const $stage = dom.$('<div></div>').appendTo('body');
  const stage = await createMultimeterStage({
    $stage, machine, lifecycle, THREE, createCanvas: () => ({ getContext: () => null }), rigOptions: { createRenderer: () => renderer },
  });
  assert.equal($stage.find('canvas').length, 1);
  assert.equal(stage.canvas.attr('tabindex'), '0', 'the canvas can be focused for the keyboard');
  stage.setState(createInitialState(machine));
  stage.zoomIn();
  stage.zoomOut();
  stage.resetCamera();
  assert.equal(stage.focusPart('leads'), true);
  assert.equal(stage.focusPart('flywheel'), false);
  assert.equal(stage.scene.parts.size, machine.parts.length);
  lifecycle.destroy();
  assert.equal(renderer.disposed, 1);
  assert.equal($stage.find('canvas').length, 0);
  assert.equal(stage.scene.tracker.counts().geometries, 0);
  assert.equal(lifecycle.listenerCount(), 0);
  $stage.remove();
});

// ---- the page ---------------------------------------------------------------------------------------------------
function fakeStageFactory() {
  const log = { states: [], highlights: [], focus: [], resets: 0, zoom: 0 };
  const factory = async (options) => {
    log.options = options;
    return {
      setState: (state) => log.states.push(state),
      highlight: (ids) => log.highlights.push([...ids]),
      focusPart: (id) => { log.focus.push(id); return true; },
      resetCamera: () => { log.resets += 1; },
      zoomIn: () => { log.zoom += 1; },
      zoomOut: () => { log.zoom -= 1; },
      picker: { clearHover() {} },
    };
  };
  return { factory, log };
}

async function mountPage(extra = {}) {
  const { factory, log } = fakeStageFactory();
  const $host = dom.$('<div id="host"></div>').appendTo('body');
  const page = new Multimeter({
    machine, ctx: { data: {} }, createStage: factory, maintenance, guide: guideDto, ...extra,
  });
  await page.mount($host);
  return { page, log, $host };
}

const key = (name, target = dom.window.document.body) => target.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
const setInput = ($host, name, value) => $host.find(`[data-key="${name}"] select, [data-key="${name}"] input.ep-number`).first().val(String(value)).trigger('change');

test('the page opens collapsed and simple: the meter, one start button, the guide, and the panels folded away', async () => {
  const { page, $host } = await mountPage();
  assert.equal(page.mounted, true);
  assert.equal(page.shell.isOpen(), false);
  assert.equal(page.shell.$sheet.prop('hidden'), true);
  assert.equal($host.find('.machine-start').length, 1);
  assert.equal($host.find('.guide-toolbar').length, 1, 'Machine Guide / Page Guide toolbar');
  assert.equal($host.find('.part-list [data-part]').length, machine.parts.length + 1, 'every part, plus Whole machine');
  const open = $host.find('details.mm-section[open]').map((_i, node) => node.getAttribute('data-section')).get();
  assert.deepEqual(open, ['parts'], 'only the parts list is unfolded');
  assert.ok($host.find('.teardown-slider').length === 1 && $host.find('.layer-dock').length === 1);
  assert.equal($host.find('.experiment-panel').length, 1);
  assert.equal($host.find('.experiment-chart svg').length, 1, 'the chart is drawn');
  assert.equal($host.find('.quiz-panel').length, 1);
  assert.equal($host.find('.fault-finder').length, 1);
  assert.equal($host.find('.mm-flag').prop('hidden'), true, 'nothing is flagged at the start');
  page.destroy();
  $host.remove();
});

test('the experiment readouts follow the inputs: a 36 V source reads 36 V, and the jack choice flags a wrong pairing', async () => {
  const { page, $host } = await mountPage();
  page.shell.openPanels();
  assert.match($host.find('dl.ep-readouts').text(), /24/);
  setInput($host, 'sourceVoltage', 36);
  assert.equal(page.store.getState().inputs.sourceVoltage, 36);
  assert.match($host.find('dl.ep-readouts').text(), /36/);
  setInput($host, 'jack', 'A');
  assert.equal(page.store.getState().inputs.jack, 'A');
  assert.equal($host.find('.mm-flag').prop('hidden'), false, 'the wrong jack is flagged over the 3D view');
  assert.match($host.find('.mm-flag').text(), /wrong jack/i);
  assert.match($host.find('.mm-explain').text(), /wrong jack/i);
  assert.match($host.find('.machine-status').text(), /wrong jack/i);
  setInput($host, 'jack', 'VΩ');
  assert.equal($host.find('.mm-flag').prop('hidden'), true);
  page.destroy();
  $host.remove();
});

test('the start button measures, explains a refusal, and goes back to Start', async () => {
  const { page, $host } = await mountPage();
  $host.find('.machine-start').trigger('click');
  assert.deepEqual([page.store.getState().connected, page.store.getState().running], [true, true]);
  assert.equal($host.find('.machine-start').attr('aria-pressed'), 'true');
  $host.find('.machine-start').trigger('click');
  assert.equal(page.store.getState().running, false);
  assert.equal($host.find('.machine-start').attr('aria-pressed'), 'false');

  setInput($host, 'function', 'Ω');
  $host.find('.machine-start').trigger('click');
  assert.equal(page.store.getState().running, false, 'resistance with the source on is refused');
  assert.equal($host.find('.machine-start').attr('aria-pressed'), 'false', 'the button does not stay pressed');
  assert.match($host.find('.machine-status').text(), /isolated/i);
  setInput($host, 'isolated', 'true');
  $host.find('[data-key="isolated"] input[type=checkbox]').prop('checked', true).trigger('change');
  assert.equal(page.store.getState().inputs.isolated, true);
  $host.find('.machine-start').trigger('click');
  assert.equal(page.store.getState().running, true);
  key('ArrowUp');
  assert.equal(page.store.getState().running, false, 'opening the meter takes the leads off');
  $host.find('.machine-start').trigger('click');
  assert.equal(page.store.getState().opening, 0, 'starting assembles it first');
  assert.equal(page.store.getState().running, true);
  page.destroy();
  $host.remove();
});

test('keyboard shortcuts open, close, assemble, explode, reset and fold the panel', async () => {
  const { page, $host } = await mountPage();
  const opening = () => page.store.getState().opening;
  key('ArrowUp');
  assert.equal(opening(), 5);
  key('ArrowUp');
  assert.equal(opening(), 10);
  key('ArrowDown');
  assert.equal(opening(), 5);
  key('End');
  assert.equal(opening(), 100);
  key('ArrowUp');
  assert.equal(opening(), 100, 'cannot open past 100');
  key('Home');
  assert.equal(opening(), 0);
  key('ArrowDown');
  assert.equal(opening(), 0, 'cannot close past 0');
  key('f');
  assert.equal(page.shell.isOpen(), true);
  key('F');
  assert.equal(page.shell.isOpen(), false);
  key('End');
  page.store.dispatch({ type: 'select', id: 'dial' });
  key('r');
  assert.deepEqual([opening(), page.store.getState().selected], [0, null]);
  key('Escape');
  page.shell.openPanels();
  key('Escape');
  assert.equal(page.shell.isOpen(), false, 'Escape closes the panel when nothing is selected');
  $host.find('input.ep-number').first().get(0).dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
  assert.equal(opening(), 0, 'typing in a field does not move the meter');
  assert.equal(page.teardown.getOpening(), 0);
  page.destroy();
  $host.remove();
});

test('the teardown slider and the layer dock change the state and the 3D view is told', async () => {
  const { page, log, $host } = await mountPage();
  page.shell.openPanels();
  page.teardown.change(70);
  assert.equal(page.store.getState().opening, 70);
  assert.equal(log.states.at(-1).opening, 70);
  page.dock.toggleLayer(0);
  assert.deepEqual(page.store.getState().hiddenLayers, [0]);
  assert.deepEqual(log.states.at(-1).hiddenLayers, [0]);
  page.destroy();
  $host.remove();
});

test('selecting a part from the list shows its detail, flies the camera to it and tells the 3D view', async () => {
  const { page, log, $host } = await mountPage();
  page.shell.openPanels();
  $host.find('.part-list [data-part="battery"]').trigger('click');
  assert.equal(page.store.getState().selected, 'battery');
  assert.equal(page.store.getState().opening, 70, 'the battery is inside, so the meter opens to reach it');
  assert.ok(log.focus.includes('battery'));
  assert.equal(log.states.at(-1).selected, 'battery');
  assert.match($host.find('.part-detail').text(), /Instrument battery/);
  assert.match($host.find('.part-note').text(), /Instrument battery/);
  assert.equal(page.teardown.getOpening(), 70, 'the slider follows');
  $host.find('.machine-panels-close').trigger('click');
  assert.equal(page.shell.isOpen(), false);
  // a click on the 3D view comes in through the stage's onSelect, a hover through onHover
  log.options.onHover('screen', { point: { x: 20, y: 30 } });
  assert.equal(page.store.getState().hovered, 'screen');
  assert.equal($host.find('.mm-hover').prop('hidden'), false);
  assert.match($host.find('.mm-hover').text(), /Digital display/);
  log.options.onHover(null, null);
  assert.equal($host.find('.mm-hover').prop('hidden'), true);
  log.options.onSelect('dial');
  assert.equal(page.store.getState().selected, 'dial');
  page.destroy();
  $host.remove();
});

test('the fault finder marks the parts it names, opens to them and points the camera there', async () => {
  const { page, log, $host } = await mountPage();
  page.shell.openPanels();
  page.panels.openSection('faults');
  const fault = machine.faults.find((item) => item.parts.includes('fuses'));
  page.panels.faults.choose(fault.id);
  assert.equal(page.store.getState().fault, fault.id);
  assert.deepEqual(log.highlights.at(-1), ['fuses']);
  assert.ok(log.focus.includes('fuses'));
  assert.ok(page.store.getState().opening >= 70, 'the fuse blocks sit inside');
  assert.equal($host.find('.part-list [data-part="fuses"]').hasClass('is-related') || $host.find('.part-list [data-part="fuses"]').closest('li').hasClass('is-related'), true, 'the parts list marks the named part');
  page.panels.faults.choose(null);
  assert.deepEqual(log.highlights.at(-1), []);
  page.destroy();
  $host.remove();
});

test('Inspect isolates first, then each correct part picked on the model moves the checklist on, and the concern is marked', async () => {
  const { page, log, $host } = await mountPage();
  const state = () => page.store.getState();
  $host.find('.mm-inspect').trigger('click');
  assert.equal(state().inspect.on, true);
  assert.equal(page.shell.isOpen(), true, 'the panel opens');
  assert.equal(state().inspect.target, 'overview', 'before isolating, the whole meter is the target');
  assert.equal(page.dispatch({ type: 'connect', on: true }).ok, false, 'no measuring while inspecting');
  assert.equal(page.inspection.observe('body').ok, false, 'observing before isolating is refused');
  $host.find('.mm-inspection-body [data-role="p-isolate"] button').first().trigger('click');
  assert.equal(state().inspect.target, 'body', 'the first marked part is the body');
  log.options.onSelect('dial');
  assert.equal(state().inspect.target, 'body', 'a wrong part does not move the checklist on');
  log.options.onSelect('body');
  assert.equal(state().inspect.target, 'terminals');
  log.options.onSelect('terminals');
  assert.equal(state().inspect.target, 'leads');
  assert.ok(log.focus.includes('leads'), 'the camera goes to the next part');
  log.options.onSelect('leads');
  assert.equal(page.inspection.concern, 'leads');
  $host.find('.mm-inspect').trigger('click');
  assert.equal(state().inspect.on, false);
  page.destroy();
  $host.remove();
});

test('the Machine Guide runs its steps on the meter and the learner keeps control afterwards', async () => {
  const { page, $host } = await mountPage();
  page.guide.stopGuide();
  assert.equal(page.guide.startGuide('machine'), true);
  assert.equal(page.store.getState().guide.active, true);
  page.guide.tour.stop();
  assert.equal(page.store.getState().guide.active, false);
  page.destroy();
  assert.equal(dom.window.document.querySelectorAll('.guide-spotlight').length, 0);
  $host.remove();
});

test('leaving the page leaves nothing behind: no listeners, no elements, no open dialog', async () => {
  const added = new Map();
  const wrap = (target) => {
    const add = target.addEventListener.bind(target);
    const remove = target.removeEventListener.bind(target);
    target.addEventListener = (type, fn, options) => { added.set(type, (added.get(type) ?? 0) + 1); return add(type, fn, options); };
    target.removeEventListener = (type, fn, options) => { added.set(type, (added.get(type) ?? 0) - 1); return remove(type, fn, options); };
    return () => { target.addEventListener = add; target.removeEventListener = remove; };
  };
  const unwrap = [wrap(dom.window), wrap(dom.window.document)];
  const { page, $host } = await mountPage();
  page.shell.openPanels();
  page.$camera.find('[data-camera="keys"]').trigger('click');
  assert.equal(dom.window.document.querySelectorAll('[role="dialog"]').length, 1, 'the help dialog opens');
  $host.find('.mm-inspect').trigger('click');
  assert.ok(page.lifecycle.listenerCount() > 20);
  page.destroy();
  unwrap.forEach((fn) => fn());
  assert.equal(page.lifecycle.listenerCount(), 0);
  assert.equal(page.guide.lifecycle.listenerCount(), 0);
  assert.deepEqual([...added].filter(([, count]) => count !== 0), [], 'every native listener was removed');
  assert.equal($host.children().length, 0);
  assert.equal(dom.window.document.querySelectorAll('[role="dialog"], .guide-spotlight, .part-note').length, 0);
  assert.equal(page.store.listenerCount(), 0);
  $host.remove();
});

test('the real stage mounts on a fake renderer and unmounting frees the renderer and the model', async () => {
  const renderer = fakeRenderer();
  const $host = dom.$('<div></div>').appendTo('body');
  const page = new Multimeter({
    machine, ctx: { data: {} }, maintenance, guide: guideDto, stageOptions: { THREE, createCanvas: () => ({ getContext: () => null }), rigOptions: { createRenderer: () => renderer } },
  });
  await page.mount($host);
  assert.equal($host.find('canvas').length, 1);
  assert.ok(page.stage.scene.pickables.length > 40);
  page.store.dispatch({ type: 'input', key: 'function', value: 'A' });
  const { scene } = page.stage;
  page.destroy();
  assert.equal(renderer.disposed, 1);
  assert.equal(scene.tracker.counts().geometries, 0);
  assert.equal(page.lifecycle.listenerCount(), 0);
  $host.remove();
});

test('without WebGL the page still works from the parts list and says so', async () => {
  const $host = dom.$('<div></div>').appendTo('body');
  const page = new Multimeter({
    machine, ctx: { data: {} }, createStage: async () => { throw new Error('no webgl'); }, maintenance, guide: guideDto,
  });
  const warn = console.warn;
  console.warn = () => {};
  try {
    await page.mount($host);
  } finally {
    console.warn = warn;
  }
  assert.match($host.find('.machine-status').text(), /3D view is not available/);
  assert.equal(page.$camera.prop('hidden'), true);
  $host.find('.part-list [data-part="dial"]').trigger('click');
  assert.equal(page.store.getState().selected, 'dial');
  page.destroy();
  $host.remove();
});

test('an action with no type, or no action at all, is refused by the reducer and changes nothing', () => {
  const reducer = createReducer(machine);
  const state = createInitialState(machine);
  for (const bad of [null, undefined, {}, { type: 7 }, 'opening', [], { type: 'teleport' }]) {
    const next = reducer(state, bad);
    assert.equal(typeof next?.reason, 'string', JSON.stringify(bad));
  }
});
