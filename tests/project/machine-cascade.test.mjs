import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createDom, MACHINE_DATA } from './helpers/dom.mjs';
import Store from '../../Custom-Script/Components/Shared/Store.js';
import Lifecycle from '../../Custom-Script/Components/Shared/Lifecycle.js';
import { assertMachine, assertMaintenance } from '../../Custom-Script/Services/Contracts.js';
import { createInitialState, createReducer, faultParts, stagingOf } from '../../Custom-Script/Components/HvacCascade/HvacCascadeState.js';
import { calculate, requestOrder, servedCurve } from '../../Custom-Script/Components/HvacCascade/HvacCascadeModel.js';
import { buildScene } from '../../Custom-Script/Components/HvacCascade/HvacCascadeScene.js';
import { createCascadeStage } from '../../Custom-Script/Components/HvacCascade/HvacCascadeStage.js';
import * as CONFIG from '../../Custom-Script/Components/HvacCascade/HvacCascadeConfig.js';
import { layerOf } from '../../Custom-Script/Components/Shared/Layers.js';

const read = (path) => JSON.parse(readFileSync(new URL(path, MACHINE_DATA), 'utf8'));
const machine = assertMachine(read('Machines/cascade.json'));
const maintenance = assertMaintenance(read('Maintenance/cascade.json'));
const guideDto = read('Guide/cascade.json');

let dom;
let HvacCascade;
before(async () => {
  dom = createDom('<!doctype html><body></body>');
  ({ default: HvacCascade } = await import('../../Custom-Script/Components/HvacCascade/HvacCascade.js'));
});
after(() => dom.close());

const newStore = () => new Store(createReducer(machine), () => createInitialState(machine));
const send = (store, action) => store.dispatch(action);
const inputs = (extra = {}) => ({ ...createInitialState(machine).inputs, ...extra });

// ---- the staging maths -------------------------------------------------------------------------------------------
test('the controller asks for one 40 kW stage per 40 kW of demand and the units that are available only', () => {
  const sixty = calculate(inputs({ demand: 60 }));
  assert.deepEqual(sixty.requested, [1, 2], 'least run-hours first: unit 2 then unit 3');
  assert.equal(sixty.delivered, 60);
  assert.equal(sixty.unmet, 0);
  assert.ok(Math.abs(sixty.massFlow - 60 / (4.18 * 5)) < 1e-12);
  assert.equal(calculate(inputs({ demand: 0 })).requested.length, 0);
  assert.deepEqual(calculate(inputs({ demand: 41, strategy: 'fixed' })).requested, [0, 1]);
  assert.deepEqual(calculate(inputs({ demand: 150 })).requested, [1, 2, 0]);
});

test('an unavailable unit is skipped, and the remaining two cannot meet 100 kW', () => {
  assert.deepEqual(requestOrder({ strategy: 'fixed', unavailable: 2 }), [0, 2]);
  assert.deepEqual(requestOrder({ strategy: 'hours', unavailable: 2 }), [2, 0]);
  const result = calculate(inputs({ demand: 100, unavailable: 1, strategy: 'fixed' }));
  assert.deepEqual(result.requested, [1, 2]);
  assert.equal(result.delivered, 80);
  assert.equal(result.unmet, 20);
  assert.match(result.explanation, /20 kW stays unmet/);
  assert.match(result.explanation, /cannot create capacity/);
});

test('without proved flow no stage is requested and the whole demand is unmet', () => {
  const result = calculate(inputs({ demand: 90, flowProved: false }));
  assert.deepEqual(result.requested, []);
  assert.equal(result.delivered, 0);
  assert.equal(result.unmet, 90);
  assert.equal(result.massFlow, 0);
  assert.match(result.explanation, /Never bypass/);
  assert.equal(result.display, '0 / 3');
});

test('unusable inputs are refused by the maths and the chart follows the capacity', () => {
  assert.throws(() => calculate(inputs({ demand: Number.NaN })), RangeError);
  assert.throws(() => calculate(inputs({ deltaT: 0 })), RangeError);
  assert.throws(() => calculate(inputs({ flowProved: 'yes' })), RangeError);
  assert.throws(() => calculate(inputs({ strategy: 'random' })), RangeError);
  assert.throws(() => calculate(inputs({ unavailable: 4 })), RangeError);
  const [served, demand] = servedCurve(inputs({ unavailable: 3 }));
  assert.equal(served.points.at(-1).y, 80, 'two stages top out at 80 kW');
  assert.equal(demand.points.at(-1).y, 150);
  assert.equal(served.points.length, 31);
});

// ---- the state rules ---------------------------------------------------------------------------------------------
test('a learner can open the plant, and every invalid opening is refused without changing anything', () => {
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

test('the cascade runs only when assembled and connected, and opening it switches it off', () => {
  const store = newStore();
  assert.equal(send(store, { type: 'run', on: true }).ok, false, 'not connected yet');
  assert.equal(send(store, { type: 'connect', on: true }).ok, true);
  assert.equal(store.getState().running, false, 'connected is not running');
  assert.equal(send(store, { type: 'run', on: true }).ok, true);
  assert.equal(store.getState().running, true);
  send(store, { type: 'opening', value: 40 });
  assert.equal(store.getState().running, false);
  assert.equal(store.getState().connected, false);
  assert.match(store.getState().message, /isolated/i);
  assert.equal(send(store, { type: 'connect', on: true }).ok, false, 'cannot connect while open');
  assert.equal(send(store, { type: 'run', on: 'yes' }).ok, false);
  assert.equal(send(store, { type: 'connect', on: 1 }).ok, false);
});

test('losing flow proof while running keeps the page honest: nothing is requested and the status says so', () => {
  const store = newStore();
  send(store, { type: 'connect', on: true });
  send(store, { type: 'run', on: true });
  assert.equal(stagingOf(store.getState()).requested.length, 2);
  send(store, { type: 'input', key: 'flowProved', value: false });
  assert.equal(store.getState().running, true, 'the switch is a protection, not a stop button');
  assert.deepEqual(stagingOf(store.getState()).requested, []);
  assert.match(store.getState().message, /inhibits every heat-source request/);
  send(store, { type: 'input', key: 'flowProved', value: true });
  assert.equal(stagingOf(store.getState()).requested.length, 2);
  // starting without flow proof is allowed but explained
  const other = newStore();
  send(other, { type: 'input', key: 'flowProved', value: false });
  send(other, { type: 'connect', on: true });
  send(other, { type: 'run', on: true });
  assert.match(other.getState().message, /no heat source is requested/);
});

test('inspection keeps the plant isolated and cannot be run until it ends', () => {
  const store = newStore();
  send(store, { type: 'connect', on: true });
  send(store, { type: 'run', on: true });
  send(store, { type: 'inspect/start' });
  const state = store.getState();
  assert.equal(state.inspect.on, true);
  assert.equal(state.running, false);
  assert.equal(state.connected, false);
  assert.equal(send(store, { type: 'connect', on: true }).ok, false);
  assert.equal(send(store, { type: 'run', on: true }).ok, false);
  assert.equal(send(store, { type: 'inspect/target', part: 'nope' }).ok, false);
  assert.equal(send(store, { type: 'inspect/target', part: 'flow-switch' }).ok, true);
  send(store, { type: 'inspect/target', part: null });
  assert.equal(store.getState().inspect.done, true);
  send(store, { type: 'inspect/stop' });
  assert.equal(send(store, { type: 'connect', on: true }).ok, true, 'back to normal once the inspection ends');
  assert.equal(send(newStore(), { type: 'inspect/target', part: 'headers' }).ok, false, 'needs an inspection first');
});

test('selecting and hovering accept only the twelve parts of the machine', () => {
  const store = newStore();
  assert.equal(send(store, { type: 'select', id: 'ghost-part' }).ok, false);
  assert.equal(send(store, { type: 'select', id: 5 }).ok, false);
  assert.equal(send(store, { type: 'hover', id: 'ghost-part' }).ok, false);
  assert.equal(send(store, { type: 'hover' }).ok, false);
  assert.equal(store.getState().selected, null);
  send(store, { type: 'select', id: 'pumps' });
  send(store, { type: 'hover', id: 'buffer' });
  assert.deepEqual([store.getState().selected, store.getState().hovered], ['pumps', 'buffer']);
  send(store, { type: 'select', id: null });
  assert.equal(store.getState().selected, null);
});

test('every input must match its definition in the machine data: range, choice or on/off', () => {
  const store = newStore();
  assert.equal(send(store, { type: 'input', key: 'demand', value: 105 }).ok, true);
  assert.equal(store.getState().inputs.demand, 105);
  const before = store.getState();
  [-5, 151, Number.NaN, Infinity, '60', null].forEach((value) => assert.equal(send(store, { type: 'input', key: 'demand', value }).ok, false));
  [2, 11, Number.NaN].forEach((value) => assert.equal(send(store, { type: 'input', key: 'deltaT', value }).ok, false));
  ['random', 1, null].forEach((value) => assert.equal(send(store, { type: 'input', key: 'strategy', value }).ok, false));
  [4, -1, '1', 1.5].forEach((value) => assert.equal(send(store, { type: 'input', key: 'unavailable', value }).ok, false));
  ['true', 1, null].forEach((value) => assert.equal(send(store, { type: 'input', key: 'flowProved', value }).ok, false));
  assert.equal(send(store, { type: 'input', key: 'voltage', value: 5 }).ok, false);
  assert.equal(store.getState(), before);
  assert.equal(send(store, { type: 'input', key: 'unavailable', value: 2 }).ok, true);
  assert.match(store.getState().message, /Unit 2 is unavailable/);
  assert.equal(send(store, { type: 'input', key: 'strategy', value: 'fixed' }).ok, true);
});

test('layers, view options and unknown actions are validated', () => {
  const store = newStore();
  assert.equal(send(store, { type: 'layers', hidden: [0] }).ok, true);
  assert.deepEqual(store.getState().hiddenLayers, [0]);
  send(store, { type: 'layers', hidden: [3, 1] });
  assert.deepEqual(store.getState().hiddenLayers, [1, 3], 'sorted');
  [[4], [-1], [0, 0], ['0'], 'all', [1.5]].forEach((hidden) => assert.equal(send(store, { type: 'layers', hidden }).ok, false));
  assert.equal(send(store, { type: 'view', key: 'cutaway', value: true }).ok, true);
  assert.equal(store.getState().cutaway, true);
  assert.equal(send(store, { type: 'view', key: 'bloom', value: true }).ok, false);
  assert.equal(send(store, { type: 'view', key: 'flow', value: 'yes' }).ok, false);
  assert.equal(send(store, { type: 'fly' }).ok, false);
  assert.equal(send(store, { type: 'toString' }).ok, false, 'inherited names are not actions');
  assert.equal(store.dispatch({}).ok, false);
});

test('choosing a fault isolates the plant, names its parts and can be cleared', () => {
  const store = newStore();
  send(store, { type: 'connect', on: true });
  send(store, { type: 'run', on: true });
  assert.equal(send(store, { type: 'fault', id: 'unknown' }).ok, false);
  assert.equal(send(store, { type: 'fault', id: 'unit-2-0-2' }).ok, true);
  const state = store.getState();
  assert.deepEqual(faultParts(machine, state), ['unit-2']);
  assert.equal(state.running, false);
  assert.equal(state.connected, false);
  send(store, { type: 'fault', id: null });
  assert.deepEqual(faultParts(machine, store.getState()), []);
});

test('the quiz marks the 80 kW answer right and counts attempts, and rejects answers that are not listed', () => {
  const store = newStore();
  assert.equal(send(store, { type: 'quiz/answer', selected: 0 }).ok, true);
  assert.deepEqual([store.getState().quiz.correct, store.getState().quiz.attempts], [false, 1]);
  send(store, { type: 'quiz/answer', selected: machine.quiz.correct });
  assert.deepEqual([store.getState().quiz.correct, store.getState().quiz.attempts], [true, 2]);
  [3, -1, 1.5, '1', Number.NaN].forEach((selected) => assert.equal(send(store, { type: 'quiz/answer', selected }).ok, false));
  send(store, { type: 'quiz/reset' });
  assert.equal(store.getState().quiz.attempts, 0);
});

test('a guide puts the plant in a clean state and gives the view back unless the learner took over', () => {
  const store = newStore();
  send(store, { type: 'opening', value: 70 });
  send(store, { type: 'select', id: 'buffer' });
  send(store, { type: 'guide/start', kind: 'guide' });
  assert.equal(send(store, { type: 'guide/start', kind: 'dance' }).ok, false);
  assert.deepEqual([store.getState().opening, store.getState().selected, store.getState().guide.active], [0, null, true]);
  send(store, { type: 'guide/end', interacted: false });
  assert.deepEqual([store.getState().opening, store.getState().selected, store.getState().guide.active], [70, 'buffer', false]);
  send(store, { type: 'guide/start', kind: 'machine' });
  send(store, { type: 'opening', value: 100 });
  send(store, { type: 'guide/end', interacted: true });
  assert.equal(store.getState().opening, 100, 'the learner moved it, so it stays');
  assert.equal(send(store, { type: 'guide/end' }).ok, false);
});

test('reset brings back the assembled, isolated page and the default inputs, and keeps the quiz result', () => {
  const store = newStore();
  send(store, { type: 'opening', value: 90 });
  send(store, { type: 'input', key: 'demand', value: 120 });
  send(store, { type: 'layers', hidden: [0] });
  send(store, { type: 'quiz/answer', selected: 1 });
  store.reset();
  assert.deepEqual(store.getState(), createInitialState(machine));
  send(store, { type: 'opening', value: 90 });
  send(store, { type: 'input', key: 'demand', value: 120 });
  send(store, { type: 'quiz/answer', selected: 1 });
  send(store, { type: 'reset' });
  assert.equal(store.getState().opening, 0);
  assert.equal(store.getState().inputs.demand, 60);
  assert.equal(store.getState().inputs.flowProved, true);
  assert.equal(store.getState().quiz.attempts, 1);
});

// ---- the 3D scene (real three, no WebGL) -------------------------------------------------------------------------
const meshCount = (group, id) => {
  let meshes = 0;
  group.traverse((node) => {
    if (node.isMesh && node.userData.part === id) {
      meshes += 1;
    }
  });
  return meshes;
};

test('every part of the machine data has a solid in the scene, with meshes that name it', () => {
  const scene = buildScene(THREE, { machine });
  machine.parts.forEach((part) => {
    const group = scene.parts.get(part.id);
    assert.ok(group, `no group for ${part.id}`);
    assert.ok(meshCount(group, part.id) > 0, `${part.id} has no pickable mesh`);
    assert.equal(group.userData.layer, layerOf('cascade', part.id), 'scene layers match the layer dock');
  });
  assert.equal(scene.parts.size, machine.parts.length);
  assert.equal(scene.parts.size, 12);
  assert.throws(() => buildScene(THREE, { machine: { ...machine, parts: [...machine.parts, { id: 'chiller', name: 'x', body: 'y' }] } }), /chiller/);
  scene.dispose();
});

test('opening lifts the heat pumps first and the load last', () => {
  const scene = buildScene(THREE, { machine });
  const state = createInitialState(machine);
  scene.update(state, 0.016, { reduced: true });
  const unitAt = scene.parts.get('unit-2').position.y;
  const loadAt = scene.parts.get('load').position.y;
  scene.update({ ...state, opening: 35 }, 0.016, { reduced: true });
  assert.ok(scene.parts.get('unit-2').position.y > unitAt + 0.3, 'the heat pump has lifted');
  assert.equal(scene.parts.get('load').position.y, loadAt, 'the heating circuit has not started to move');
  scene.setOpening(100);
  assert.ok(scene.parts.get('load').position.y > loadAt + 0.3);
  assert.throws(() => scene.setOpening(Number.NaN), RangeError);
  assert.throws(() => scene.setOpening(120), RangeError);
  scene.setOpening(0);
  assert.equal(scene.parts.get('load').position.y, loadAt);
  scene.dispose();
});

test('only the requested heat pumps turn their fans, and the pump turns only while flow is proved', () => {
  const scene = buildScene(THREE, { machine });
  const fan = (n) => scene.parts.get(`unit-${n}`).children.find((node) => node.isGroup && node.children.length === 7);
  const impeller = scene.parts.get('pumps').children.find((node) => node.isGroup);
  const run = { ...createInitialState(machine), connected: true, running: true };
  const before = [1, 2, 3].map((n) => fan(n).rotation.z);
  assert.equal(scene.update({ ...run, connected: true, running: false }, 0.016, { reduced: false }), false, 'idle plant draws nothing moving');
  assert.deepEqual([1, 2, 3].map((n) => fan(n).rotation.z), before);

  assert.equal(scene.update(run, 0.016, { reduced: false }), true);
  const after = [1, 2, 3].map((n) => fan(n).rotation.z);
  assert.equal(after[0], before[0], 'unit 1 was not requested at 60 kW (hours order is 2, 3, 1)');
  assert.notEqual(after[1], before[1]);
  assert.notEqual(after[2], before[2]);
  assert.notEqual(impeller.rotation.y, 0);

  const noFlow = { ...run, inputs: { ...run.inputs, flowProved: false } };
  const still = [1, 2, 3].map((n) => fan(n).rotation.z);
  const spun = impeller.rotation.y;
  scene.update(noFlow, 0.016, { reduced: false });
  assert.deepEqual([1, 2, 3].map((n) => fan(n).rotation.z), still, 'no flow proof: no stage turns');
  assert.equal(impeller.rotation.y, spun, 'and the pump stops');

  const frozen = [1, 2, 3].map((n) => fan(n).rotation.z);
  scene.update(run, 0.016, { reduced: true });
  assert.deepEqual([1, 2, 3].map((n) => fan(n).rotation.z), frozen, 'reduced motion keeps everything still');
  scene.dispose();
});

test('an unavailable unit shows an amber lamp and an isolated branch valve, and the flow switch follows the flow proof', () => {
  const scene = buildScene(THREE, { machine });
  const state = createInitialState(machine);
  const lampOf = (n) => scene.parts.get(`unit-${n}`).children.find((node) => node.isMesh && node.geometry.parameters.radiusTop === 0.05);
  const handle = (n) => scene.parts.get('valves').children.filter((node) => node.isGroup)[n - 1];
  scene.update(state, 0.016, { reduced: true });
  assert.equal(handle(2).rotation.y, Math.PI / 2, 'open: the handle lies along the pipe');
  scene.update({ ...state, inputs: { ...state.inputs, unavailable: 2 } }, 0.016, { reduced: true });
  assert.equal(handle(2).rotation.y, 0, 'isolated: across the pipe');
  assert.equal(handle(1).rotation.y, Math.PI / 2);
  assert.equal(lampOf(2).material.color.getHexString(), 'c17b40');

  const lamp = scene.parts.get('flow-switch').children.find((node) => node.isMesh && node.geometry.parameters.radiusTop === 0.045);
  const paddle = scene.parts.get('flow-switch').children.find((node) => node.isGroup);
  scene.update({ ...state, running: true, connected: true }, 0.016, { reduced: true });
  assert.equal(lamp.material.color.getHexString(), '3fab85');
  assert.ok(paddle.rotation.z > 0.4, 'the moving water pushes the paddle over');
  scene.update({ ...state, running: true, connected: true, inputs: { ...state.inputs, flowProved: false } }, 0.016, { reduced: true });
  assert.equal(lamp.material.color.getHexString(), 'c17b40');
  assert.equal(paddle.rotation.z, 0);
  scene.dispose();
});

test('water dots run only to requested units, the load and back, and only while assembled, running and proved', () => {
  const scene = buildScene(THREE, { machine });
  const state = { ...createInitialState(machine), connected: true, running: true };
  const visible = () => scene.flow.dots.filter((entry) => entry.dot.visible).map((entry) => (entry.role === 'supply' ? `supply-${entry.unit}` : entry.role));
  scene.update(state, 0.016, { reduced: true });
  assert.deepEqual([...new Set(visible())].sort(), ['back', 'load', 'supply-1', 'supply-2']);
  scene.update({ ...state, inputs: { ...state.inputs, flowProved: false } }, 0.016, { reduced: true });
  assert.deepEqual(visible(), []);
  scene.update({ ...state, opening: 100 }, 0.016, { reduced: true });
  scene.setOpening(100);
  scene.update({ ...state, opening: 100 }, 0.016, { reduced: true });
  assert.deepEqual(visible(), [], 'the plant is open: the water pictures are put away');
  assert.ok(scene.flow.paths.every((line) => !line.visible));
  scene.setOpening(0);
  scene.update({ ...state, flow: true }, 0.016, { reduced: true });
  assert.ok(scene.flow.paths.every((line) => line.visible), 'water paths shown on request');
  scene.update({ ...state, connected: false, running: false }, 0.016, { reduced: true });
  assert.equal(scene.flow.links.visible, false);
  scene.update({ ...state, running: false }, 0.016, { reduced: true });
  assert.equal(scene.flow.links.visible, true, 'the controller links show while the supply is connected');
  scene.dispose();
});

test('hidden layers disappear, the cutaway makes only the heat pump casings see-through and highlights glow', () => {
  const scene = buildScene(THREE, { machine });
  const state = createInitialState(machine);
  scene.update({ ...state, hiddenLayers: [0] }, 0.016, { reduced: true });
  assert.equal(scene.isShown('unit-1'), false);
  assert.equal(scene.isShown('pumps'), true);
  scene.update({ ...state, hiddenLayers: [] }, 0.016, { reduced: true });
  assert.equal(scene.isShown('unit-1'), true);

  const casing = scene.parts.get('unit-1').children.find((node) => node.isGroup && node.children.length > 10);
  const shell = casing.children.find((node) => node.isMesh);
  const compressor = scene.parts.get('unit-1').children.find((node) => node.isMesh && node.geometry.parameters.radiusTop === 0.2);
  const opaque = shell.material.opacity;
  scene.update({ ...state, cutaway: true }, 0.016, { reduced: true });
  assert.ok(shell.material.opacity < 0.2, 'the casing is see-through');
  assert.equal(compressor.material.opacity, 1, 'what is inside stays solid');
  scene.update(state, 0.016, { reduced: true });
  assert.equal(shell.material.opacity, opaque, 'and the casing comes back');

  assert.deepEqual(scene.highlight(['unit-2', 'not-a-part', 'unit-2']), ['unit-2']);
  scene.update(state, 0.016, { reduced: true, time: 0 });
  const lit = [];
  scene.parts.get('unit-2').traverse((node) => node.isMesh && node.material.emissive && lit.push(node.material.emissiveIntensity));
  assert.ok(lit.length > 0 && lit.every((value) => value > 0), 'the named part glows');
  const other = scene.parts.get('buffer').children.find((node) => node.isMesh);
  assert.equal(other.material.emissiveIntensity, 0, 'others do not');
  scene.highlight([]);
  scene.update(state, 0.016, { reduced: true, time: 0 });
  scene.parts.get('unit-2').traverse((node) => node.isMesh && node.material.emissive && assert.equal(node.material.emissiveIntensity, 0));
  scene.dispose();
});

test('hover and selection tint the part the learner pointed at', () => {
  const scene = buildScene(THREE, { machine });
  const state = createInitialState(machine);
  const pumpMesh = scene.parts.get('pumps').children.find((node) => node.isMesh);
  scene.update({ ...state, hovered: 'pumps' }, 0.016, { reduced: true });
  assert.ok(pumpMesh.material.emissiveIntensity > 0);
  scene.update({ ...state, selected: 'pumps' }, 0.016, { reduced: true });
  assert.ok(pumpMesh.material.emissiveIntensity > 0);
  scene.update(state, 0.016, { reduced: true });
  assert.equal(pumpMesh.material.emissiveIntensity, 0);
  scene.dispose();
});

test('dispose frees every geometry and material exactly once and leaves nothing tracked', () => {
  const scene = buildScene(THREE, { machine });
  scene.highlight(['pumps']);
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
  assert.ok(geometries.size > 60 && materials.size > 60);
  assert.ok(scene.tracker.counts().geometries >= geometries.size);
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

test('the stage draws on a canvas, picks parts, and frees the renderer and every listener when it is destroyed', async () => {
  const renderer = fakeRenderer();
  const lifecycle = new Lifecycle();
  const $stage = dom.$('<div></div>').appendTo('body');
  const stage = await createCascadeStage({
    $stage, machine, lifecycle, THREE, createCanvas: () => ({ getContext: () => null }), rigOptions: { createRenderer: () => renderer },
  });
  assert.equal($stage.find('canvas').length, 1);
  assert.equal(stage.canvas.attr('tabindex'), '0', 'the canvas can be focused for the keyboard');
  stage.setState(createInitialState(machine));
  stage.zoomIn();
  stage.zoomOut();
  stage.resetCamera();
  assert.equal(stage.focusPart('buffer'), true);
  assert.equal(stage.focusPart('chiller'), false);
  assert.equal(stage.scene.parts.size, 12);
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
  const page = new HvacCascade({
    machine, ctx: { data: {} }, createStage: factory, maintenance, guide: guideDto, ...extra,
  });
  await page.mount($host);
  return { page, log, $host };
}

const key = (name, target = dom.window.document.body) => target.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));

test('the page opens collapsed and simple: the machine, one start button, the guide, and the panels folded away', async () => {
  const { page, $host } = await mountPage();
  assert.equal(page.mounted, true);
  assert.equal(page.shell.isOpen(), false);
  assert.equal(page.shell.$sheet.prop('hidden'), true);
  assert.equal($host.find('.machine-start').length, 1);
  assert.equal($host.find('.guide-toolbar').length, 1, 'Machine Guide / Page Guide toolbar');
  assert.equal($host.find('.part-list [data-part]').length, machine.parts.length + 1, 'every part, plus Whole machine');
  const open = $host.find('details.cc-section[open]').map((_i, node) => node.getAttribute('data-section')).get();
  assert.deepEqual(open, ['parts'], 'only the parts list is unfolded');
  assert.ok($host.find('.teardown-slider').length === 1 && $host.find('.layer-dock').length === 1);
  assert.equal($host.find('.experiment-panel').length, 1);
  assert.equal($host.find('.experiment-chart').length, 1);
  assert.equal($host.find('.quiz-panel').length, 1);
  assert.equal($host.find('.fault-finder').length, 1);
  page.destroy();
  $host.remove();
});

test('the readouts follow demand, availability and the flow-proved switch', async () => {
  const { page, $host } = await mountPage();
  page.shell.openPanels();
  const readouts = () => $host.find('dl.ep-readouts').text();
  assert.match(readouts(), /Requested stages\s*2\s*of 3/);
  assert.match(readouts(), /Heat served\s*60\s*kW/);
  assert.match(readouts(), /2 → 3/, 'hours order: unit 2 leads');

  $host.find('[data-key="demand"] input.ep-number').val('100').trigger('change');
  assert.equal(page.store.getState().inputs.demand, 100);
  assert.match(readouts(), /Requested stages\s*3\s*of 3/);

  $host.find('[data-key="unavailable"] select').val('1').trigger('change');
  assert.equal(page.store.getState().inputs.unavailable, 1, 'the choice keeps its number type');
  assert.match(readouts(), /Heat served\s*80\s*kW/);
  assert.match(readouts(), /Unmet demand\s*20\s*kW/);
  assert.match($host.find('.cc-explain').text(), /20 kW stays unmet/);

  $host.find('[data-key="flowProved"] input[type=checkbox]').prop('checked', false).trigger('change');
  assert.equal(page.store.getState().inputs.flowProved, false);
  assert.match(readouts(), /Heat served\s*0\s*kW/);
  assert.match($host.find('.cc-explain').text(), /Flow proof is absent/);
  assert.match($host.find('.machine-status').text(), /Flow proof lost/);
  assert.ok($host.find('.experiment-chart svg').length === 1, 'the chart is drawn');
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
  key('f');
  assert.equal(page.shell.isOpen(), true);
  key('F');
  assert.equal(page.shell.isOpen(), false);
  key('End');
  page.store.dispatch({ type: 'select', id: 'buffer' });
  key('r');
  assert.deepEqual([opening(), page.store.getState().selected], [0, null]);
  key('Escape');
  page.shell.openPanels();
  key('Escape');
  assert.equal(page.shell.isOpen(), false, 'Escape closes the panel when nothing is selected');
  $host.find('input.ep-number').first().get(0).dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
  assert.equal(opening(), 0, 'typing in a field does not move the plant');
  page.destroy();
  $host.remove();
});

test('the start button connects and runs, and opening the plant switches it off', async () => {
  const { page, $host } = await mountPage();
  $host.find('.machine-start').trigger('click');
  assert.deepEqual([page.store.getState().connected, page.store.getState().running], [true, true]);
  assert.equal($host.find('.machine-start').attr('aria-pressed'), 'true');
  key('ArrowUp');
  assert.equal(page.store.getState().running, false);
  assert.equal($host.find('.machine-start').attr('aria-pressed'), 'false');
  assert.match($host.find('.machine-status').text(), /isolated/i);
  $host.find('.machine-start').trigger('click');
  assert.equal(page.store.getState().opening, 0, 'starting assembles it first');
  assert.equal(page.store.getState().running, true);
  page.destroy();
  $host.remove();
});

test('selecting a part from the list shows its detail, flies the camera to it and tells the 3D view', async () => {
  const { page, log, $host } = await mountPage();
  page.shell.openPanels();
  $host.find('.part-list [data-part="pumps"]').trigger('click');
  assert.equal(page.store.getState().selected, 'pumps');
  assert.ok(log.focus.includes('pumps'));
  assert.equal(log.states.at(-1).selected, 'pumps');
  assert.match($host.find('.part-detail').text(), /Circulation pumps/);
  assert.match($host.find('.part-note').text(), /Circulation pumps/);
  $host.find('.machine-panels-close').trigger('click');
  assert.equal(page.shell.isOpen(), false);
  // a click on the 3D view comes in through the stage's onSelect, a hover through onHover
  log.options.onHover('buffer', { point: { x: 20, y: 30 } });
  assert.equal(page.store.getState().hovered, 'buffer');
  assert.equal($host.find('.cc-hover').prop('hidden'), false);
  assert.match($host.find('.cc-hover').text(), /Buffer \/ hydraulic separation/);
  log.options.onHover(null, null);
  assert.equal($host.find('.cc-hover').prop('hidden'), true);
  log.options.onSelect('unit-3');
  assert.equal(page.store.getState().selected, 'unit-3');
  page.destroy();
  $host.remove();
});

test('the fault finder marks the named parts in the 3D view and on the parts list', async () => {
  const { page, log, $host } = await mountPage();
  page.shell.openPanels();
  const fault = machine.faults.find((item) => item.id === 'unit-2-0-2');
  $host.find('select.fault-select').val(fault.id).trigger('change');
  assert.equal(page.store.getState().fault, fault.id);
  assert.deepEqual(log.highlights.at(-1), fault.parts);
  assert.ok(log.focus.includes('unit-2'), 'the camera goes to the part');
  assert.match($host.find('.fault-card').text(), /blocked air path at unit 2/i);
  assert.ok($host.find('.part-list [data-part="unit-2"]').hasClass('is-related'), 'the parts list marks it too');
  $host.find('select.fault-select').val('buffer-1-5').trigger('change');
  assert.deepEqual(log.highlights.at(-1), ['buffer']);
  $host.find('select.fault-select').val('').trigger('change');
  assert.deepEqual(log.highlights.at(-1), []);
  page.destroy();
  $host.remove();
});

test('the layer dock and the slider drive the same state the scene reads', async () => {
  const { page, log, $host } = await mountPage();
  page.shell.openPanels();
  $host.find('.layer-dock-toggle').trigger('click');
  $host.find('.layer-inside').trigger('click');
  assert.deepEqual(page.store.getState().hiddenLayers, [0], 'Show inside hides the heat pumps');
  assert.deepEqual(log.states.at(-1).hiddenLayers, [0]);
  const $slider = $host.find('.teardown-slider');
  $slider.val('100').trigger('input').trigger('change');
  assert.equal(page.store.getState().opening, 100);
  $host.find('input[data-view="cutaway"]').prop('checked', true).trigger('change');
  assert.equal(page.store.getState().cutaway, true);
  assert.equal($host.find('.cc-inside').attr('aria-pressed'), 'true');
  $host.find('input[data-view="flow"]').prop('checked', true).trigger('change');
  assert.equal(page.store.getState().flow, true);
  page.destroy();
  $host.remove();
});

test('inspect mode isolates the plant and accepts the observations in order', async () => {
  const { page, log, $host } = await mountPage();
  $host.find('.machine-start').trigger('click');
  assert.equal(page.store.getState().running, true);
  $host.find('.cc-inspect').trigger('click');
  assert.equal(page.store.getState().inspect.on, true);
  assert.equal(page.store.getState().running, false, 'inspection isolates');
  assert.equal(page.shell.isOpen(), true);
  assert.equal($host.find('.mc-inspection').length, 1);
  $host.find('.machine-start').trigger('click');
  assert.equal(page.store.getState().running, false, 'cannot run during inspection');
  $host.find('.mc-isolate button').first().trigger('click');
  $host.find('.part-list [data-part="load"]').trigger('click');
  assert.match($host.find('.mc-feedback').text(), /Next, identify|first/i, 'the wrong part is refused with a reason');
  $host.find('.part-list [data-part="headers"]').trigger('click');
  assert.match($host.find('.mc-step-count').text(), /1 of 3/);
  assert.equal(page.store.getState().inspect.target, 'flow-switch', 'the next part to look at is marked');
  $host.find('.cc-inspect').trigger('click');
  assert.equal(page.store.getState().inspect.on, false);
  assert.equal($host.find('.mc-inspection').length, 0);
  assert.ok(log.states.length > 0);
  page.destroy();
  $host.remove();
});

test('the Machine Guide runs its steps on the plant and the learner keeps control afterwards', async () => {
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
    target.addEventListener = (type, fn, options) => { added.set(`${type}`, (added.get(`${type}`) ?? 0) + 1); return add(type, fn, options); };
    target.removeEventListener = (type, fn, options) => { added.set(`${type}`, (added.get(`${type}`) ?? 0) - 1); return remove(type, fn, options); };
    return () => { target.addEventListener = add; target.removeEventListener = remove; };
  };
  const unwrap = [wrap(dom.window), wrap(dom.window.document)];
  const { page, $host } = await mountPage();
  page.shell.openPanels();
  page.$camera.find('[data-camera="keys"]').trigger('click');
  assert.equal(dom.window.document.querySelectorAll('[role="dialog"]').length, 1, 'the help dialog opens');
  $host.find('.cc-inspect').trigger('click');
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

test('the page works with the real stage on a fake renderer and frees it on destroy', async () => {
  const renderer = fakeRenderer();
  const $host = dom.$('<div></div>').appendTo('body');
  const page = new HvacCascade({
    machine,
    ctx: { data: {} },
    maintenance,
    guide: guideDto,
    stageOptions: { THREE, createCanvas: () => ({ getContext: () => null }), rigOptions: { createRenderer: () => renderer } },
  });
  await page.mount($host);
  assert.equal($host.find('canvas.cc-canvas').length, 1);
  page.store.dispatch({ type: 'fault', id: 'pumps-1-3' });
  assert.deepEqual(page.stage.scene.emphasis, ['pumps'], 'the fault finder highlights the named part in the real scene');
  page.destroy();
  assert.equal(renderer.disposed, 1);
  assert.equal(page.stage.scene.tracker.counts().geometries, 0);
  $host.remove();
});

test('without WebGL the page still works from the parts list and says so', async () => {
  const $host = dom.$('<div></div>').appendTo('body');
  const page = new HvacCascade({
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
  $host.find('.part-list [data-part="valves"]').trigger('click');
  assert.equal(page.store.getState().selected, 'valves');
  page.destroy();
  $host.remove();
});

test('the config keeps the layer table, the stops and the camera limits the page relies on', () => {
  assert.deepEqual(CONFIG.STOPS.map((stop) => stop.value), [0, 35, 70, 100]);
  assert.ok(CONFIG.CAMERA.minDistance < CONFIG.CAMERA.pose.distance && CONFIG.CAMERA.pose.distance < CONFIG.CAMERA.maxDistance);
  assert.equal(Object.keys(CONFIG.LAYER_OF).length, machine.parts.length);
  machine.parts.forEach((part) => {
    assert.ok(Object.hasOwn(CONFIG.PART_LAYOUT, part.id));
    assert.equal(CONFIG.LAYER_OF[part.id], layerOf('cascade', part.id), 'same layers as the layer dock');
  });
  assert.equal(CONFIG.KEYS.open, 'ArrowUp');
});

test('the state badge never says Running while no flow is proved and nothing is requested', async () => {
  const { page, $host } = await mountPage();
  $host.find('.machine-start').trigger('click');
  const badge = () => $host.find('.experiment-readouts, .ep-readouts, .cc-readouts').text() || $host.text();
  assert.match(badge(), /Cascade\s*Running/);
  $host.find('[data-key="flowProved"] input[type=checkbox]').prop('checked', false).trigger('change');
  assert.doesNotMatch(badge(), /Cascade\s*Running/);
  assert.match(badge(), /Cascade\s*Inhibited/);
  $host.find('[data-key="flowProved"] input[type=checkbox]').prop('checked', true).trigger('change');
  assert.match(badge(), /Cascade\s*Running/);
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
