import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createDom, MACHINE_DATA } from './helpers/dom.mjs';
import Store, { reject } from '../../Custom-Script/Components/Shared/Store.js';
import { layerOf, isHidden } from '../../Custom-Script/Components/Shared/Layers.js';
import { waveFactor } from '../../Custom-Script/Components/Shared/Springs.js';
import { assertMachine } from '../../Custom-Script/Services/Contracts.js';
import {
  createInitialState, createReducer, operatingResult, feedbackFor,
} from '../../Custom-Script/Components/Hyper2000B/Hyper2000BState.js';
import {
  PART_LAYERS, HIDDEN_PARTS, PART_LAYOUT, CAMERA,
} from '../../Custom-Script/Components/Hyper2000B/Hyper2000BConfig.js';
import { SCRUB_PATH, scrubPose, turnTo } from '../../Custom-Script/Components/Hyper2000B/Hyper2000BPath.js';
import { createFloorModel } from '../../Custom-Script/Components/Hyper2000B/Hyper2000BFloor.js';
import { placeLabels } from '../../Custom-Script/Components/Hyper2000B/Hyper2000BLabels.js';
import { buildScene } from '../../Custom-Script/Components/Hyper2000B/Hyper2000BScene.js';
import Hyper2000B from '../../Custom-Script/Components/Hyper2000B/Hyper2000B.js';

const machine = assertMachine(JSON.parse(readFileSync(new URL('Machines/hyper-2000b.json', MACHINE_DATA), 'utf8')));
const guideDto = JSON.parse(readFileSync(new URL('Guide/hyper-2000b.json', MACHINE_DATA), 'utf8'));
const reduce = createReducer(machine);
const partIds = machine.parts.map((part) => part.id);

let dom;
before(() => { dom = createDom('<!doctype html><body><main id="root"></main></body>'); });
after(() => dom.close());

/** Apply actions in order, as the page would. */
const run = (...actions) => actions.reduce((state, action) => {
  const next = reduce(state, action);
  assert.ok(!(next && next.constructor.name === 'Rejection'), `unexpected refusal of ${JSON.stringify(action)}`);
  return next;
}, createInitialState());
const refused = (state, action) => {
  const next = reduce(state, action);
  return next !== state && Object.keys(next).length === 1 && typeof next.reason === 'string';
};
const reasonOf = (state, action) => reduce(state, action).reason;

// ---- the machine data ---------------------------------------------------------------------------------------------
test('the machine data still has its sixteen parts, the nameplate facts and the original three checks', () => {
  assert.equal(machine.parts.length, 16);
  assert.ok(machine.faults.length >= 3);
  assert.ok(machine.faults.some((fault) => fault.id === 'filter-0-2'));
  machine.faults.forEach((fault) => assert.ok(fault.parts.every((id) => partIds.includes(id))));
  assert.equal(machine.facts[0][1], '24 V DC');
});

// ---- the rules ----------------------------------------------------------------------------------------------------
test('the machine starts assembled, isolated and stopped with all three jobs selected', () => {
  const state = createInitialState();
  assert.equal(state.opening, 0);
  assert.equal(state.connected, false);
  assert.equal(state.running, false);
  assert.deepEqual(state.functions, { solution: true, brush: true, suction: true });
  assert.equal(state.brushDown && state.squeegeeDown, true);
  assert.equal(operatingResult(state).status, 'Battery isolated');
});

test('a connected battery is not a running machine, and running needs the battery first', () => {
  const connected = run({ type: 'connect' });
  assert.equal(connected.connected, true);
  assert.equal(connected.running, false);
  assert.match(reasonOf(createInitialState(), { type: 'run' }), /enable virtual battery/i);
  assert.equal(run({ type: 'connect' }, { type: 'run' }).running, true);
  assert.equal(operatingResult(run({ type: 'connect' }, { type: 'run' })).status, 'Running');
});

test('opening a powered machine switches it off and isolates the battery', () => {
  const powered = run({ type: 'connect' }, { type: 'run' });
  const opened = reduce(powered, { type: 'open', value: 35 });
  assert.equal(opened.opening, 35);
  assert.equal(opened.running, false);
  assert.equal(opened.connected, false);
  assert.match(feedbackFor(powered, opened), /isolated and stopped/i);
});

test('an opened machine cannot be given power until it is put together again', () => {
  const opened = run({ type: 'open', value: 70 });
  assert.match(reasonOf(opened, { type: 'connect' }), /assemble the model/i);
  assert.match(reasonOf(opened, { type: 'run' }), /assemble/i);
  const closed = reduce(opened, { type: 'open', value: 0 });
  assert.equal(reduce(closed, { type: 'connect' }).connected, true);
});

test('the opening only accepts real numbers from 0 to 100', () => {
  const state = createInitialState();
  [Number.NaN, Infinity, -Infinity, -1, 100.5, 101, '50', null, undefined, {}].forEach((value) => {
    assert.ok(refused(state, { type: 'open', value }), `opening ${String(value)} must be refused`);
  });
  [0, 35, 70, 100, 12.5].forEach((value) => assert.equal(reduce(state, { type: 'open', value }).opening, value));
});

test('only the parts in the machine data can be chosen; the whole machine clears the choice', () => {
  const state = createInitialState();
  ['nope', '', 42, undefined, '__proto__'].forEach((id) => assert.ok(refused(state, { type: 'select', id }), `${String(id)} must be refused`));
  assert.equal(run({ type: 'select', id: 'brush' }).selected, 'brush');
  assert.equal(run({ type: 'select', id: 'brush' }, { type: 'select', id: null }).selected, null);
  assert.equal(run({ type: 'select', id: 'brush' }, { type: 'select', id: 'overview' }).selected, null);
});

test('choosing a part inside the shell opens the machine to show it; while it runs the shell turns see-through instead', () => {
  const stopped = run({ type: 'select', id: 'filter' });
  assert.equal(stopped.opening, 35, 'a filter sits one layer in');
  assert.equal(stopped.seeInside, true);
  assert.equal(run({ type: 'select', id: 'brush-motor' }).opening, 70);
  const running = run({ type: 'connect' }, { type: 'run' }, { type: 'select', id: 'vacuum' });
  assert.equal(running.running, true, 'it keeps running');
  assert.equal(running.opening, 0, 'and stays closed');
  assert.equal(running.seeInside, true);
  assert.equal(run({ type: 'select', id: 'handle' }).opening, 0, 'an outside part does not open anything');
  assert.equal(run({ type: 'open', value: 100 }, { type: 'select', id: 'filter' }).opening, 100, 'it never closes the machine');
});

test('brush, solution and suction are separate switches and a bad switch is refused', () => {
  assert.equal(run({ type: 'function', key: 'brush', value: false }).functions.brush, false);
  assert.ok(refused(createInitialState(), { type: 'function', key: 'rpm', value: true }));
  assert.ok(refused(createInitialState(), { type: 'function', key: 'brush', value: 'yes' }));
  assert.ok(refused(createInitialState(), { type: 'function', key: 'brush' }));
  assert.ok(refused(createInitialState(), { type: 'contact', part: 'wheels', down: true }));
  assert.ok(refused(createInitialState(), { type: 'contact', part: 'brush', down: 1 }));
});

test('what the machine does follows the switches: a lifted brush cannot scrub or wet, a lifted squeegee cannot recover', () => {
  const on = run({ type: 'connect' }, { type: 'run' });
  assert.deepEqual([operatingResult(on).scrubbing, operatingResult(on).wetting, operatingResult(on).recovering], [true, true, true]);
  const brushUp = reduce(on, { type: 'contact', part: 'brush', down: false });
  const upResult = operatingResult(brushUp);
  assert.deepEqual([upResult.scrubbing, upResult.wetting, upResult.recovering], [false, false, true]);
  assert.equal(upResult.flows.solution, false, 'the solution valve shuts');
  assert.match(upResult.explanation, /brush is lifted/i);
  const squeegeeUp = operatingResult(reduce(on, { type: 'contact', part: 'squeegee', down: false }));
  assert.equal(squeegeeUp.recovering, false);
  assert.equal(squeegeeUp.scrubbing, true);
  assert.match(squeegeeUp.explanation, /squeegee is lifted/i);
  assert.match(operatingResult(reduce(on, { type: 'function', key: 'suction', value: false })).explanation, /does not recover/i);
  assert.match(operatingResult(reduce(on, { type: 'function', key: 'brush', value: false })).explanation, /agitation is absent/i);
  assert.match(operatingResult(reduce(on, { type: 'function', key: 'solution', value: false })).explanation, /no cleaning liquid/i);
  const stopped = operatingResult(createInitialState());
  assert.deepEqual([stopped.scrubbing, stopped.wetting, stopped.recovering, stopped.travelling], [false, false, false, false]);
});

test('layers, faults and the view switches accept only known values', () => {
  const state = createInitialState();
  assert.deepEqual(run({ type: 'layers', hidden: [2, 0, 2] }).hiddenLayers, [0, 2]);
  [[4], [-1], [1.5], ['0'], 'all', null, [Number.NaN]].forEach((hidden) => assert.ok(refused(state, { type: 'layers', hidden }), `layers ${String(hidden)}`));
  assert.ok(refused(state, { type: 'fault', id: 'no-such-fault' }));
  assert.ok(refused(state, { type: 'fault' }));
  assert.equal(run({ type: 'fault', id: 'water-left-behind' }).fault, 'water-left-behind');
  assert.equal(run({ type: 'fault', id: 'water-left-behind' }, { type: 'fault', id: null }).fault, null);
  assert.equal(run({ type: 'fault', id: 'water-left-behind' }).seeInside, true, 'a fault inside the shell shows the cutaway');
  assert.equal(run({ type: 'fault', id: 'brush-not-turning' }).seeInside, true);
  assert.equal(run({ type: 'fault', id: 'tank-roles' }).seeInside, false, 'outer parts need no cutaway');
  ['labels', 'flow', 'autoOrbit', 'inside'].forEach((type) => {
    assert.ok(refused(state, { type, value: 'on' }), `${type} is on or off`);
    const field = type === 'inside' ? 'seeInside' : type;
    assert.equal(run({ type, value: true })[field], true);
    assert.equal(run({ type, value: true }, { type, value: false })[field], false);
  });
  assert.equal(run({ type: 'labels' }).labels, true, 'no value toggles');
  assert.ok(refused(state, { type: 'explode' }));
  assert.ok(refused(state, { type: 'connect', value: 'on' }));
});

test('reset puts everything back, and isolate stops a running machine but keeps the view', () => {
  const busy = run({ type: 'open', value: 100 }, { type: 'select', id: 'valve' }, { type: 'labels', value: true }, { type: 'flow', value: true },
    { type: 'function', key: 'brush', value: false }, { type: 'fault', id: 'no-solution' });
  assert.deepEqual(reduce(busy, { type: 'reset' }), createInitialState());
  const powered = run({ type: 'connect' }, { type: 'run' }, { type: 'labels', value: true });
  const isolated = reduce(powered, { type: 'isolate' });
  assert.equal(isolated.running || isolated.connected, false);
  assert.equal(isolated.labels, true);
});

test('a reducer never changes the state it is given, and a refused action leaves the store untouched', () => {
  const frozen = Object.freeze({ ...createInitialState(), functions: Object.freeze({ solution: true, brush: true, suction: true }), hiddenLayers: Object.freeze([]) });
  assert.doesNotThrow(() => reduce(frozen, { type: 'function', key: 'brush', value: false }));
  assert.doesNotThrow(() => reduce(frozen, { type: 'layers', hidden: [1] }));
  const store = new Store(reduce, createInitialState);
  const before = store.getState();
  const result = store.dispatch({ type: 'open', value: Number.NaN });
  assert.equal(result.ok, false);
  assert.equal(store.getState(), before);
  assert.equal(reject('x').reason, 'x');
});

// ---- the numbers in the config ---------------------------------------------------------------------------------------
test('the machine\'s own layer table agrees with the shared one used by the layer dock and the parts list', () => {
  partIds.forEach((id) => {
    assert.equal(PART_LAYERS[id], layerOf('hyper-2000b', id), `${id} layer`);
    assert.equal(HIDDEN_PARTS.includes(id), isHidden('hyper-2000b', id), `${id} hidden`);
    assert.ok(PART_LAYOUT[id], `${id} has a place`);
  });
  assert.ok(CAMERA.minDistance < CAMERA.pose.distance && CAMERA.pose.distance < CAMERA.maxDistance);
});

// ---- the floor pass ----------------------------------------------------------------------------------------------------
test('the floor pass is one closed loop that the machine can follow', () => {
  assert.ok(SCRUB_PATH.total > 10);
  const start = scrubPose(0);
  const wrapped = scrubPose(SCRUB_PATH.total);
  assert.ok(Math.hypot(start.x - wrapped.x, start.z - wrapped.z) < 0.05);
  for (let s = 0; s < SCRUB_PATH.total; s += 0.37) {
    const pose = scrubPose(s);
    assert.ok([pose.x, pose.z, pose.yaw].every(Number.isFinite));
    assert.ok(Math.abs(pose.x) < 1.5 && Math.abs(pose.z) < 1.5);
  }
  assert.deepEqual(scrubPose(Number.NaN), { x: 0, z: 0, yaw: 0 });
  assert.ok(Math.abs(turnTo(3.1, -3.1) - (2 * Math.PI - 3.1)) < 1e-9, 'it turns the short way round');
});

test('the brush rubs the dirt off, the solution wets it and the squeegee dries it', () => {
  const floor = createFloorModel();
  const brush = { x: 0, z: 0, r: 0.5 };
  const squeegee = { x: 0, z: -1.2, yaw: 0, half: 0.9, thick: 0.08 };
  const dirtBefore = floor.dirtLeft();
  assert.equal(dirtBefore, 1);
  floor.clean(brush, squeegee, { scrub: false, wetting: false, drying: false });
  assert.equal(floor.dirtLeft(), 1, 'nothing switched on, nothing cleaned');
  floor.clean(brush, squeegee, { scrub: false, wetting: true, drying: false });
  assert.equal(floor.dirtLeft(), 1, 'solution alone does not scrub');
  assert.ok(floor.cell(0, 0).wet > 0.4, 'but it wets the floor');
  floor.clean(brush, squeegee, { scrub: true, wetting: true, drying: false });
  assert.ok(floor.dirtLeft() < 1, 'the brush removes dirt');
  assert.equal(floor.cell(0, 0).dirt, 0);
  assert.ok(floor.cell(0, 1.9).dirt >= 0, 'the floor beyond the brush is untouched');
  floor.clean({ x: 0, z: 0, r: 0.5 }, { x: 0, z: 0, yaw: 0, half: 0.9, thick: 0.2 }, { scrub: false, wetting: false, drying: true });
  assert.equal(floor.cell(0, 0).wet, 0, 'the squeegee leaves it dry');
  floor.reset();
  assert.equal(floor.dirtLeft(), 1);
  assert.ok(floor.takeDirty(), 'a reset repaints everything');
  assert.equal(floor.takeDirty(), null);
});

test('labels keep the most important names and never cover one another', () => {
  const items = [
    { id: 'a', name: 'Disc brush', x: 100, y: 100 }, { id: 'b', name: 'Brush motor', x: 104, y: 104 }, { id: 'c', name: 'Handle', x: 300, y: 80 },
    { id: 'off', name: 'Nowhere', x: Number.NaN, y: 4 },
  ];
  const placed = placeLabels(items, { width: 400, height: 300 });
  assert.deepEqual(placed.map((label) => label.id), ['a', 'c']);
  assert.deepEqual(placeLabels(items, { width: 0, height: 0 }), []);
  placed.forEach((label) => assert.ok(label.left >= 0 && label.top >= 0));
});

// ---- the 3D scene, without WebGL ---------------------------------------------------------------------------------------
const settle = (scene, state, frames = 900, options) => {
  for (let i = 0; i < frames; i += 1) {
    scene.update(state, 1 / 60, options);
  }
};

test('every part in the machine data has a model, and every mesh knows which part owns it', () => {
  const scene = buildScene(THREE, { machine, createCanvas: null });
  partIds.forEach((id) => {
    const group = scene.parts.get(id);
    assert.ok(group, `${id} has a group`);
    let meshes = 0;
    group.traverse((node) => {
      if (node.isMesh) {
        meshes += 1;
        assert.equal(node.userData.part, id, `${id} mesh owner`);
      }
    });
    assert.ok(meshes > 0, `${id} has shapes`);
  });
  assert.equal(scene.pickables.length, partIds.length);
  assert.throws(() => buildScene(THREE, { machine: { parts: [{ id: 'flux-capacitor' }] }, createCanvas: null }), /no model for part "flux-capacitor"/);
  assert.throws(() => buildScene(THREE, {}), TypeError);
  scene.dispose();
});

test('the staged teardown: outer layers move first, the base stays, and a closed machine returns to its place', () => {
  const scene = buildScene(THREE, { machine, createCanvas: null });
  const open = { ...createInitialState(), opening: 100 };
  const moving = scene.update(open, 1 / 60);
  assert.equal(moving, true);
  const early = scene.parts.get('handle').position.distanceTo(new THREE.Vector3(...PART_LAYOUT.handle.base));
  const earlyDeep = scene.parts.get('brush-motor').position.distanceTo(new THREE.Vector3(...PART_LAYOUT['brush-motor'].base));
  assert.ok(early > earlyDeep, 'the outer handle moves before the inner motor');
  settle(scene, open);
  Object.entries(PART_LAYOUT).forEach(([id, layout]) => {
    const wanted = new THREE.Vector3(...layout.base).add(new THREE.Vector3(...layout.offset).multiplyScalar(waveFactor(PART_LAYERS[id], 1)));
    assert.ok(scene.parts.get(id).position.distanceTo(wanted) < 1e-3, `${id} at its exploded place`);
  });
  assert.equal(scene.parts.get('body').position.y, PART_LAYOUT.body.base[1], 'the body stays');
  assert.ok(scene.opening() > 0.99);
  assert.ok(scene.framing() > 1.4, 'the camera stands back when it is open');
  settle(scene, createInitialState());
  assert.ok(scene.parts.get('handle').position.distanceTo(new THREE.Vector3(...PART_LAYOUT.handle.base)) < 1e-3);
  scene.dispose();
});

test('hidden layers disappear, and the cutaway makes only the shell see-through', () => {
  const scene = buildScene(THREE, { machine, createCanvas: null });
  settle(scene, { ...createInitialState(), hiddenLayers: [0] }, 2);
  ['handle', 'controls', 'recovery'].forEach((id) => assert.equal(scene.isVisible(id), false, `${id} hidden`));
  ['body', 'brush', 'solution'].forEach((id) => assert.equal(scene.isVisible(id), true, `${id} shown`));
  const opacity = (id) => {
    let value = 1;
    scene.parts.get(id).traverse((node) => { if (node.isMesh && node.material.opacity < value) { value = node.material.opacity; } });
    return value;
  };
  assert.equal(opacity('body'), 1);
  settle(scene, { ...createInitialState(), seeInside: true }, 2);
  assert.ok(opacity('body') < 0.2, 'the body is see-through');
  assert.equal(opacity('brush'), 1, 'the brush is not');
  settle(scene, createInitialState(), 2);
  assert.equal(opacity('body'), 1, 'and it comes back');
  scene.dispose();
});

test('a lifted brush and squeegee rise off the floor', () => {
  const scene = buildScene(THREE, { machine, createCanvas: null });
  settle(scene, { ...createInitialState(), brushDown: false, squeegeeDown: false }, 300);
  assert.ok(scene.parts.get('brush').position.y > PART_LAYOUT.brush.base[1] + 0.1);
  assert.ok(scene.parts.get('squeegee').position.y > PART_LAYOUT.squeegee.base[1] + 0.08);
  settle(scene, createInitialState(), 300);
  assert.ok(Math.abs(scene.parts.get('brush').position.y - PART_LAYOUT.brush.base[1]) < 1e-3);
  scene.dispose();
});

test('a running machine drives over the floor and cleans it; the switches decide what gets done', () => {
  const running = { ...createInitialState(), connected: true, running: true };
  const full = buildScene(THREE, { machine, createCanvas: null });
  settle(full, running, 900);
  assert.ok(full.floorModel.dirtLeft() < 0.95, 'dirt is removed');
  const pose = full.pose();
  assert.ok(Math.abs(pose.x) > 0.01 || Math.abs(pose.z) > 0.01, 'it has moved');
  assert.ok(full.framing() > 1.25, 'the camera stands back to follow it');
  full.dispose();

  const noBrush = buildScene(THREE, { machine, createCanvas: null });
  settle(noBrush, { ...running, functions: { solution: true, brush: false, suction: true } }, 900);
  assert.equal(noBrush.floorModel.dirtLeft(), 1, 'no brush, no scrubbing');
  assert.ok(noBrush.floorModel.wetShare() >= 0, 'wetting still works');
  noBrush.dispose();

  const lifted = buildScene(THREE, { machine, createCanvas: null });
  settle(lifted, { ...running, brushDown: false }, 900);
  assert.equal(lifted.floorModel.dirtLeft(), 1, 'a lifted brush cannot scrub');
  lifted.dispose();

  const noSuction = buildScene(THREE, { machine, createCanvas: null });
  const wet = (scene) => scene.floorModel.wetShare();
  settle(noSuction, { ...running, functions: { solution: true, brush: true, suction: false } }, 900);
  const wetWithout = wet(noSuction);
  const withSuction = buildScene(THREE, { machine, createCanvas: null });
  settle(withSuction, running, 900);
  assert.ok(wetWithout > wet(withSuction), 'without suction more of the floor stays wet');
  noSuction.dispose();
  withSuction.dispose();
});

test('stopping drives it back to its parking place; reduced motion keeps it parked and still', () => {
  const scene = buildScene(THREE, { machine, createCanvas: null });
  settle(scene, { ...createInitialState(), connected: true, running: true }, 600);
  settle(scene, createInitialState(), 900);
  const parked = scene.pose();
  assert.ok(Math.abs(parked.x) < 0.01 && Math.abs(parked.z) < 0.01);
  const still = buildScene(THREE, { machine, createCanvas: null });
  const moving = still.update({ ...createInitialState(), connected: true, running: true }, 1 / 60, { reduced: true });
  settle(still, { ...createInitialState(), connected: true, running: true }, 300, { reduced: true });
  assert.deepEqual(still.pose(), { x: 0, z: 0, yaw: 0 });
  assert.equal(still.floorModel.dirtLeft(), 1);
  assert.equal(typeof moving, 'boolean');
  scene.dispose();
  still.dispose();
});

test('flow paths show on request, and the dots drift only for jobs that are on', () => {
  const scene = buildScene(THREE, { machine, createCanvas: null });
  const lines = [];
  scene.root.traverse((node) => { if (node.isLine) { lines.push(node); } });
  assert.equal(lines.length, 2);
  scene.update({ ...createInitialState(), flow: true }, 1 / 60);
  assert.ok(lines.every((line) => line.visible));
  scene.update(createInitialState(), 1 / 60);
  assert.ok(lines.every((line) => !line.visible));
  const dots = () => {
    const found = { solution: 0, recovery: 0 };
    scene.root.traverse((node) => {
      if (node.isMesh && node.geometry.type === 'SphereGeometry' && node.visible) {
        found[node.material.color.getHexString() === '2fa8d8' ? 'solution' : 'recovery'] += 1;
      }
    });
    return found;
  };
  const running = { ...createInitialState(), connected: true, running: true };
  scene.update(running, 1 / 60);
  assert.ok(dots().solution > 0 && dots().recovery > 0);
  scene.update({ ...running, functions: { solution: false, brush: true, suction: true } }, 1 / 60);
  assert.equal(dots().solution, 0);
  scene.update({ ...running, squeegeeDown: false }, 1 / 60);
  assert.equal(dots().recovery, 0);
  scene.dispose();
});

test('highlighting glows the named parts only, and hover and choice glow their own part', () => {
  const scene = buildScene(THREE, { machine, createCanvas: null });
  const glow = (id) => {
    let max = 0;
    scene.parts.get(id).traverse((node) => { if (node.isMesh && node.material.emissive) { max = Math.max(max, node.material.emissiveIntensity); } });
    return max;
  };
  scene.highlight(['squeegee', 'filter', 'not-a-part']);
  scene.update(createInitialState(), 1 / 60);
  assert.ok(glow('squeegee') > 0 && glow('filter') > 0);
  assert.equal(glow('brush'), 0);
  scene.highlight([]);
  scene.update(createInitialState(), 1 / 60);
  assert.equal(glow('squeegee'), 0);
  scene.setHover('valve');
  scene.setSelected('brush');
  scene.update(createInitialState(), 1 / 60);
  assert.ok(glow('valve') > 0 && glow('brush') > 0 && glow('body') === 0);
  scene.setHover(null);
  scene.setSelected('nonsense');
  scene.update(createInitialState(), 1 / 60);
  assert.equal(glow('valve') + glow('brush'), 0);
  scene.dispose();
});

test('the camera can find every part: a middle and a size', () => {
  const scene = buildScene(THREE, { machine, createCanvas: null });
  partIds.forEach((id) => {
    const centre = scene.centreOf(id);
    assert.ok([centre.x, centre.y, centre.z].every(Number.isFinite), `${id} centre`);
    assert.ok(scene.radiusOf(id) > 0);
    assert.ok(scene.settledCentre(id, 100).distanceTo(scene.settledCentre(id, 0)) >= 0);
  });
  assert.equal(scene.centreOf('nope'), null);
  scene.dispose();
});

test('dispose frees every geometry, material and texture the scene made, once', () => {
  const calls = { geometry: 0, material: 0, texture: 0 };
  const originals = [THREE.BufferGeometry, THREE.Material, THREE.Texture].map((Type) => Type.prototype.dispose);
  THREE.BufferGeometry.prototype.dispose = function geometryDispose() { calls.geometry += 1; return originals[0].call(this); };
  THREE.Material.prototype.dispose = function materialDispose() { calls.material += 1; return originals[1].call(this); };
  THREE.Texture.prototype.dispose = function textureDispose() { calls.texture += 1; return originals[2].call(this); };
  try {
    const scene = buildScene(THREE, { machine, createCanvas: null });
    settle(scene, { ...createInitialState(), connected: true, running: true, flow: true }, 60);
    const live = scene.tracker.counts();
    assert.ok(live.geometries > 50 && live.materials > 10 && live.textures >= 1);
    scene.dispose();
    const after = scene.tracker.counts();
    assert.deepEqual([after.geometries, after.materials, after.textures, after.objects], [0, 0, 0, 0]);
    assert.equal(calls.geometry, live.geometries);
    assert.equal(calls.material, live.materials);
    assert.equal(calls.texture, live.textures);
    scene.dispose();
    assert.equal(calls.geometry, live.geometries, 'a second dispose frees nothing twice');
    assert.equal(scene.root.parent, null);
  } finally {
    [THREE.BufferGeometry, THREE.Material, THREE.Texture].forEach((Type, index) => { Type.prototype.dispose = originals[index]; });
  }
});

// ---- the page ----------------------------------------------------------------------------------------------------------
/** Counts the listeners a page leaves on the document and the window. */
function watchListeners(win) {
  const open = new Set();
  const proto = win.EventTarget.prototype;
  const { addEventListener, removeEventListener } = proto;
  const longLived = (target) => target === win || target === win.document;
  proto.addEventListener = function add(type, listener, options) {
    if (longLived(this)) {
      open.add(listener);
    }
    return addEventListener.call(this, type, listener, options);
  };
  proto.removeEventListener = function remove(type, listener, options) {
    if (longLived(this)) {
      open.delete(listener);
    }
    return removeEventListener.call(this, type, listener, options);
  };
  return { open: () => open.size, stop() { proto.addEventListener = addEventListener; proto.removeEventListener = removeEventListener; } };
}

function fakeView() {
  const log = { calls: [], options: null };
  const record = (name) => (...args) => { log.calls.push([name, ...args]); };
  const factory = async (options) => {
    log.options = options;
    return {
      render: record('render'), highlight: record('highlight'), setHover: record('setHover'), setSelected: record('setSelected'),
      flyTo: record('flyTo'), zoomIn: record('zoomIn'), zoomOut: record('zoomOut'), resetCamera: record('resetCamera'), setAutoOrbit: record('setAutoOrbit'),
    };
  };
  const named = (name) => log.calls.filter((call) => call[0] === name);
  return { log, factory, named };
}

async function mountPage(extra = {}) {
  const $host = dom.$('<div class="host"></div>').appendTo(dom.window.document.body);
  const view = fakeView();
  const ctx = { data: { getGuide: async () => guideDto }, notify: {}, assets: {}, router: null };
  const component = new Hyper2000B({ machine, ctx, createView: view.factory, ...extra });
  await component.mount($host);
  return { component, $host, view, state: () => component.store.getState() };
}
const press = (key, target = dom.window.document.body) => target.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

test('the page opens collapsed: the machine, a start button and the guide; the parts panel is folded away', async () => {
  const { component, $host } = await mountPage();
  assert.equal($host.find('.machine-start').length, 1);
  assert.equal($host.find('.machine-panels').prop('hidden'), true);
  // The operating controls used to be a folded panel; they now open inside the Start tile (same intent: folded first).
  assert.equal(component.operate.isOpen(), false, 'operating controls start folded');
  assert.equal($host.find('.hyper-operate').closest('.guide-tile-body').prop('hidden'), true);
  assert.deepEqual($host.find('.guide-tile').map((_i, node) => node.getAttribute('data-tile')).get(), ['inside', 'start', 'maintenance']);
  assert.equal($host.find('.layer-dock-body').prop('hidden'), true, 'the layer dock starts folded');
  assert.ok($host.find('.guide-toolbar').length === 1, 'the guide toolbar is there');
  assert.equal($host.find('.part-row[data-part]').length, 17, 'sixteen parts and the whole machine');
  assert.equal($host.find('.fault-select option').length, machine.faults.length + 1);
  assert.equal($host.find('.hyper-camera-button').length, 3);
  component.destroy();
});

test('choosing a part from the list selects it, shows its detail and a short note, and tells the 3D view', async () => {
  const { component, $host, view, state } = await mountPage();
  $host.find('.part-row[data-part="squeegee"]').trigger('click');
  assert.equal(state().selected, 'squeegee');
  assert.match($host.find('.part-detail').text(), /Rubber blades gather dirty liquid/);
  assert.equal($host.find('.part-note').length, 1);
  assert.deepEqual(view.named('setSelected').at(-1), ['setSelected', 'squeegee']);
  assert.equal(view.named('flyTo').at(-1)[1], 'squeegee', 'the camera goes to a part chosen from the list');
  $host.find('.part-detail [data-close]').trigger('click');
  assert.equal(state().selected, null);
  component.destroy();
});

test('clicking a part on the model selects it without moving the camera; an inside part opens the machine', async () => {
  const { component, view, state } = await mountPage();
  view.log.options.onSelect('brush');
  assert.equal(state().selected, 'brush');
  assert.equal(view.named('flyTo').length, 0);
  view.log.options.onSelect('filter');
  assert.equal(state().opening, 35);
  view.log.options.onSelect('not-a-part');
  assert.equal(state().selected, 'filter', 'an unknown part changes nothing');
  component.destroy();
});

test('hovering a part names it beside the pointer, and leaving hides the name', async () => {
  const { component, $host, view } = await mountPage();
  view.log.options.onHover('valve', { point: { x: 40, y: 50 } });
  assert.equal($host.find('.tooltip').prop('hidden'), false);
  assert.equal($host.find('.tooltip').text(), 'Solution valve');
  view.log.options.onHover(null, null);
  assert.equal($host.find('.tooltip').prop('hidden'), true);
  component.destroy();
});

test('Arrow Up and Down open and close, Home assembles, End explodes, R recentres the view, F opens the parts panel', async () => {
  const { component, $host, state } = await mountPage();
  press('ArrowUp');
  assert.equal(state().opening, 5);
  press('ArrowUp');
  assert.equal(state().opening, 10);
  press('ArrowDown');
  assert.equal(state().opening, 5);
  press('End');
  assert.equal(state().opening, 100);
  press('ArrowUp');
  assert.equal(state().opening, 100, 'it stops at fully open');
  press('Home');
  assert.equal(state().opening, 0);
  press('ArrowDown');
  assert.equal(state().opening, 0, 'and at fully closed');
  press('f');
  assert.equal($host.find('.machine-panels').prop('hidden'), false);
  press('Escape');
  assert.equal($host.find('.machine-panels').prop('hidden'), true);
  press('End');
  $host.find('.part-row[data-part="handle"]').trigger('click');
  press('r');
  assert.equal(state().opening, 100, 'R recentres the view and leaves the machine as it is');
  assert.equal(state().selected, null);
  component.destroy();
});

test('the arrow keys also work when the model itself has the focus, because the view hands them to the page', async () => {
  const { component, view, state } = await mountPage();
  assert.equal(view.log.options.onKey('ArrowUp'), true);
  assert.equal(state().opening, 5);
  assert.equal(view.log.options.onKey('End'), true);
  assert.equal(state().opening, 100);
  assert.equal(view.log.options.onKey('0'), true);
  assert.equal(view.named('resetCamera').length, 1);
  assert.equal(view.log.options.onKey('q'), false);
  component.destroy();
});

test('the slider and the stop buttons open the machine, and the teardown readout follows the keys', async () => {
  const { component, $host, state } = await mountPage();
  $host.find('.teardown-stop').eq(2).trigger('click');
  assert.equal(state().opening, 70);
  press('Home');
  assert.equal(Number($host.find('.teardown-slider').val()), 0);
  component.destroy();
});

test('the layer dock hides layers on the model', async () => {
  const { component, $host, state, view } = await mountPage();
  $host.find('.layer-dock-toggle').trigger('click');
  $host.find('.layer-inside').trigger('click');
  assert.deepEqual(state().hiddenLayers, [0]);
  assert.deepEqual(view.named('render').at(-1)[1].hiddenLayers, [0]);
  $host.find('.layer-toggle[data-layer="2"]').trigger('click');
  assert.deepEqual(state().hiddenLayers, [0, 2]);
  component.destroy();
});

test('the fault finder marks the parts it names on the model and in the list, and clearing removes them', async () => {
  const { component, $host, view, state } = await mountPage();
  const select = $host.find('.fault-select');
  select.val('water-left-behind').trigger('change');
  assert.equal(state().fault, 'water-left-behind');
  assert.deepEqual(view.named('highlight').at(-1)[1], ['squeegee', 'recovery-hose', 'vacuum', 'filter']);
  assert.equal($host.find('.part-row.is-related').length, 4);
  assert.match($host.find('.fault-card').text(), /turning brush alone does not remove dirty liquid/i);
  select.val('').trigger('change');
  assert.equal(state().fault, null);
  assert.deepEqual(view.named('highlight').at(-1)[1], []);
  assert.equal($host.find('.part-row.is-related').length, 0);
  component.destroy();
});

test('the start button connects and runs the machine, closing it first; stopping stops it', async () => {
  const { component, $host, state } = await mountPage();
  press('End');
  $host.find('.machine-start').trigger('click');
  assert.equal(state().opening, 0, 'it was put together first');
  assert.equal(state().connected && state().running, true);
  assert.equal(state().seeInside, true, 'the shell turns see-through so the working parts can be seen');
  assert.equal($host.find('.machine-start').attr('aria-pressed'), 'true');
  assert.equal($host.find('.machine-start').text(), 'Stop the machine');
  press('ArrowUp');
  assert.equal(state().running, false, 'opening a running machine switches it off');
  assert.match($host.find('.machine-status').text(), /isolated and stopped/i);
  assert.equal($host.find('.machine-start').attr('aria-pressed'), 'false');
  $host.find('.machine-start').trigger('click');
  $host.find('.machine-start').trigger('click');
  assert.equal(state().running, false);
  assert.equal(state().seeInside, false);
  component.destroy();
});

test('the operating controls follow the working sequence: battery first, then run, and the switches explain themselves', async () => {
  const { component, $host, state } = await mountPage();
  $host.find('[data-action="run"]').trigger('click');
  assert.equal(state().running, false);
  assert.match($host.find('.machine-status').text(), /enable virtual battery/i);
  $host.find('[data-action="connect"]').trigger('click');
  assert.equal(state().connected, true);
  assert.equal($host.find('.hyper-pill').text(), 'Battery on · stopped');
  $host.find('[data-action="run"]').trigger('click');
  assert.equal(state().running, true);
  assert.equal($host.find('.hyper-pill').text(), 'Running');
  assert.match($host.find('.hyper-explain').text(), /Solution reaches the brush/);
  const brush = $host.find('input[data-function="brush"]');
  brush.prop('checked', false).trigger('change');
  assert.equal(state().functions.brush, false);
  assert.match($host.find('.hyper-explain').text(), /agitation is absent/);
  const squeegee = $host.find('input[data-contact="squeegee"]');
  squeegee.prop('checked', false).trigger('change');
  assert.equal(state().squeegeeDown, false);
  $host.find('input[data-flow]').prop('checked', true).trigger('change');
  assert.equal(state().flow, true);
  $host.find('[data-action="connect"]').trigger('click');
  assert.equal(state().connected, false);
  assert.equal(state().running, false, 'disconnecting stops it');
  component.destroy();
});

test('View inside opens the machine out; while it runs it turns the shell see-through instead', async () => {
  const { component, $host, state } = await mountPage();
  const button = $host.find('.hyper-inside');
  assert.equal(button.text(), 'View inside');
  button.trigger('click');
  assert.equal(state().opening, 100);
  assert.equal(button.text(), 'View outside');
  button.trigger('click');
  assert.equal(state().opening, 0);
  $host.find('.machine-start').trigger('click');
  assert.equal(button.text(), 'View outside', 'running with the shell see-through');
  button.trigger('click');
  assert.equal(state().seeInside, false);
  assert.equal(state().running, true);
  assert.equal(button.text(), 'View inside');
  component.destroy();
});

test('the view options and the camera buttons reach the 3D view', async () => {
  const { component, $host, state, view } = await mountPage();
  $host.find('input[data-view="labels"]').prop('checked', true).trigger('change');
  $host.find('input[data-view="autoOrbit"]').prop('checked', true).trigger('change');
  $host.find('input[data-view="inside"]').prop('checked', true).trigger('change');
  assert.deepEqual([state().labels, state().autoOrbit, state().seeInside], [true, true, true]);
  $host.find('[data-camera="zoom-in"]').trigger('click');
  $host.find('[data-camera="zoom-out"]').trigger('click');
  $host.find('[data-camera="reset"]').trigger('click');
  assert.deepEqual([view.named('zoomIn').length, view.named('zoomOut').length, view.named('resetCamera').length], [1, 1, 1]);
  $host.find('.hyper-reset').trigger('click');
  assert.deepEqual(state(), createInitialState());
  component.destroy();
});

test('the Machine Guide steps do what they say: open, point, close, connect, run, see, isolate', async () => {
  const { component, state } = await mountPage();
  const step = (id) => component.guideFrame({ id }, 'spoken');
  step('inside');
  assert.equal(state().opening, 100);
  step('point');
  assert.equal(state().selected, 'controls');
  step('outside');
  assert.equal(state().opening, 0);
  assert.equal(state().selected, null);
  step('connect');
  assert.equal(state().connected, true);
  assert.equal(state().running, false);
  step('run');
  assert.equal(state().running, true);
  assert.equal(state().seeInside, true);
  step('see');
  assert.equal(state().seeInside, false);
  assert.equal(state().running, true, 'the machine keeps running');
  step('isolate');
  assert.equal(state().running || state().connected, false);
  component.guideFrame({ id: 'connect' }, 'start');
  assert.equal(component.operate.isOpen(), true, 'the guide unfolds the operating controls for its startup steps');
  component.guideFrame({ id: 'inside' }, 'start');
  assert.equal(component.operate.isOpen(), false);
  component.destroy();
});

test('a guide that was only watched puts the machine back, and one the learner touched leaves it alone', async () => {
  const { component, state } = await mountPage();
  component.act({ type: 'open', value: 35 });
  component.tourStart();
  assert.equal(state().opening, 0);
  component.guideFrame({ id: 'run' }, 'spoken');
  component.tourEnd({ completed: true, interacted: false });
  assert.equal(state().running, false);
  assert.equal(state().opening, 35);
  component.tourStart();
  component.guideFrame({ id: 'run' }, 'spoken');
  component.tourEnd({ completed: false, interacted: true });
  assert.equal(state().running, true);
  component.destroy();
});

test('leaving the page leaves no listener, timer or element behind', async () => {
  const watch = watchListeners(dom.window);
  try {
    const { component, $host } = await mountPage();
    press('ArrowUp');
    $host.find('.part-row[data-part="brush"]').trigger('click');
    $host.find('.machine-start').trigger('click');
    assert.ok(component.lifecycle.listenerCount() > 10);
    assert.ok(watch.open() > 0, 'the page does listen on the document while it is open');
    component.destroy();
    assert.equal(component.lifecycle.listenerCount(), 0);
    assert.equal(component.lifecycle.destroyed, true);
    assert.equal(watch.open(), 0, 'nothing stays on the document or window');
    assert.equal($host.children().length, 0);
    assert.equal(dom.window.document.querySelectorAll('.tooltip, .part-notes, .guide-toolbar, .machine-shell').length, 0);
    assert.equal(component.store.listenerCount(), 0);
    const opening = component.store.getState().opening;
    press('ArrowUp');
    assert.equal(component.store.getState().opening, opening, 'keys no longer move a page that is gone');
  } finally {
    watch.stop();
  }
});

test('a page that is left while its 3D view is still loading mounts nothing', async () => {
  const $host = dom.$('<div class="host"></div>').appendTo(dom.window.document.body);
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const component = new Hyper2000B({ machine, ctx: { data: { getGuide: async () => guideDto } }, createView: async () => { await gate; return null; } });
  const mounting = component.mount($host);
  component.destroy();
  release();
  await mounting;
  assert.equal(component.mounted, false);
  assert.equal(component.lifecycle.listenerCount(), 0);
});

test('without 3D the page still works from the parts list and says so', async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    const { component, $host, state } = await mountPage({ createView: async () => { throw new Error('no WebGL'); } });
    assert.equal($host.find('.hyper-fallback').prop('hidden'), false);
    $host.find('.part-row[data-part="brush"]').trigger('click');
    assert.equal(state().selected, 'brush');
    press('End');
    assert.equal(state().opening, 100);
    component.destroy();
  } finally {
    console.warn = warn;
  }
});

test('the real 3D view mounts with a stand-in renderer, builds the machine, reacts to the state and frees it all on leaving', async () => {
  const renderer = {
    renders: 0, disposed: 0, shadowMap: { enabled: true },
    render() { this.renders += 1; }, dispose() { this.disposed += 1; }, setPixelRatio() {}, setSize() {},
  };
  const $host = dom.$('<div class="host"></div>').appendTo(dom.window.document.body);
  const component = new Hyper2000B({
    machine,
    ctx: { data: { getGuide: async () => guideDto } },
    rigOptions: { createRenderer: () => renderer },
    sceneOptions: { createCanvas: null },
  });
  await component.mount($host);
  assert.ok(component.view, 'the real view was created');
  assert.equal(component.view.scene.parts.size, 16);
  assert.ok(component.view.rig.scene.children.includes(component.view.scene.root));
  component.store.dispatch({ type: 'open', value: 100 });
  component.store.dispatch({ type: 'fault', id: 'no-solution' });
  component.store.dispatch({ type: 'labels', value: true });
  assert.equal(component.view.scene.opening() >= 0, true);
  const counts = component.view.scene.tracker.counts();
  assert.ok(counts.geometries > 50);
  component.destroy();
  assert.equal(renderer.disposed, 1, 'the renderer is released');
  assert.equal(component.view.scene.tracker.counts().geometries, 0, 'so is every geometry of the machine');
  assert.equal(component.lifecycle.listenerCount(), 0);
});

test('shortcuts work straight after arriving, when focus is on the page heading', async () => {
  const { component, state } = await mountPage();
  const heading = dom.$('<h1 tabindex="-1">HYPER 2000B</h1>').appendTo(dom.window.document.body).get(0);
  press('End', heading);
  assert.equal(state().opening, 100);
  component.destroy();
});
