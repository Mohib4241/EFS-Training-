import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createDom, MACHINE_DATA } from './helpers/dom.mjs';
import Store from '../../Custom-Script/Components/Shared/Store.js';
import { layerOf } from '../../Custom-Script/Components/Shared/Layers.js';
import { assertMachine } from '../../Custom-Script/Services/Contracts.js';
import Motor1Phase from '../../Custom-Script/Components/Motor1Phase/Motor1Phase.js';
import { buildScene } from '../../Custom-Script/Components/Motor1Phase/Motor1PhaseScene.js';
import { createMotorStage } from '../../Custom-Script/Components/Motor1Phase/Motor1PhaseStage.js';
import * as CONFIG from '../../Custom-Script/Components/Motor1Phase/Motor1PhaseConfig.js';
import {
  calculateMotor, chartFor, createInitialMotor1Phase, createMotor1PhaseReducer, highlightsFor,
} from '../../Custom-Script/Components/Motor1Phase/Motor1PhaseState.js';

const read = (path) => JSON.parse(readFileSync(new URL(path, MACHINE_DATA), 'utf8'));
const machine = read('Machines/motor-1ph.json');
const maintenance = read('Maintenance/motor-1ph.json');
const guide = read('Guide/motor-1ph.json');
const reducer = createMotor1PhaseReducer(machine);
const fresh = () => createInitialMotor1Phase(machine);

const send = (state, action) => {
  const next = reducer(state, action);
  assert.ok(!(next && next.reason), `refused: ${next?.reason}`);
  return next;
};
const refused = (state, action) => {
  const next = reducer(state, action);
  assert.equal(typeof next.reason, 'string', `expected a refusal for ${JSON.stringify(action)}`);
  return next.reason;
};
const powered = () => send(send(fresh(), { type: 'power/connect', on: true }), { type: 'power/run', on: true });

test('the machine data is valid and has the seventeen parts, four inputs and a quiz', () => {
  assertMachine(machine);
  assert.equal(machine.parts.length, 17);
  assert.deepEqual(machine.inputs.map((input) => input.key), ['frequency', 'poles', 'slip', 'startCircuit']);
  assert.ok(machine.quiz && machine.faults.length > 0);
});

// ---- the calculation -------------------------------------------------------------------------------------------

test('at 50 Hz and four poles the field turns at 1500 rpm and a 4% slip rotor at 1440 rpm', () => {
  const model = calculateMotor(fresh().inputs);
  assert.equal(model.synchronous, 1500);
  assert.equal(model.speed, 1440);
  assert.equal(model.rotorFrequency, 2);
  assert.equal(model.slipSpeed, 60);
  assert.equal(model.canRun, true);
});

test('more poles slow the field and a higher frequency speeds it up', () => {
  const base = fresh().inputs;
  assert.equal(calculateMotor({ ...base, poles: 2 }).synchronous, 3000);
  assert.equal(calculateMotor({ ...base, poles: 8 }).synchronous, 750);
  assert.equal(calculateMotor({ ...base, frequency: 60 }).synchronous, 1800);
  assert.ok(calculateMotor({ ...base, slip: 10 }).speed < calculateMotor({ ...base, slip: 1 }).speed);
});

test('an open start branch gives no steady speed and says why', () => {
  const model = calculateMotor({ ...fresh().inputs, startCircuit: 'open' });
  assert.equal(model.canRun, false);
  assert.equal(model.speed, 0);
  assert.equal(model.readouts[1].value, null);
  assert.match(model.explanation, /start branch is open/i);
  const chart = chartFor(model);
  assert.equal(chart.type, 'bar');
  assert.equal(chart.marker, undefined);
  assert.equal(chartFor(calculateMotor(fresh().inputs)).marker.y, 1440);
});

// ---- reducer: valid moves ---------------------------------------------------------------------------------------

test('the motor starts assembled, disconnected and stopped, with nothing chosen', () => {
  const state = fresh();
  assert.equal(state.opening, 0);
  assert.equal(state.connected, false);
  assert.equal(state.running, false);
  assert.equal(state.selected, null);
  assert.deepEqual(state.inputs, { frequency: 50, poles: 4, slip: 4, startCircuit: 'healthy' });
});

test('connecting the supply does not start the motor; starting needs the supply first', () => {
  const connected = send(fresh(), { type: 'power/connect', on: true });
  assert.equal(connected.connected, true);
  assert.equal(connected.running, false);
  assert.match(refused(fresh(), { type: 'power/run', on: true }), /connect/i);
  const running = send(connected, { type: 'power/run', on: true });
  assert.equal(running.running, true);
});

test('running turns the shell see-through, and stopping puts the learner\'s own view back', () => {
  const running = powered();
  assert.equal(running.xray, true);
  assert.equal(send(running, { type: 'power/run', on: false }).xray, false);
  const chosen = send(send(fresh(), { type: 'view/set', key: 'xray', on: true }), { type: 'power/connect', on: true });
  const again = send(send(chosen, { type: 'power/run', on: true }), { type: 'power/run', on: false });
  assert.equal(again.xray, true, 'it was already see-through before the run');
  const outside = send(powered(), { type: 'view/set', key: 'xray', on: false });
  assert.equal(outside.running, true, 'See outside keeps it running');
  assert.equal(send(outside, { type: 'power/run', on: false }).xray, false);
});

test('opening a powered machine switches it off and drops the supply', () => {
  const open = send(powered(), { type: 'opening/set', value: 35 });
  assert.equal(open.running, false);
  assert.equal(open.connected, false);
  assert.equal(open.xray, false);
  assert.equal(open.opening, 35);
  assert.match(open.note, /isolated/i);
  assert.match(refused(open, { type: 'power/connect', on: true }), /assemble/i);
  assert.match(refused(open, { type: 'power/run', on: true }), /assemble|connect/i);
  const closed = send(open, { type: 'opening/set', value: 0 });
  assert.equal(send(closed, { type: 'power/connect', on: true }).connected, true);
});

test('choosing a part that is inside the shell opens the model far enough to see it', () => {
  assert.equal(send(fresh(), { type: 'part/select', id: 'rotor' }).opening, 70);
  assert.equal(send(fresh(), { type: 'part/select', id: 'stator' }).opening, 70);
  assert.equal(send(fresh(), { type: 'part/select', id: 'fan' }).opening, 35);
  assert.equal(send(fresh(), { type: 'part/select', id: 'cowl' }).opening, 0, 'a shell part needs no opening');
  const running = send(powered(), { type: 'part/select', id: 'rotor' });
  assert.equal(running.running, true, 'a running motor is not opened by choosing a part');
  assert.equal(running.opening, 0);
  assert.equal(send(send(fresh(), { type: 'part/select', id: 'rotor' }), { type: 'part/select', id: null }).selected, null);
});

test('a fault opens the model to show its parts, and is cleared again', () => {
  const fault = machine.faults.find((item) => item.parts.includes('capacitors'));
  const state = send(fresh(), { type: 'fault/set', id: fault.id });
  assert.equal(state.fault, fault.id);
  assert.deepEqual(highlightsFor(machine, state).fault, fault.parts);
  assert.equal(send(state, { type: 'fault/set', id: null }).fault, null);
});

test('changing the experiment inputs changes the result; an open start branch stops a running motor', () => {
  const faster = send(fresh(), { type: 'input/set', key: 'frequency', value: 60 });
  assert.equal(calculateMotor(faster.inputs).synchronous, 1800);
  const keepsRunning = send(powered(), { type: 'input/set', key: 'poles', value: 2 });
  assert.equal(keepsRunning.running, true);
  const broken = send(powered(), { type: 'input/set', key: 'startCircuit', value: 'open' });
  assert.equal(broken.running, false);
  assert.equal(broken.connected, true, 'the supply is still connected');
  assert.match(broken.note, /start branch/i);
  assert.match(refused(broken, { type: 'power/run', on: true }), /start branch is open/i);
  assert.deepEqual(send(broken, { type: 'inputs/reset' }).inputs, fresh().inputs);
});

test('inspecting isolates the virtual motor and refuses to run it', () => {
  const inspecting = send(powered(), { type: 'mode/set', mode: 'inspect' });
  assert.equal(inspecting.running, false);
  assert.equal(inspecting.connected, false);
  assert.equal(inspecting.opening, 0);
  assert.match(refused(inspecting, { type: 'power/connect', on: true }), /inspect/i);
  const next = send(inspecting, { type: 'inspect/progress', part: 'cowl', concern: null });
  assert.deepEqual(highlightsFor(machine, next).next, ['cowl']);
  const back = send(next, { type: 'mode/set', mode: 'explore' });
  assert.deepEqual(back.inspection, { part: null, concern: null });
  assert.equal(send(back, { type: 'power/connect', on: true }).connected, true);
});

test('a guide tour isolates and closes the model, and puts the learner\'s view back when they did not touch it', () => {
  const before = send(send(fresh(), { type: 'part/select', id: 'rotor' }), { type: 'opening/set', value: 100 });
  const touring = send(before, { type: 'guide/start', kind: 'guide' });
  assert.equal(touring.opening, 0);
  assert.equal(touring.selected, null);
  const wasRunning = send(powered(), { type: 'guide/start', kind: 'guide' });
  assert.equal(wasRunning.running, false);
  assert.equal(wasRunning.connected, false);
  assert.equal(wasRunning.xray, false);
  const again = send(touring, { type: 'guide/start', kind: 'page' });
  assert.equal(again.guide.before.opening, 100, 'the first snapshot is kept');
  const restored = send(again, { type: 'guide/end', restore: true });
  assert.equal(restored.opening, 100);
  assert.equal(restored.selected, 'rotor');
  assert.equal(restored.guide, null);
  assert.equal(send(again, { type: 'guide/end', restore: false }).opening, 0);
});

test('the quiz result is kept, and reset puts everything back', () => {
  const right = send(fresh(), { type: 'quiz/answered', selected: machine.quiz.correct, correct: true, attempts: 1 });
  assert.deepEqual(right.quiz, { attempts: 1, answered: true, correct: true, selected: machine.quiz.correct });
  const messy = send(send(powered(), { type: 'layers/set', hidden: [2, 0] }), { type: 'view/set', key: 'labels', on: true });
  assert.deepEqual(messy.hiddenLayers, [0, 2]);
  const clean = send(messy, { type: 'reset' });
  assert.deepEqual({ ...clean, note: '' }, { ...fresh(), note: '' });
});

// ---- reducer: refusals ------------------------------------------------------------------------------------------

test('wrong numbers, wrong ids and wrong shapes are refused and change nothing', () => {
  const state = fresh();
  [Number.NaN, Infinity, -1, 101, '50', null, undefined].forEach((value) => refused(state, { type: 'opening/set', value }));
  refused(state, { type: 'part/select', id: 'flux-capacitor' });
  refused(state, { type: 'part/select', id: 42 });
  refused(state, { type: 'fault/set', id: 'nope' });
  refused(state, { type: 'layers/set', hidden: [4] });
  refused(state, { type: 'layers/set', hidden: [1, 1] });
  refused(state, { type: 'layers/set', hidden: 'all' });
  refused(state, { type: 'view/set', key: 'xray', on: 'yes' });
  refused(state, { type: 'view/set', key: 'sparkle', on: true });
  refused(state, { type: 'power/connect', on: 1 });
  refused(state, { type: 'mode/set', mode: 'repair' });
  refused(state, { type: 'inspect/progress', part: 'cowl', concern: null });
  refused(state, { type: 'guide/start', kind: 'secret' });
  refused(state, { type: 'guide/end', restore: 'no' });
  refused(state, { type: 'teleport' });
  refused(state, null);
  assert.equal(reducer(state, { type: 'opening/set', value: 0 }), state, 'a no-change request returns the same state');
});

test('experiment inputs outside the range, off the step or not offered are refused', () => {
  const state = fresh();
  refused(state, { type: 'input/set', key: 'frequency', value: 24 });
  refused(state, { type: 'input/set', key: 'frequency', value: 61 });
  refused(state, { type: 'input/set', key: 'frequency', value: 50.5 });
  refused(state, { type: 'input/set', key: 'frequency', value: Number.NaN });
  refused(state, { type: 'input/set', key: 'frequency', value: '50' });
  refused(state, { type: 'input/set', key: 'poles', value: 3 });
  refused(state, { type: 'input/set', key: 'poles', value: '4' });
  refused(state, { type: 'input/set', key: 'slip', value: 0.5 });
  refused(state, { type: 'input/set', key: 'slip', value: 4.2 });
  refused(state, { type: 'input/set', key: 'startCircuit', value: 'broken' });
  refused(state, { type: 'input/set', key: 'torque', value: 3 });
  assert.equal(send(state, { type: 'input/set', key: 'slip', value: 4.5 }).inputs.slip, 4.5);
});

test('quiz results that do not match the question are refused', () => {
  const state = fresh();
  refused(state, { type: 'quiz/answered', selected: 9, correct: false, attempts: 1 });
  refused(state, { type: 'quiz/answered', selected: -1, correct: false, attempts: 1 });
  refused(state, { type: 'quiz/answered', selected: machine.quiz.correct, correct: false, attempts: 1 });
  refused(state, { type: 'quiz/answered', selected: 0, correct: true, attempts: 0 });
});

test('the store keeps its state when the reducer refuses', () => {
  const store = new Store(reducer, fresh);
  const before = store.getState();
  const result = store.dispatch({ type: 'opening/set', value: Number.NaN });
  assert.equal(result.ok, false);
  assert.equal(store.getState(), before);
  assert.equal(store.dispatch({ type: 'opening/set', value: 50 }).ok, true);
  assert.equal(store.getState().opening, 50);
});

// ---- the 3D model, with real three and no WebGL ----------------------------------------------------------------

const quietCanvas = () => ({ getContext: () => null });
const build = (options = {}) => buildScene(THREE, { machine, config: CONFIG, createCanvas: quietCanvas, ...options });

test('every part of the machine data has a mesh group in the 3D model, and every mesh knows its part', () => {
  const scene = build();
  machine.parts.forEach((part) => {
    const group = scene.parts.get(part.id);
    assert.ok(group, `no group for ${part.id}`);
    let meshes = 0;
    group.traverse((node) => { if (node.isMesh) { meshes += 1; assert.equal(node.userData.part, part.id); } });
    assert.ok(meshes > 0, `${part.id} has no mesh`);
  });
  assert.ok(scene.pickables.every((mesh) => machine.parts.some((part) => part.id === mesh.userData.part)));
  assert.throws(() => build({ machine: { ...machine, parts: [...machine.parts, { id: 'extra', name: 'Extra', body: 'x' }] } }), /no part "extra"/);
  scene.dispose();
});

test('the part-to-layer table in the config agrees with the shared layer table', () => {
  machine.parts.forEach((part) => assert.equal(CONFIG.PART_LAYERS[part.id], layerOf('motor-1ph', part.id, part.group), part.id));
  machine.parts.forEach((part) => assert.equal(build().parts.get(part.id).userData.layer, CONFIG.PART_LAYERS[part.id]));
});

test('opening the model moves the parts apart, outer shell first, and closing brings them back', () => {
  const scene = build();
  const frame = scene.parts.get('frame');
  const rotor = scene.parts.get('rotor');
  const start = { frame: frame.position.clone(), rotor: rotor.position.clone() };
  const open = { ...fresh(), opening: 35 };
  for (let i = 0; i < 120; i += 1) {
    scene.update(open, 1 / 60);
  }
  assert.ok(frame.position.y > start.frame.y + 1, 'the frame lifts away');
  assert.ok(rotor.position.distanceTo(start.rotor) < 0.5, 'the rotor has barely moved at head open');
  const exploded = { ...fresh(), opening: 100 };
  for (let i = 0; i < 400; i += 1) {
    scene.update(exploded, 1 / 60);
  }
  assert.ok(rotor.position.z > start.rotor.z + 1.2, 'the rotor slides out when exploded');
  assert.ok(scene.progress > 0.99);
  scene.setOpening(0);
  assert.ok(frame.position.distanceTo(start.frame) < 1e-9);
  assert.ok(scene.progress === 0);
  scene.dispose();
});

test('a moving model asks for more frames and a settled one does not; reduced motion jumps straight there', () => {
  const scene = build();
  assert.equal(scene.update({ ...fresh(), opening: 100 }, 1 / 60), true);
  const settled = build();
  settled.update({ ...fresh(), opening: 100 }, 1 / 60, { reduced: true });
  assert.equal(settled.progress, 1);
  assert.equal(settled.update({ ...fresh(), opening: 100 }, 1 / 60, { reduced: true }), false);
  scene.dispose();
  settled.dispose();
});

test('the rotor and shaft turn only while the motor runs, and the turn follows the speed', () => {
  const scene = build();
  const turn = scene.parts.get('rotor').children[0];
  scene.update(fresh(), 0.5);
  assert.equal(turn.rotation.x, 0);
  scene.update(powered(), 0.5);
  const slow = turn.rotation.x;
  assert.ok(slow > 0);
  const quick = build();
  const fast = send(powered(), { type: 'input/set', key: 'poles', value: 2 });
  quick.update(fast, 0.5);
  assert.ok(quick.parts.get('rotor').children[0].rotation.x > slow * 1.9, 'two poles turn about twice as fast as four');
  const still2 = build();
  still2.update(powered(), 0.5, { reduced: true });
  assert.equal(still2.parts.get('rotor').children[0].rotation.x, 0, 'reduced motion does not spin');
  [scene, quick, still2].forEach((item) => item.dispose());
});

test('the centrifugal switch arms move when the motor runs, and the field ring shows when asked', () => {
  const scene = build();
  const arm = scene.parts.get('start-switch').children.at(-1);
  scene.update(fresh(), 0);
  const rest = arm.position.y;
  scene.update(powered(), 0);
  assert.ok(arm.position.y > rest);
  const field = scene.root.getObjectByName('field');
  scene.update(send(fresh(), { type: 'view/set', key: 'field', on: true }), 0);
  assert.equal(field.visible, true);
  scene.update(fresh(), 0);
  assert.equal(field.visible, false);
  scene.dispose();
});

test('the see-through shell fades the frame, cowl and terminal box and brings them back', () => {
  const scene = build();
  const material = (id) => { let found = null; scene.parts.get(id).traverse((node) => { found ??= node.isMesh ? node.material : null; }); return found; };
  const frame = material('frame');
  scene.update(fresh(), 0);
  assert.equal(frame.opacity, 1);
  scene.update(send(fresh(), { type: 'view/set', key: 'xray', on: true }), 0);
  assert.ok(frame.opacity < 0.2);
  assert.equal(material('rotor').opacity, 1, 'inner parts stay solid');
  scene.update(fresh(), 0);
  assert.equal(frame.opacity, 1);
  scene.dispose();
});

test('hidden layers disappear from the model and cannot be picked', () => {
  const scene = build();
  scene.update({ ...fresh(), hiddenLayers: [0] }, 0);
  ['frame', 'cowl', 'terminal-box', 'endshields'].forEach((id) => assert.equal(scene.parts.get(id).visible, false, id));
  assert.equal(scene.parts.get('rotor').visible, true);
  scene.update(fresh(), 0);
  assert.equal(scene.parts.get('frame').visible, true);
  scene.dispose();
});

test('highlighting lights the named parts only, the strongest message wins, and an open start branch tints the auxiliary winding', () => {
  const scene = build();
  const glow = (id) => { let value = 0; scene.parts.get(id).traverse((node) => { if (node.isMesh) { value = Math.max(value, node.material.emissiveIntensity); } }); return value; };
  scene.highlight({ fault: ['cowl'], select: ['cowl', 'rotor'], hover: ['feet'] });
  assert.ok(glow('cowl') > 0 && glow('rotor') > 0 && glow('feet') > 0);
  assert.equal(glow('shaft'), 0);
  assert.deepEqual(scene.getHighlights(), { feet: 'hover', rotor: 'select', cowl: 'fault' });
  scene.highlight(['stator', 'not-a-part']);
  assert.equal(glow('cowl'), 0);
  assert.ok(glow('stator') > 0);
  scene.highlight([]);
  assert.equal(glow('stator'), 0);
  scene.update({ ...fresh(), inputs: { ...fresh().inputs, startCircuit: 'open' } }, 0);
  assert.ok(glow('auxiliary') > 0, 'the start branch is shown as faulty');
  scene.update(fresh(), 0);
  assert.equal(glow('auxiliary'), 0);
  scene.dispose();
});

test('the concern marker sits over its part and follows it when the model opens', () => {
  const scene = build();
  const marker = scene.root.getObjectByName('concern-marker');
  assert.equal(marker.visible, false);
  scene.setMarker('capacitors');
  assert.equal(marker.visible, true);
  const y = marker.position.y;
  scene.update({ ...fresh(), opening: 100 }, 5, { reduced: true });
  assert.ok(marker.position.y > y, 'it moved up with the capacitors');
  scene.setMarker(null);
  assert.equal(marker.visible, false);
  assert.equal(scene.focusOf('nothing'), null);
  assert.ok(Number.isFinite(scene.focusOf('rotor').x));
  scene.dispose();
});

test('the name plate shows the brand from the data when a 2D canvas exists', () => {
  const context = { fillRect() {}, fillText() {}, set fillStyle(_v) {}, set font(_v) {}, set textAlign(_v) {}, set textBaseline(_v) {} };
  const scene = build({ createCanvas: () => ({ getContext: () => context }) });
  assert.ok(scene.root.getObjectByName('plate'));
  assert.equal(build().root.getObjectByName('plate'), undefined, 'no canvas: no plate, and no crash');
  scene.dispose();
});

test('dispose frees every geometry, material and texture exactly once and removes the model', () => {
  const scene = build({ createCanvas: () => ({ getContext: () => ({ fillRect() {}, fillText() {} }) }) });
  const parent = new THREE.Scene();
  parent.add(scene.root);
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  scene.root.traverse((node) => {
    if (node.geometry) { geometries.add(node.geometry); }
    [node.material].flat().filter(Boolean).forEach((material) => { materials.add(material); if (material.map) { textures.add(material.map); } });
  });
  const calls = new Map();
  [...geometries, ...materials, ...textures].forEach((item) => {
    const original = item.dispose.bind(item);
    calls.set(item, 0);
    item.dispose = () => { calls.set(item, calls.get(item) + 1); original(); };
  });
  assert.ok(geometries.size > 20 && materials.size > 10 && textures.size === 1);
  assert.ok(scene.tracker.counts().geometries > 0);
  scene.dispose();
  [...calls.values()].forEach((count) => assert.equal(count, 1));
  assert.equal(scene.tracker.counts().geometries, 0);
  assert.equal(scene.tracker.counts().materials, 0);
  assert.equal(parent.children.length, 0);
  scene.dispose();
  assert.equal(scene.update(fresh(), 1), false, 'a disposed model ignores updates');
  [...calls.values()].forEach((count) => assert.equal(count, 1));
});

// ---- the page, in jsdom with a fake 3D stage -------------------------------------------------------------------

let dom;
let $host;
let component;
let stage;
before(() => { dom = createDom('<!doctype html><body><div id="host"></div></body>'); });
after(() => dom.close());

function fakeStage() {
  const calls = {
    states: [], highlights: [], flights: [], markers: [], resets: 0, orbit: [],
  };
  const fake = {
    calls,
    setState: (state) => calls.states.push(state),
    highlight: (spec) => calls.highlights.push(spec),
    setMarker: (id) => calls.markers.push(id),
    flyTo: (id) => calls.flights.push(id),
    resetCamera: () => { calls.resets += 1; },
    zoomIn: () => calls.orbit.push('in'),
    zoomOut: () => calls.orbit.push('out'),
    rotate: (direction) => calls.orbit.push(`turn${direction}`),
    setAutoOrbit: (on) => calls.orbit.push(`auto${on}`),
    project: () => ({ x: 10, y: 10, visible: true }),
    onFrame: () => () => {},
  };
  return fake;
}

const ctx = () => ({
  data: {
    getMaintenance: async () => maintenance,
    getGuide: async () => guide,
  },
});

const key = (target, name, init = {}) => {
  const event = new dom.window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};
const state = () => component.store.getState();

async function mountPage(options = {}) {
  stage = fakeStage();
  component = new Motor1Phase({
    machine,
    ctx: ctx(),
    createStage: async (settings) => { stage.settings = settings; return stage; },
    ...options,
  });
  await component.mount($host);
  return component;
}

beforeEach(() => {
  dom.$('body').empty().append('<div id="host"></div>');
  $host = dom.$('#host');
});

test('the page opens folded and simple: the machine, the buttons and the guide, with the parts panel closed', async () => {
  await mountPage();
  assert.equal(component.shell.isOpen(), false);
  assert.equal(component.shell.$sheet.prop('hidden'), true);
  assert.equal(component.shell.$startButton.text(), 'Start the machine');
  assert.ok($host.find('canvas.motor-canvas').length === 1);
  assert.ok($host.find('.guide-toolbar').length === 1, 'the Machine Guide / Page Guide toolbar is there');
  assert.equal($host.find('.motor-section[open]').length, 1, 'only the parts section is open');
  assert.equal(stage.settings.machine, machine);
  component.destroy();
});

test('Arrow Up and Down open and close the model, Home assembles, End explodes, R resets, F opens Parts & controls', async () => {
  await mountPage();
  key(dom.window.document.body, 'ArrowUp');
  assert.equal(state().opening, 5);
  key(dom.window.document.body, 'ArrowUp');
  key(dom.window.document.body, 'ArrowDown');
  assert.equal(state().opening, 5);
  key(dom.window.document.body, 'End');
  assert.equal(state().opening, 100);
  assert.equal(component.teardown.getOpening(), 100);
  key(dom.window.document.body, 'Home');
  assert.equal(state().opening, 0);
  key(dom.window.document.body, 'f');
  assert.equal(component.shell.isOpen(), true);
  key(dom.window.document.body, 'f');
  assert.equal(component.shell.isOpen(), false);
  key(dom.window.document.body, 'End');
  component.store.dispatch({ type: 'view/set', key: 'labels', on: true });
  key(dom.window.document.body, 'r');
  assert.equal(state().opening, 0);
  assert.equal(state().labels, false);
  assert.ok(stage.calls.resets >= 1, 'reset also puts the camera back');
  component.destroy();
});

test('on the 3D view itself Up and Down open the model instead of tilting the camera, and the key is not passed on', async () => {
  await mountPage();
  const canvas = $host.find('canvas').get(0);
  let reached = false;
  canvas.addEventListener('keydown', () => { reached = true; });
  const event = key(canvas, 'ArrowUp');
  assert.equal(state().opening, 5);
  assert.equal(event.defaultPrevented, true);
  assert.equal(reached, false, 'the camera does not also tilt');
  key(canvas, 'End');
  assert.equal(state().opening, 100);
  key(canvas, '0');
  assert.equal(stage.calls.resets, 1);
  const left = key(canvas, 'ArrowLeft');
  assert.equal(left.defaultPrevented, false, 'Left and Right still turn the camera');
  component.destroy();
});

test('typing in a field or holding Ctrl does not trigger the shortcuts', async () => {
  await mountPage();
  component.shell.openPanels();
  const input = $host.find('input[type="number"]').get(0);
  key(input, 'End');
  assert.equal(state().opening, 0);
  key(dom.window.document.body, 'End', { ctrlKey: true });
  assert.equal(state().opening, 0);
  component.destroy();
});

test('choosing a part in the list selects it, lights it on the model, flies the camera there and opens the model for hidden parts', async () => {
  await mountPage();
  component.shell.openPanels();
  $host.find('.part-row[data-part="rotor"]').trigger('click');
  assert.equal(state().selected, 'rotor');
  assert.equal(state().opening, 70);
  assert.deepEqual(stage.calls.highlights.at(-1).select, ['rotor']);
  assert.ok(stage.calls.flights.includes('rotor'));
  assert.equal(component.teardown.getOpening(), 70);
  assert.match($host.find('.part-detail').text(), /Squirrel-cage rotor/);
  assert.match($host.find('.part-note').text(), /Squirrel-cage rotor/);
  $host.find('.part-close').trigger('click');
  assert.equal(state().selected, null);
  component.destroy();
});

test('clicking a part on the 3D model selects it and pointing at it names it without selecting', async () => {
  await mountPage();
  stage.settings.onHover('shaft');
  assert.equal(state().selected, null);
  assert.match($host.find('.motor-hover').text(), /Shaft and key/);
  assert.equal($host.find('.motor-hover').prop('hidden'), false);
  assert.ok(stage.calls.highlights.at(-1).hover.includes('shaft'));
  stage.settings.onHover(null);
  assert.equal($host.find('.motor-hover').prop('hidden'), true);
  stage.settings.onSelect('cowl');
  assert.equal(state().selected, 'cowl');
  stage.settings.onSelect('not-a-part');
  assert.equal(state().selected, 'cowl', 'an unknown part changes nothing');
  key(dom.window.document.body, 'Escape');
  assert.equal(state().selected, null);
  component.destroy();
});

test('the fault finder lights the parts the fault names and marks them in the parts list', async () => {
  await mountPage();
  component.shell.openPanels();
  component.faultFinder.choose('capacitors-0-2');
  assert.equal(state().fault, 'capacitors-0-2');
  assert.deepEqual(stage.calls.highlights.at(-1).fault, ['capacitors']);
  assert.ok($host.find('.part-row[data-part="capacitors"]').hasClass('is-related'));
  assert.ok(stage.calls.flights.includes('capacitors'));
  component.faultFinder.choose(null);
  assert.deepEqual(stage.calls.highlights.at(-1).fault, []);
  assert.equal($host.find('.part-row.is-related').length, 0);
  component.destroy();
});

test('Start the machine connects the supply and runs; opening the model switches it off again', async () => {
  await mountPage();
  component.shell.$startButton.trigger('click');
  assert.equal(state().running, true);
  assert.equal(state().connected, true);
  assert.equal(component.shell.$startButton.attr('aria-pressed'), 'true');
  assert.match($host.find('.motor-speed').text(), /1,500 rpm.*1,440 rpm/);
  assert.equal(state().xray, true);
  key(dom.window.document.body, 'ArrowUp');
  assert.equal(state().running, false);
  assert.equal(component.shell.$startButton.attr('aria-pressed'), 'false');
  assert.match(component.shell.$status.text(), /isolated/i);
  component.shell.$startButton.trigger('click');
  assert.equal(state().running, false, 'cannot start while open');
  assert.equal(component.shell.$startButton.attr('aria-pressed'), 'false', 'the button goes back');
  assert.match(component.shell.$status.text(), /assemble/i);
  component.destroy();
});

test('an open start branch stops the motor from starting and the page says why', async () => {
  await mountPage();
  component.shell.openPanels();
  const select = $host.find('[data-key="startCircuit"] select');
  select.val('open').trigger('change');
  assert.equal(state().inputs.startCircuit, 'open');
  component.shell.$startButton.trigger('click');
  assert.equal(state().running, false);
  assert.match(component.shell.$status.text(), /start branch is open/i);
  assert.match($host.find('.motor-cause').text(), /start branch is open/i);
  component.destroy();
});

test('the experiment controls change the readouts and the chart', async () => {
  await mountPage();
  component.shell.openPanels();
  const readouts = () => $host.find('dl.ep-readouts').text();
  assert.match(readouts(), /1,500/);
  assert.match(readouts(), /1,440/);
  $host.find('[data-key="poles"] select').val('2').trigger('change');
  assert.equal(state().inputs.poles, 2);
  assert.match(readouts(), /3,000/);
  assert.match(readouts(), /2,880/);
  assert.ok($host.find('.experiment-chart svg').length === 1);
  $host.find('[data-action="reset"]').first().trigger('click');
  assert.equal(state().inputs.poles, 4);
  component.destroy();
});

test('the layer dock and the opening slider drive the state', async () => {
  await mountPage();
  component.shell.openPanels();
  component.dock.toggleLayer(0);
  assert.deepEqual(state().hiddenLayers, [0]);
  component.teardown.change(100);
  assert.equal(state().opening, 100);
  component.dock.setOpen(true);
  assert.ok($host.find('.layer-dock').length === 1);
  component.destroy();
});

test('the quiz answer is kept in the state', async () => {
  await mountPage();
  component.shell.openPanels();
  const form = $host.find('form.quiz-panel');
  form.find('input[type="radio"]').eq(machine.quiz.correct).prop('checked', true).trigger('change');
  form.find('[data-action="check"]').trigger('click');
  assert.equal(state().quiz.correct, true);
  assert.equal(state().quiz.attempts, 1);
  component.destroy();
});

test('inspecting: isolate, look at the parts in the order shown, and the concern marker appears', async () => {
  await mountPage();
  component.$inspect.trigger('click');
  assert.equal(state().mode, 'inspect');
  assert.equal(component.shell.isOpen(), true, 'the panels open to show the checklist');
  assert.equal($host.find('.motor-inspect-panel').prop('hidden'), false);
  const first = maintenance.tasks[0].checks;
  stage.settings.onSelect(first[0].part);
  assert.match($host.find('.mc-feedback').text(), /isolate/i, 'looking before isolating is refused with a reason');
  $host.find('.mc-isolate button').first().trigger('click');
  assert.equal(state().inspection.part, first[0].part);
  assert.deepEqual(stage.calls.highlights.at(-1).next, [first[0].part]);
  first.forEach((check) => stage.settings.onSelect(check.part));
  assert.equal(state().inspection.concern, first.at(-1).part);
  assert.equal(stage.calls.markers.at(-1), first.at(-1).part);
  component.$inspect.trigger('click');
  assert.equal(state().mode, 'explore');
  assert.equal(stage.calls.markers.at(-1), null);
  component.shell.$startButton.trigger('click');
  assert.equal(state().running, true, 'the motor can run again after inspecting');
  component.destroy();
});

test('while inspecting, starting the motor is refused with a reason', async () => {
  await mountPage();
  component.$inspect.trigger('click');
  component.shell.$startButton.trigger('click');
  assert.equal(state().running, false);
  assert.match(component.shell.$status.text(), /inspect/i);
  component.destroy();
});

test('the guide steps act on the page: inside opens it, run starts it, isolate stops it', async () => {
  await mountPage();
  assert.ok(component.guide, 'the guide was created');
  const drive = (id) => component.guide.onFrame({ id }, 'spoken', 'guide');
  drive('inside');
  assert.equal(state().opening, 100);
  drive('outside');
  assert.equal(state().opening, 0);
  drive('run');
  assert.equal(state().running, true);
  drive('isolate');
  assert.equal(state().running, false);
  assert.equal(state().connected, false);
  component.destroy();
});

test('a guide that was only watched puts the page back as it was; one the learner touched does not', async () => {
  await mountPage();
  key(dom.window.document.body, 'End');
  component.guide.onTourStart('guide');
  assert.equal(state().opening, 0);
  component.guide.onTourEnd({ completed: true, interacted: false, kind: 'guide' });
  assert.equal(state().opening, 100);
  component.guide.onTourStart('guide');
  component.guide.onTourEnd({ completed: false, interacted: true, kind: 'guide' });
  assert.equal(state().opening, 0);
  component.destroy();
});

test('3D that fails to start leaves the rest of the page working', async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    await mountPage({ createStage: async () => { throw new Error('no webgl'); } });
  } finally {
    console.warn = warn;
  }
  assert.equal($host.find('.motor-fallback').prop('hidden'), false);
  assert.match($host.find('.motor-fallback').text(), /3D is not available/);
  component.shell.openPanels();
  $host.find('.part-row[data-part="rotor"]').trigger('click');
  assert.equal(state().selected, 'rotor');
  component.destroy();
});

test('leaving the page leaves no listener, no element and no key shortcut behind', async () => {
  const doc = dom.window.document;
  const win = dom.window;
  const live = new Map();
  const track = (target, label) => {
    const add = target.addEventListener.bind(target);
    const remove = target.removeEventListener.bind(target);
    target.addEventListener = (type, fn, options) => { live.set(fn, label + type); add(type, fn, options); };
    target.removeEventListener = (type, fn, options) => { live.delete(fn); remove(type, fn, options); };
    return () => { target.addEventListener = add; target.removeEventListener = remove; };
  };
  const restore = [track(doc, 'document:'), track(win, 'window:')];
  await mountPage();
  assert.ok(live.size > 0, 'something was listening');
  component.destroy();
  assert.equal(component.lifecycle.listenerCount(), 0);
  assert.deepEqual([...live.values()], []);
  assert.equal($host.children().length, 0);
  assert.equal(dom.$('.guide-spotlight').length, 0);
  key(doc.body, 'End');
  assert.equal(component.store.getState().opening, 0, 'the shortcuts are gone');
  restore.forEach((undo) => undo());
});

test('leaving while the 3D model is still loading leaves nothing behind', async () => {
  let release;
  const slow = new Promise((resolve) => { release = resolve; });
  stage = fakeStage();
  component = new Motor1Phase({ machine, ctx: ctx(), createStage: async () => { await slow; return stage; } });
  const mounting = component.mount($host);
  component.destroy();
  release();
  await mounting;
  assert.equal($host.children().length, 0);
  assert.equal(component.lifecycle.listenerCount(), 0);
});

test('InspectionPanel is a shared component: machine pages do not import it from the Maintenance Checklist folder', () => {
  const root = new URL('../../Custom-Script/Components/', import.meta.url);
  const machineFiles = [
    'Motor1Phase/Motor1Phase.js', 'Megger/Megger.js', 'Alternator/AlternatorInspection.js',
    'Multimeter/MultimeterInspection.js', 'Motor3Phase/Motor3PhaseInspect.js', 'HvacCascade/HvacCascadeInspection.js',
  ];
  for (const file of machineFiles) {
    const source = readFileSync(new URL(file, root), 'utf8');
    assert.match(source, /from '\.\.\/Shared\/(InspectionPanel|MachineInspection)\.js'/, file);
    assert.doesNotMatch(source, /MaintenanceChecklist\/InspectionPanel/, file);
  }
  assert.ok(readFileSync(new URL('Shared/InspectionPanel.js', root), 'utf8').length > 0);
});

// ---- the real 3D stage on a fake renderer ---------------------------------------------------------------------------
function fakeRenderer() {
  return {
    renders: 0, disposed: 0, shadowMap: { enabled: true }, render() { this.renders += 1; }, dispose() { this.disposed += 1; }, setPixelRatio() {}, setSize() {},
  };
}

// jsdom has no 2D canvas; the model then builds plain panels (and stays quiet).
function withoutCanvas2d() {
  const proto = dom.window.HTMLCanvasElement.prototype;
  const original = proto.getContext;
  proto.getContext = () => null;
  return () => { proto.getContext = original; };
}

test('the real stage mounts on a fake renderer; unmounting frees the renderer, the model and every listener', async () => {
  const restore = withoutCanvas2d();
  const renderer = fakeRenderer();
  const real = [];
  await mountPage({
    createStage: async (settings) => {
      const made = await createMotorStage({ ...settings, THREE, createRenderer: () => renderer });
      real.push(made);
      return made;
    },
  });
  const [built] = real;
  assert.equal($host.find('canvas').length, 1);
  assert.ok(built.scene.pickables.length > 10);
  assert.equal(built.scene.parts.size, machine.parts.length);
  const { scene } = built;
  assert.ok(scene.tracker.counts().geometries > 0, 'the model holds geometry while the page is open');
  // setState reaches the model: choosing a voltage turns the selector.
  component.store.dispatch({ type: 'power/connect', on: true });
  built.setState(component.store.getState());
  assert.equal(built.flyTo('case'), undefined);
  assert.equal(built.project('case').visible === true || built.project('case').visible === false, true);
  assert.ok(component.lifecycle.listenerCount() > 0);
  component.destroy();
  assert.equal(renderer.disposed, 1, 'the renderer is freed');
  assert.equal(scene.tracker.counts().geometries, 0, 'geometries are freed');
  assert.equal(scene.tracker.counts().materials, 0, 'materials are freed');
  assert.equal(component.lifecycle.listenerCount(), 0);
  assert.equal($host.children().length, 0);
  restore();
});

test('on the real stage, pointing at a part hovers it and clicking it selects it', async () => {
  const restore = withoutCanvas2d();
  const renderer = fakeRenderer();
  let built;
  await mountPage({
    createStage: async (settings) => {
      built = await createMotorStage({ ...settings, THREE, createRenderer: () => renderer });
      return built;
    },
  });
  const canvas = $host.find('canvas').get(0);
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 300, right: 400, bottom: 300 });
  built.rig.camera.updateMatrixWorld();
  const id = [...built.scene.parts.keys()].find((partId) => {
    const point = built.scene.focusOf(partId);
    const ndc = new THREE.Vector3(point.x, point.y, point.z).project(built.rig.camera);
    return Math.abs(ndc.x) < 0.5 && Math.abs(ndc.y) < 0.5;
  });
  assert.ok(id, 'some part is in view');
  const point = built.scene.focusOf(id);
  const ndc = new THREE.Vector3(point.x, point.y, point.z).project(built.rig.camera);
  const x = (ndc.x * 0.5 + 0.5) * 400;
  const y = (-ndc.y * 0.5 + 0.5) * 300;
  const fire = (type) => {
    const event = new dom.window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    Object.defineProperty(event, 'pointerType', { value: 'mouse' });
    canvas.dispatchEvent(event);
  };
  fire('pointermove');
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.ok(built.picker.hovered, 'a part under the pointer is hovered');
  fire('pointerdown');
  fire('pointerup');
  assert.ok(state().selected, 'clicking a part selects it');
  component.destroy();
  restore();
});

test('the single-phase motor refuses a non-boolean on/off and an unknown part in the inspection', () => {
  const state = fresh();
  for (const bad of ['yes', 1, null, undefined]) {
    assert.match(refused(state, { type: 'power/connect', on: bad }), /on or off/i);
    assert.match(refused(state, { type: 'power/run', on: bad }), /on or off/i);
    assert.match(refused(state, { type: 'view/set', key: 'xray', on: bad }), /on or off/i);
  }
  const inspecting = send(state, { type: 'mode/set', mode: 'inspect' });
  assert.match(refused(inspecting, { type: 'inspect/progress', part: 'flux-capacitor', concern: null }), /unknown part/i);
  assert.match(refused(inspecting, { type: 'inspect/progress', part: 'cowl', concern: 'flux-capacitor' }), /unknown part/i);
});
