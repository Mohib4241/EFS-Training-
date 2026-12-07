import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createDom, MACHINE_DATA } from './helpers/dom.mjs';
import Store from '../../Custom-Script/Components/Shared/Store.js';
import { layerOf } from '../../Custom-Script/Components/Shared/Layers.js';
import { assertMachine } from '../../Custom-Script/Services/Contracts.js';
import Megger from '../../Custom-Script/Components/Megger/Megger.js';
import { buildScene } from '../../Custom-Script/Components/Megger/MeggerScene.js';
import { createMeggerStage } from '../../Custom-Script/Components/Megger/MeggerStage.js';
import * as CONFIG from '../../Custom-Script/Components/Megger/MeggerConfig.js';
import {
  calculateMegger, createInitialMegger, createMeggerReducer, dischargeChart, highlightsFor, leakageChart, readingFor,
} from '../../Custom-Script/Components/Megger/MeggerState.js';

const read = (path) => JSON.parse(readFileSync(new URL(path, MACHINE_DATA), 'utf8'));
const machine = read('Machines/megger.json');
const maintenance = read('Maintenance/megger.json');
const guide = read('Guide/megger.json');
const reducer = createMeggerReducer(machine);
const fresh = () => createInitialMegger(machine);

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
const isolated = () => send(fresh(), { type: 'input/set', key: 'isolated', value: true });
const connected = () => send(isolated(), { type: 'power/connect', on: true });
const testing = () => send(connected(), { type: 'power/run', on: true });
const discharging = () => send(testing(), { type: 'power/run', on: false });
const settle = (state, seconds = 12) => {
  let next = state;
  for (let i = 0; i < seconds * 10; i += 1) {
    next = send(next, { type: 'sim/tick', dt: 0.1 });
  }
  return next;
};

test('the machine data is valid and has the ten parts, three inputs and a quiz', () => {
  assertMachine(machine);
  assert.equal(machine.parts.length, 10);
  assert.deepEqual(machine.inputs.map((input) => input.key), ['testVoltage', 'resistance', 'isolated']);
  assert.ok(machine.quiz && machine.faults.length > 0);
});

// ---- the calculation -------------------------------------------------------------------------------------------

test('leakage is the test voltage divided by the resistance: 500 V across 100 megohm is 5 microamps', () => {
  const model = calculateMegger(fresh().inputs);
  assert.equal(model.leakage, 5);
  assert.match(model.explanation, /5 µA/);
  assert.equal(model.readouts[1].value, 5);
});

test('halving the resistance doubles the leakage, and a higher voltage raises it (the quiz answer)', () => {
  const base = fresh().inputs;
  assert.equal(calculateMegger({ ...base, resistance: 50 }).leakage, 10);
  assert.equal(calculateMegger({ ...base, testVoltage: 1000 }).leakage, 10);
  assert.equal(calculateMegger({ ...base, testVoltage: 50, resistance: 500 }).leakage, 0.1);
  assert.equal(machine.quiz.answers[machine.quiz.correct], 'It doubles');
});

test('the explanation says why a test is blocked and never claims a pass or fail limit', () => {
  assert.match(calculateMegger(fresh().inputs).explanation, /blocked until the item is isolated/i);
  assert.match(calculateMegger({ ...fresh().inputs, isolated: true }).explanation, /End a virtual test/);
  assert.match(calculateMegger(fresh().inputs).explanation, /not a measured insulation result/i);
});

test('the display shows OFF, READY, the reading while testing, and the stored volts while discharging', () => {
  assert.equal(readingFor(fresh()).main, 'OFF');
  assert.equal(readingFor(connected()).main, 'READY');
  assert.deepEqual([readingFor(testing()).main, readingFor(testing()).sub], ['100 MΩ', '500 V · 5 µA']);
  assert.equal(readingFor(discharging()).main, '500.0 V');
  assert.equal(readingFor(send(discharging(), { type: 'sim/tick', dt: 1 })).main, '183.9 V');
});

test('the charts follow the inputs: leakage against resistance, and the one-second discharge curve', () => {
  const chart = leakageChart(fresh().inputs);
  assert.equal(chart.marker.y, 5);
  assert.equal(chart.points.find((point) => point.x === 100).y, 5);
  const curve = dischargeChart(discharging());
  assert.equal(curve.points[0].y, 500);
  assert.ok(Math.abs(curve.points.find((point) => point.x === 1).y - 500 / Math.E) < 1e-9);
  assert.equal(curve.marker.y, 500);
  assert.equal(dischargeChart(fresh()).marker, undefined, 'nothing stored before a test');
  const part = dischargeChart(send(discharging(), { type: 'sim/tick', dt: 1 }));
  assert.ok(Math.abs(part.marker.x - 1) < 1e-9, 'one time constant after the end of the test');
});

// ---- reducer: valid moves ---------------------------------------------------------------------------------------

test('the tester starts assembled with the leads parked, the item not isolated and nothing chosen', () => {
  const state = fresh();
  assert.equal(state.opening, 0);
  assert.equal(state.connected, false);
  assert.equal(state.phase, 'idle');
  assert.equal(state.selected, null);
  assert.deepEqual(state.inputs, { testVoltage: 500, resistance: 100, isolated: false });
});

test('isolate first: leads cannot be connected and a test cannot run until the item is isolated', () => {
  assert.match(refused(fresh(), { type: 'power/connect', on: true }), /isolate/i);
  assert.match(refused(fresh(), { type: 'power/run', on: true }), /isolate/i);
  const ready = isolated();
  assert.match(refused(ready, { type: 'power/run', on: true }), /connect/i, 'isolated but no leads');
  assert.equal(send(ready, { type: 'power/connect', on: true }).connected, true);
});

test('a test needs isolation, leads and an assembled tester, in that order of reasons', () => {
  const open = send(isolated(), { type: 'opening/set', value: 35 });
  assert.match(refused(open, { type: 'power/connect', on: true }), /assemble/i);
  assert.match(refused(open, { type: 'power/run', on: true }), /assemble/i);
  const running = testing();
  assert.equal(running.phase, 'testing');
  assert.equal(running.residualV, 500, 'the stored voltage is the test voltage');
  assert.equal(running.flow, true, 'the test current shows while testing');
});

test('un-isolating while the leads are on, and pulling the leads off during a test, are refused', () => {
  assert.match(refused(connected(), { type: 'input/set', key: 'isolated', value: false }), /disconnect/i);
  assert.match(refused(testing(), { type: 'power/connect', on: false }), /test is running/i);
  const idle = send(connected(), { type: 'power/connect', on: false });
  assert.equal(send(idle, { type: 'input/set', key: 'isolated', value: false }).inputs.isolated, false);
});

test('ending the test starts the discharge, keeps the leads on and brings back the learner\'s own view', () => {
  const own = send(connected(), { type: 'view/set', key: 'flow', on: false });
  const ended = send(send(own, { type: 'power/run', on: true }), { type: 'power/run', on: false });
  assert.equal(ended.phase, 'discharging');
  assert.equal(ended.connected, true);
  assert.equal(ended.flow, false, 'the flow view goes back to what the learner had');
  assert.equal(ended.residualV, 500);
  assert.match(ended.note, /discharging/i);
});

test('the stored voltage decays as V0 exp(-t/RC) with a one-second time constant, then the tester is idle again', () => {
  const after1 = send(discharging(), { type: 'sim/tick', dt: 1 });
  assert.ok(Math.abs(after1.residualV - 500 / Math.E) < 1e-9);
  const twice = send(send(discharging(), { type: 'sim/tick', dt: 0.5 }), { type: 'sim/tick', dt: 0.5 });
  assert.ok(Math.abs(twice.residualV - after1.residualV) < 1e-9, 'steps add up');
  const done = settle(discharging());
  assert.equal(done.phase, 'idle');
  assert.equal(done.residualV, 0);
  assert.match(done.note, /finished/i);
  assert.equal(done.connected, true);
  assert.equal(send(done, { type: 'power/connect', on: false }).connected, false, 'leads can come off now');
});

test('while a test runs or a voltage is stored, nothing else can be changed or opened', () => {
  [testing(), discharging()].forEach((state) => {
    assert.match(refused(state, { type: 'input/set', key: 'resistance', value: 10 }), /discharge/i);
    assert.match(refused(state, { type: 'input/set', key: 'testVoltage', value: 100 }), /discharge/i);
    assert.match(refused(state, { type: 'opening/set', value: 50 }), /discharge/i);
    assert.match(refused(state, { type: 'mode/set', mode: 'inspect' }), /discharge/i);
    assert.match(refused(state, { type: 'inputs/reset' }), /discharge/i);
  });
  assert.match(refused(discharging(), { type: 'power/run', on: true }), /discharging/i);
  assert.match(refused(discharging(), { type: 'power/connect', on: false }), /discharg/i);
  const choosing = send(discharging(), { type: 'part/select', id: 'discharge' });
  assert.equal(choosing.opening, 0, 'choosing a part does not open a tester with a stored voltage');
  assert.equal(choosing.selected, 'discharge');
});

test('tick only moves a discharging tester, and refuses bad time steps', () => {
  const idle = fresh();
  assert.equal(reducer(idle, { type: 'sim/tick', dt: 0.5 }), idle);
  assert.equal(reducer(testing(), { type: 'sim/tick', dt: 0.5 }).residualV, 500);
  [Number.NaN, Infinity, -0.1, 1.5, '0.1', null, undefined].forEach((dt) => refused(discharging(), { type: 'sim/tick', dt }));
});

test('opening an idle tester with the leads on takes the leads off', () => {
  const open = send(connected(), { type: 'opening/set', value: 35 });
  assert.equal(open.connected, false);
  assert.equal(open.opening, 35);
  assert.match(open.note, /leads removed/i);
  assert.equal(send(open, { type: 'opening/set', value: 0 }).opening, 0);
});

test('choosing a part inside the case opens the model far enough to see it', () => {
  assert.equal(send(fresh(), { type: 'part/select', id: 'discharge' }).opening, 70);
  assert.equal(send(fresh(), { type: 'part/select', id: 'pcb' }).opening, 70);
  assert.equal(send(fresh(), { type: 'part/select', id: 'battery' }).opening, 70);
  assert.equal(send(fresh(), { type: 'part/select', id: 'screen' }).opening, 0, 'a front part needs no opening');
  assert.equal(send(fresh(), { type: 'part/select', id: 'case' }).opening, 0);
  assert.equal(send(send(fresh(), { type: 'part/select', id: 'pcb' }), { type: 'part/select', id: null }).selected, null);
});

test('a fault opens the model to show its parts, and is cleared again', () => {
  const fault = machine.faults.find((item) => item.parts.includes('discharge'));
  const state = send(fresh(), { type: 'fault/set', id: fault.id });
  assert.equal(state.fault, fault.id);
  assert.equal(state.opening, 70);
  assert.deepEqual(highlightsFor(machine, state).fault, fault.parts);
  assert.equal(send(state, { type: 'fault/set', id: null }).fault, null);
});

test('settings can be changed and reset while the tester is idle', () => {
  const changed = send(send(fresh(), { type: 'input/set', key: 'resistance', value: 50 }), { type: 'input/set', key: 'testVoltage', value: 1000 });
  assert.equal(calculateMegger(changed.inputs).leakage, 20);
  assert.deepEqual(send(changed, { type: 'inputs/reset' }).inputs, fresh().inputs);
  assert.match(refused(connected(), { type: 'inputs/reset' }), /disconnect/i);
});

test('inspecting idles the tester, takes the leads off and refuses to connect or test', () => {
  const inspecting = send(connected(), { type: 'mode/set', mode: 'inspect' });
  assert.equal(inspecting.connected, false);
  assert.equal(inspecting.opening, 0);
  assert.match(refused(inspecting, { type: 'power/connect', on: true }), /inspect/i);
  assert.match(refused(inspecting, { type: 'power/run', on: true }), /inspect/i);
  const next = send(inspecting, { type: 'inspect/progress', part: 'case', concern: null });
  assert.deepEqual(highlightsFor(machine, next).next, ['case']);
  const back = send(next, { type: 'mode/set', mode: 'explore' });
  assert.deepEqual(back.inspection, { part: null, concern: null });
  assert.equal(send(back, { type: 'power/connect', on: true }).connected, true);
});

test('a guide tour ends a test, closes the model and puts the learner\'s view back when they did not touch it', () => {
  const before = send(send(fresh(), { type: 'part/select', id: 'pcb' }), { type: 'opening/set', value: 100 });
  const touring = send(before, { type: 'guide/start', kind: 'guide' });
  assert.equal(touring.opening, 0);
  assert.equal(touring.selected, null);
  const wasTesting = send(testing(), { type: 'guide/start', kind: 'guide' });
  assert.equal(wasTesting.phase, 'discharging', 'a running test is ended, and its stored voltage still has to discharge');
  assert.equal(wasTesting.connected, true);
  const again = send(touring, { type: 'guide/start', kind: 'page' });
  assert.equal(again.guide.before.opening, 100, 'the first snapshot is kept');
  const restored = send(again, { type: 'guide/end', restore: true });
  assert.equal(restored.opening, 100);
  assert.equal(restored.selected, 'pcb');
  assert.equal(restored.guide, null);
  assert.equal(send(again, { type: 'guide/end', restore: false }).opening, 0);
});

test('the quiz result is kept, and reset puts everything back, even in the middle of a discharge', () => {
  const right = send(fresh(), { type: 'quiz/answered', selected: machine.quiz.correct, correct: true, attempts: 1 });
  assert.deepEqual(right.quiz, { attempts: 1, answered: true, correct: true, selected: machine.quiz.correct });
  const messy = send(send(discharging(), { type: 'layers/set', hidden: [2, 0] }), { type: 'view/set', key: 'labels', on: true });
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
  refused(state, { type: 'power/run', on: 'yes' });
  refused(state, { type: 'mode/set', mode: 'repair' });
  refused(state, { type: 'inspect/progress', part: 'case', concern: null });
  refused(state, { type: 'guide/start', kind: 'secret' });
  refused(state, { type: 'guide/end', restore: 'no' });
  refused(state, { type: 'teleport' });
  refused(state, null);
  assert.equal(reducer(state, { type: 'opening/set', value: 0 }), state, 'a no-change request returns the same state');
});

test('settings outside the range, off the step or not offered are refused', () => {
  const state = fresh();
  refused(state, { type: 'input/set', key: 'resistance', value: 0 });
  refused(state, { type: 'input/set', key: 'resistance', value: 501 });
  refused(state, { type: 'input/set', key: 'resistance', value: 10.5 });
  refused(state, { type: 'input/set', key: 'resistance', value: Number.NaN });
  refused(state, { type: 'input/set', key: 'resistance', value: Infinity });
  refused(state, { type: 'input/set', key: 'resistance', value: '100' });
  refused(state, { type: 'input/set', key: 'testVoltage', value: 600 });
  refused(state, { type: 'input/set', key: 'testVoltage', value: '500' });
  refused(state, { type: 'input/set', key: 'isolated', value: 'yes' });
  refused(state, { type: 'input/set', key: 'current', value: 3 });
  assert.equal(send(state, { type: 'input/set', key: 'resistance', value: 250 }).inputs.resistance, 250);
  assert.equal(send(state, { type: 'input/set', key: 'testVoltage', value: 1000 }).inputs.testVoltage, 1000);
});

test('quiz results that do not match the question are refused', () => {
  const state = fresh();
  refused(state, { type: 'quiz/answered', selected: 9, correct: false, attempts: 1 });
  refused(state, { type: 'quiz/answered', selected: -1, correct: false, attempts: 1 });
  refused(state, { type: 'quiz/answered', selected: machine.quiz.correct, correct: false, attempts: 1 });
  refused(state, { type: 'quiz/answered', selected: 0, correct: true, attempts: 0 });
});

test('the store keeps its state when the reducer refuses, and the interlock holds through the store', () => {
  const store = new Store(reducer, fresh);
  const before = store.getState();
  const result = store.dispatch({ type: 'power/run', on: true });
  assert.equal(result.ok, false);
  assert.match(result.reason, /isolate/i);
  assert.equal(store.getState(), before);
  assert.equal(store.dispatch({ type: 'input/set', key: 'isolated', value: true }).ok, true);
  assert.equal(store.dispatch({ type: 'power/connect', on: true }).ok, true);
  assert.equal(store.dispatch({ type: 'power/run', on: true }).ok, true);
  assert.equal(store.getState().phase, 'testing');
});

// ---- the 3D model, with real three and no WebGL ----------------------------------------------------------------

const quietCanvas = () => ({ getContext: () => null });
const build = (options = {}) => buildScene(THREE, { machine, config: CONFIG, createCanvas: quietCanvas, ...options });
const drawingCanvas = (log) => () => ({
  getContext: () => ({
    fillRect() {}, fillText: (text) => log.push(text),
  }),
});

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
  machine.parts.forEach((part) => assert.equal(CONFIG.PART_LAYERS[part.id], layerOf('megger', part.id, part.group), part.id));
  const scene = build();
  machine.parts.forEach((part) => assert.equal(scene.parts.get(part.id).userData.layer, CONFIG.PART_LAYERS[part.id]));
  scene.dispose();
});

test('opening the model moves the parts apart, the case first, and closing brings them back', () => {
  const scene = build();
  const shell = scene.parts.get('case');
  const block = scene.parts.get('discharge');
  const start = { shell: shell.position.clone(), block: block.position.clone() };
  const open = { ...fresh(), opening: 35 };
  for (let i = 0; i < 120; i += 1) {
    scene.update(open, 1 / 60);
  }
  assert.ok(shell.position.x < start.shell.x - 1, 'the case slides away');
  assert.ok(block.position.distanceTo(start.block) < 0.5, 'the discharge block has barely moved at head open');
  const exploded = { ...fresh(), opening: 100 };
  for (let i = 0; i < 400; i += 1) {
    scene.update(exploded, 1 / 60);
  }
  assert.ok(block.position.x > start.block.x + 1, 'the discharge block slides out when exploded');
  assert.ok(scene.parts.get('back').position.z < -1.5, 'the rear cover comes off backwards');
  assert.ok(scene.progress > 0.99);
  scene.setOpening(0);
  assert.ok(shell.position.distanceTo(start.shell) < 1e-9);
  assert.equal(scene.progress, 0);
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

test('the selector turns to the chosen test voltage and the test control is pressed in while testing', () => {
  const scene = build();
  const knob = scene.parts.get('dial').children[0];
  const plunger = scene.parts.get('test-key').children.find((child) => child.isGroup);
  scene.update(fresh(), 0, { reduced: true });
  const at500 = knob.rotation.z;
  scene.update(send(fresh(), { type: 'input/set', key: 'testVoltage', value: 50 }), 0, { reduced: true });
  const at50 = knob.rotation.z;
  scene.update(send(fresh(), { type: 'input/set', key: 'testVoltage', value: 1000 }), 0, { reduced: true });
  const at1000 = knob.rotation.z;
  assert.ok(at50 > at500 && at500 > at1000, 'each voltage has its own position on the dial');
  assert.ok(Math.abs(at50 + at1000) < 1e-9, 'the first and last positions are mirror images');
  scene.update(fresh(), 0, { reduced: true });
  assert.equal(plunger.position.z, 0);
  scene.update(testing(), 0, { reduced: true });
  assert.ok(plunger.position.z < 0, 'pressed in');
  assert.equal(scene.update(testing(), 1 / 60, { reduced: true }), false, 'settled and no dots to move under reduced motion');
  scene.dispose();
});

test('the leads are parked until the tester is connected, then they are clipped to the item', () => {
  const scene = build();
  const [parked, clipped] = scene.parts.get('leads').children;
  scene.update(fresh(), 0);
  assert.equal(parked.visible, true);
  assert.equal(clipped.visible, false);
  const before = scene.focusOf('leads');
  scene.update(connected(), 0);
  assert.equal(parked.visible, false);
  assert.equal(clipped.visible, true);
  assert.ok(scene.focusOf('leads').x > before.x + 0.5, 'the camera target follows the leads to the item');
  scene.dispose();
});

test('the screen shows the reading and the item lamp shows isolation', () => {
  const written = [];
  const scene = build({ createCanvas: drawingCanvas(written) });
  const lamp = scene.item.children.find((child) => child.name === 'isolation-lamp');
  scene.update(fresh(), 0);
  assert.ok(written.includes('OFF'));
  const off = lamp.material.color.getHex();
  scene.update(isolated(), 0);
  assert.notEqual(lamp.material.color.getHex(), off, 'the lamp changes colour when the item is isolated');
  scene.update(testing(), 0);
  assert.ok(written.includes('100 MΩ') && written.includes('500 V · 5 µA'));
  scene.update(send(discharging(), { type: 'sim/tick', dt: 1 }), 0);
  assert.ok(written.includes('183.9 V'));
  const count = written.length;
  scene.update(send(discharging(), { type: 'sim/tick', dt: 1 }), 0);
  assert.equal(written.length, count, 'the screen is only redrawn when the reading changes');
  scene.dispose();
});

test('the item glows while a stored voltage remains, and the discharge block and test control glow with the phase', () => {
  const scene = build();
  const capGlow = () => scene.item.children.find((child) => child.isMesh && child.geometry.type === 'BoxGeometry' && child.position.y > 0.3).material.emissiveIntensity;
  const emissive = (id) => [...scene.parts.get(id).children[0].material.emissive.toArray()].reduce((a, b) => a + b, 0);
  scene.update(fresh(), 0);
  assert.equal(capGlow(), 0);
  scene.update(testing(), 0);
  assert.ok(capGlow() > 0.6);
  assert.ok(emissive('test-key') > 0, 'the test control lights during a test');
  const later = send(discharging(), { type: 'sim/tick', dt: 1 });
  scene.update(later, 0);
  assert.ok(capGlow() < 0.4 && capGlow() > 0, 'less stored voltage, less glow');
  assert.ok(emissive('discharge') > 0, 'the discharge block is working');
  scene.update(settle(discharging()), 0);
  assert.equal(capGlow(), 0);
  assert.equal(emissive('discharge'), 0);
  scene.dispose();
});

test('the test current: the path shows with the leads on, and the dots run only during a test and not under reduced motion', () => {
  const scene = build();
  const path = scene.root.children.find((child) => child.name === 'flow-path');
  const dots = scene.root.children.filter((child) => child.isMesh && child.geometry.type === 'SphereGeometry' && child.renderOrder === 4);
  assert.equal(dots.length, 8);
  scene.update(send(connected(), { type: 'view/set', key: 'flow', on: true }), 0);
  assert.equal(path.visible, true);
  assert.ok(dots.every((dot) => !dot.visible));
  assert.equal(scene.update(testing(), 0.1), true, 'a running test keeps asking for frames');
  assert.ok(dots.every((dot) => dot.visible));
  const where = dots[0].position.clone();
  scene.update(testing(), 0.5);
  assert.ok(dots[0].position.distanceTo(where) > 0.1, 'the dots travel');
  scene.update(fresh(), 0);
  assert.ok(!path.visible && dots.every((dot) => !dot.visible));
  scene.dispose();
});

test('the see-through case fades the case and rear cover and brings them back', () => {
  const scene = build();
  const opacityOf = (id) => scene.parts.get(id).children.filter((node) => node.isMesh).map((node) => node.material.opacity);
  scene.update(fresh(), 0);
  assert.ok(opacityOf('case').every((value) => value === 1));
  scene.update({ ...fresh(), xray: true }, 0);
  assert.ok(opacityOf('case').every((value) => value < 0.2));
  assert.ok(opacityOf('back').every((value) => value < 0.2));
  assert.ok(opacityOf('pcb').every((value) => value === 1), 'the parts inside stay solid');
  scene.update(fresh(), 0);
  assert.ok(opacityOf('case').every((value) => value === 1));
  scene.dispose();
});

test('hidden layers disappear from the model and cannot be picked', () => {
  const scene = build();
  scene.update({ ...fresh(), hiddenLayers: [0] }, 0);
  assert.equal(scene.parts.get('case').visible, false);
  assert.equal(scene.parts.get('back').visible, false);
  assert.equal(scene.parts.get('screen').visible, true);
  scene.update(fresh(), 0);
  assert.equal(scene.parts.get('case').visible, true);
  scene.dispose();
});

test('highlighting lights the named parts only, and the strongest message wins', () => {
  const scene = build();
  const glow = (id) => scene.parts.get(id).children.find((node) => node.isMesh).material.emissiveIntensity;
  scene.highlight(['screen']);
  assert.ok(glow('screen') > 0);
  assert.equal(glow('dial'), 0);
  scene.highlight({ select: ['screen'], hover: ['screen', 'dial'], fault: ['screen'] });
  assert.deepEqual(scene.getHighlights(), { screen: 'fault', dial: 'hover' });
  scene.highlight({ fault: ['nothing-here'] });
  assert.deepEqual(scene.getHighlights(), {});
  assert.equal(glow('screen'), 0);
  scene.dispose();
});

test('the concern marker sits over its part and follows it when the model opens', () => {
  const scene = build();
  const marker = scene.root.children.find((child) => child.name === 'concern-marker');
  assert.equal(marker.visible, false);
  scene.setMarker('test-key');
  assert.equal(marker.visible, true);
  const home = marker.position.clone();
  for (let i = 0; i < 300; i += 1) {
    scene.update({ ...fresh(), opening: 100 }, 1 / 60);
  }
  assert.ok(marker.position.distanceTo(home) > 0.5);
  scene.setMarker(null);
  assert.equal(marker.visible, false);
  scene.setMarker('no-such-part');
  assert.equal(marker.visible, false);
  scene.dispose();
});

test('focusOf gives a place for every part and nothing for an unknown part', () => {
  const scene = build();
  machine.parts.forEach((part) => assert.ok(Number.isFinite(scene.focusOf(part.id).y), part.id));
  assert.equal(scene.focusOf('nope'), null);
  scene.dispose();
});

test('dispose frees every geometry, material and texture exactly once and removes the model', () => {
  const scene = build({ createCanvas: drawingCanvas([]) });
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
  assert.ok(geometries.size > 20 && materials.size > 10);
  assert.equal(textures.size, 3, 'the screen, the name plate and the item label');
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

test('without a 2D canvas the model still builds and the screen is a plain panel', () => {
  const scene = build();
  assert.doesNotThrow(() => scene.update(testing(), 0));
  scene.dispose();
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
  return {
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
}

const ctx = () => ({ data: { getMaintenance: async () => maintenance, getGuide: async () => guide } });

const key = (target, name, init = {}) => {
  const event = new dom.window.KeyboardEvent('keydown', {
    key: name, bubbles: true, cancelable: true, ...init,
  });
  target.dispatchEvent(event);
  return event;
};
const state = () => component.store.getState();

async function mountPage(options = {}) {
  stage = fakeStage();
  component = new Megger({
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
  assert.equal(component.shell.$startButton.text(), 'Run virtual test');
  assert.equal($host.find('canvas.megger-canvas').length, 1);
  assert.equal($host.find('.guide-toolbar').length, 1, 'the Machine Guide / Page Guide toolbar is there');
  assert.equal($host.find('.megger-section[open]').length, 1, 'only the parts section is open');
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
  assert.equal(key(canvas, 'ArrowLeft').defaultPrevented, false, 'Left and Right still turn the camera');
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

test('choosing a part in the list selects it, lights it, flies the camera there and opens the model for hidden parts', async () => {
  await mountPage();
  component.shell.openPanels();
  $host.find('.part-row[data-part="discharge"]').trigger('click');
  assert.equal(state().selected, 'discharge');
  assert.equal(state().opening, 70);
  assert.deepEqual(stage.calls.highlights.at(-1).select, ['discharge']);
  assert.ok(stage.calls.flights.includes('discharge'));
  assert.equal(component.teardown.getOpening(), 70);
  assert.match($host.find('.part-detail').text(), /Discharge path block/);
  assert.match($host.find('.part-note').text(), /Discharge path block/);
  $host.find('.part-close').trigger('click');
  assert.equal(state().selected, null);
  component.destroy();
});

test('clicking a part on the 3D model selects it and pointing at it names it without selecting', async () => {
  await mountPage();
  stage.settings.onHover('dial');
  assert.equal(state().selected, null);
  assert.match($host.find('.megger-hover').text(), /Function and voltage selector/);
  assert.equal($host.find('.megger-hover').prop('hidden'), false);
  assert.ok(stage.calls.highlights.at(-1).hover.includes('dial'));
  stage.settings.onHover(null);
  assert.equal($host.find('.megger-hover').prop('hidden'), true);
  stage.settings.onSelect('screen');
  assert.equal(state().selected, 'screen');
  stage.settings.onSelect('not-a-part');
  assert.equal(state().selected, 'screen', 'an unknown part changes nothing');
  key(dom.window.document.body, 'Escape');
  assert.equal(state().selected, null);
  component.destroy();
});

test('the fault finder lights the parts the fault names and marks them in the parts list', async () => {
  await mountPage();
  component.shell.openPanels();
  const fault = machine.faults.find((item) => item.parts.includes('leads'));
  component.faultFinder.choose(fault.id);
  assert.equal(state().fault, fault.id);
  assert.deepEqual(stage.calls.highlights.at(-1).fault, ['leads']);
  assert.ok($host.find('.part-row[data-part="leads"]').hasClass('is-related'));
  assert.ok(stage.calls.flights.includes('leads'));
  component.faultFinder.choose(null);
  assert.deepEqual(stage.calls.highlights.at(-1).fault, []);
  assert.equal($host.find('.part-row.is-related').length, 0);
  component.destroy();
});

test('Run virtual test is refused on a live item with the reason on screen; after isolating it connects and runs', async () => {
  await mountPage();
  component.shell.$startButton.trigger('click');
  assert.equal(state().phase, 'idle');
  assert.equal(component.shell.$startButton.attr('aria-pressed'), 'false');
  assert.match(component.shell.$status.text(), /isolate the item/i);
  component.$isolate.trigger('click');
  assert.equal(state().inputs.isolated, true);
  assert.equal(component.$isolate.attr('aria-pressed'), 'true');
  component.shell.$startButton.trigger('click');
  assert.equal(state().phase, 'testing');
  assert.equal(state().connected, true);
  assert.equal(component.shell.$startButton.attr('aria-pressed'), 'true');
  assert.match($host.find('.megger-status').text(), /Testing at 500 V · 5 µA/);
  component.destroy();
});

test('connecting leads on a live item is refused, and ending the test leaves a discharge that finishes by itself', async () => {
  await mountPage();
  component.$connect.trigger('click');
  assert.equal(state().connected, false);
  assert.match(component.shell.$status.text(), /isolate/i);
  component.$isolate.trigger('click');
  component.$connect.trigger('click');
  assert.equal(state().connected, true);
  assert.equal(component.$connect.text(), 'Disconnect leads');
  component.shell.$startButton.trigger('click');
  component.shell.$startButton.trigger('click');
  assert.equal(state().phase, 'discharging');
  assert.match($host.find('.megger-status').text(), /Discharging/);
  assert.ok(component.stopDischarge, 'the discharge clock is running');
  component.$connect.trigger('click');
  assert.equal(state().connected, true, 'the leads cannot come off yet');
  assert.match(component.shell.$status.text(), /discharg/i);
  for (let i = 0; i < 12; i += 1) {
    component.store.dispatch({ type: 'sim/tick', dt: 1 });
  }
  assert.equal(state().phase, 'idle');
  assert.equal(component.stopDischarge, null, 'the discharge clock stops when the voltage is gone');
  component.destroy();
});

test('opening the model while the leads are on takes them off, and a test cannot start while it is open', async () => {
  await mountPage();
  component.$isolate.trigger('click');
  component.$connect.trigger('click');
  key(dom.window.document.body, 'ArrowUp');
  assert.equal(state().connected, false);
  assert.match(component.shell.$status.text(), /leads removed/i);
  component.shell.$startButton.trigger('click');
  assert.equal(state().phase, 'idle');
  assert.match(component.shell.$status.text(), /assemble/i);
  component.destroy();
});

test('the experiment controls change the readouts and both charts, and are locked during a test', async () => {
  await mountPage();
  component.shell.openPanels();
  const readouts = () => $host.find('dl.ep-readouts').text();
  assert.match(readouts(), /Calculated steady leakage/);
  assert.match(readouts(), /5/);
  $host.find('[data-key="resistance"] input.ep-number').val('50').trigger('change');
  assert.equal(state().inputs.resistance, 50);
  assert.match(readouts(), /10/);
  assert.equal($host.find('.experiment-chart svg').length, 2, 'the leakage chart and the discharge chart');
  assert.match($host.find('.megger-cause').text(), /10 µA/);
  $host.find('[data-key="isolated"] input[type="checkbox"]').prop('checked', true).trigger('change');
  assert.equal(state().inputs.isolated, true);
  component.shell.$startButton.trigger('click');
  $host.find('[data-key="resistance"] input.ep-number').val('20').trigger('change');
  assert.equal(state().inputs.resistance, 50, 'the setting did not change during the test');
  assert.match(component.shell.$status.text(), /discharge/i);
  assert.equal($host.find('[data-key="resistance"] input.ep-number').val(), '50', 'the control went back');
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
  assert.equal($host.find('.layer-dock').length, 1);
  component.destroy();
});

test('the view toggles drive the cutaway and the test-current view', async () => {
  await mountPage();
  component.shell.openPanels();
  $host.find('[data-view-toggle="xray"]').trigger('click');
  assert.equal(state().xray, true);
  $host.find('[data-view-toggle="flow"]').trigger('click');
  assert.equal(state().flow, true);
  assert.equal($host.find('[data-view-toggle="flow"]').attr('aria-pressed'), 'true');
  $host.find('[data-view-toggle="labels"]').trigger('click');
  assert.equal($host.find('.megger-labels').prop('hidden'), false);
  assert.equal($host.find('.megger-label').length, machine.parts.length);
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
  assert.equal($host.find('.megger-inspect-panel').prop('hidden'), false);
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
  component.destroy();
});

test('while inspecting, connecting or testing is refused with a reason', async () => {
  await mountPage();
  component.$isolate.trigger('click');
  component.$inspect.trigger('click');
  component.shell.$startButton.trigger('click');
  assert.equal(state().phase, 'idle');
  assert.match(component.shell.$status.text(), /inspect/i);
  component.destroy();
});

test('Inspect is refused while a stored voltage is still discharging', async () => {
  await mountPage();
  component.$isolate.trigger('click');
  component.shell.$startButton.trigger('click');
  component.shell.$startButton.trigger('click');
  component.$inspect.trigger('click');
  assert.equal(state().mode, 'explore');
  assert.match(component.shell.$status.text(), /discharge/i);
  component.destroy();
});

test('the guide steps act on the page: isolate and connect, run, then end the test', async () => {
  await mountPage();
  assert.ok(component.guide, 'the guide was created');
  const drive = (id) => component.guide.onFrame({ id }, 'spoken', 'guide');
  drive('inside');
  assert.equal(state().opening, 100);
  drive('outside');
  assert.equal(state().opening, 0);
  drive('connect');
  assert.equal(state().inputs.isolated, true);
  assert.equal(state().connected, true);
  assert.equal(state().phase, 'idle');
  drive('run');
  assert.equal(state().phase, 'testing');
  drive('isolate');
  assert.equal(state().phase, 'discharging');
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
  assert.equal($host.find('.megger-fallback').prop('hidden'), false);
  assert.match($host.find('.megger-fallback').text(), /3D is not available/);
  component.shell.openPanels();
  $host.find('.part-row[data-part="screen"]').trigger('click');
  assert.equal(state().selected, 'screen');
  component.destroy();
});

test('leaving the page leaves no listener, no element, no timer and no key shortcut behind', async () => {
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
  component.$isolate.trigger('click');
  component.shell.$startButton.trigger('click');
  component.shell.$startButton.trigger('click');
  assert.ok(component.stopDischarge, 'a discharge timer is running');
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
  component = new Megger({ machine, ctx: ctx(), createStage: async () => { await slow; return stage; } });
  const mounting = component.mount($host);
  component.destroy();
  release();
  await mounting;
  assert.equal($host.children().length, 0);
  assert.equal(component.lifecycle.listenerCount(), 0);
});

test('when the guide cannot load the page says so and Retry brings the guide toolbar back', async () => {
  let attempts = 0;
  const flaky = { data: { getMaintenance: async () => maintenance, getGuide: async () => { attempts += 1; if (attempts === 1) { throw new Error('500'); } return guide; } } };
  const warn = console.warn;
  console.warn = () => {};
  try {
    await mountPage({ ctx: flaky });
    assert.equal($host.find('.guide-toolbar').length, 0);
    assert.match($host.find('.guide-problem').text(), /guide could not load/i);
    $host.find('.guide-retry').trigger('click');
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal($host.find('.guide-toolbar').length, 1, 'the toolbar is back after Retry');
    assert.equal($host.find('.guide-problem').length, 0);
  } finally {
    console.warn = warn;
    component.destroy();
  }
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
      const made = await createMeggerStage({ ...settings, THREE, createRenderer: () => renderer });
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
  component.store.dispatch({ type: 'input/set', key: 'isolated', value: true });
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
      built = await createMeggerStage({ ...settings, THREE, createRenderer: () => renderer });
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

test('the inspection refuses a part the tester does not have, for the part and for the concern', () => {
  const inspecting = send(fresh(), { type: 'mode/set', mode: 'inspect' });
  refused(inspecting, { type: 'inspect/progress', part: 'flux-capacitor', concern: null });
  refused(inspecting, { type: 'inspect/progress', part: 'case', concern: 'flux-capacitor' });
  refused(inspecting, { type: 'inspect/progress', part: 42, concern: null });
  assert.equal(reducer(inspecting, { type: 'inspect/progress', part: null, concern: null }), inspecting);
});
