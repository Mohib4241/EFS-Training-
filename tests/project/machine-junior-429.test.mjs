import test, { after, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { createDom, MACHINE_DATA } from './helpers/dom.mjs';
import Store from '../../Custom-Script/Components/Shared/Store.js';
import Lifecycle from '../../Custom-Script/Components/Shared/Lifecycle.js';
import { layerOf } from '../../Custom-Script/Components/Shared/Layers.js';
import { assertMachine } from '../../Custom-Script/Services/Contracts.js';
import Junior429 from '../../Custom-Script/Components/Junior429/Junior429.js';
import { initialJunior429, reduceJunior429, canPickup, statusText } from '../../Custom-Script/Components/Junior429/Junior429State.js';
import { PART_LAYER, MARKERS, FAULT_IDS } from '../../Custom-Script/Components/Junior429/Junior429Config.js';
import { faultsForMode, partsForMode } from '../../Custom-Script/Components/Junior429/Junior429Faults.js';
import { collectMarkers, countCollected, createMarkers } from '../../Custom-Script/Components/Junior429/Junior429Pickup.js';
import { buildScene } from '../../Custom-Script/Components/Junior429/Junior429Scene.js';
import { createStage } from '../../Custom-Script/Components/Junior429/Junior429Stage.js';

let dom;
before(() => { dom = createDom('<!doctype html><body><div id="host"></div></body>'); });
after(() => dom.close());

const readJson = async (path) => JSON.parse(await readFile(new URL(path, MACHINE_DATA), 'utf8'));
const machine = assertMachine(await readJson('Machines/junior-429.json'));
const guideDto = await readJson('Guide/junior-429.json');

// ---- the reducer, on its own ---------------------------------------------------------------------------------------
const run = (state, ...actions) => actions.reduce((current, action) => {
  const next = reduceJunior429(current, action);
  return next?.reason === undefined ? next : current;
}, state);
const refused = (state, action) => reduceJunior429(state, action).reason;
const powered = () => run(initialJunior429(), { type: 'plug/toggle' }, { type: 'power/toggle' });

test('a new page starts assembled, switched off, unplugged and set up for wet pickup', () => {
  const state = initialJunior429();
  assert.equal(state.opening, 0);
  assert.equal(state.connected, false);
  assert.equal(state.running, false);
  assert.equal(state.pickupMode, 'wet');
  assert.equal(statusText(state), 'Unplugged');
});

test('power needs the machine plugged in; connecting alone does not switch it on', () => {
  assert.match(refused(initialJunior429(), { type: 'power/toggle' }), /plug/i);
  const plugged = run(initialJunior429(), { type: 'plug/toggle' });
  assert.equal(plugged.connected, true);
  assert.equal(plugged.running, false);
  assert.equal(statusText(plugged), 'Connected · off');
  const on = run(plugged, { type: 'power/toggle' });
  assert.equal(on.running, true);
  assert.equal(statusText(on), 'Running');
});

test('the plug cannot go in while the machine is open, and power cannot come on while it is open', () => {
  const open = run(initialJunior429(), { type: 'opening/set', value: 35 });
  assert.match(refused(open, { type: 'plug/toggle' }), /assemble/i);
  assert.match(refused(open, { type: 'power/toggle' }), /assemble/i);
});

test('opening a running machine switches it off and unplugs it, and the shell returns to how it was', () => {
  const on = powered();
  assert.equal(on.cutaway, true, 'the shell turns see-through while it runs');
  assert.equal(on.airflow, true);
  const open = run(on, { type: 'opening/set', value: 50 });
  assert.equal(open.running, false);
  assert.equal(open.connected, false);
  assert.equal(open.stroke, false);
  assert.equal(open.cutaway, false, 'stopping puts the shell back as it was');
  assert.equal(open.airflow, false);
  assert.equal(open.opening, 50);
});

test('switching off keeps the plug in, and unplugging switches a running machine off', () => {
  const off = run(powered(), { type: 'power/toggle' });
  assert.equal(off.connected, true);
  assert.equal(off.running, false);
  const unplugged = run(powered(), { type: 'plug/toggle' });
  assert.equal(unplugged.connected, false);
  assert.equal(unplugged.running, false);
});

test('an opening that is not a number from 0 to 100 is refused and nothing changes', () => {
  const state = initialJunior429();
  [Number.NaN, Infinity, -Infinity, -1, 100.1, '50', null, undefined].forEach((value) => {
    assert.ok(refused(state, { type: 'opening/set', value }), `refused ${String(value)}`);
  });
  assert.equal(run(state, { type: 'opening/set', value: 100 }).opening, 100);
  assert.equal(reduceJunior429(state, { type: 'opening/set', value: 0 }), state, 'no change keeps the same state object');
});

test('changing wet or dry isolates the machine and refills the markers', () => {
  const on = powered();
  const dry = run(on, { type: 'pickup/set', mode: 'dry' });
  assert.equal(dry.pickupMode, 'dry');
  assert.equal(dry.running, false);
  assert.equal(dry.connected, false);
  assert.equal(dry.epoch, on.epoch + 1);
  assert.equal(reduceJunior429(dry, { type: 'pickup/set', mode: 'dry' }), dry);
  assert.ok(refused(on, { type: 'pickup/set', mode: 'steam' }));
});

test('the floor setting belongs to the dry tool', () => {
  assert.match(refused(initialJunior429(), { type: 'floor/set', mode: 'soft' }), /dry/i);
  const dry = run(initialJunior429(), { type: 'pickup/set', mode: 'dry' }, { type: 'floor/set', mode: 'soft' });
  assert.equal(dry.floorMode, 'soft');
  assert.ok(refused(dry, { type: 'floor/set', mode: 'wet' }));
});

test('choosing a part from the other setup switches the setup, and choosing an inside part opens the machine to it', () => {
  const dry = run(powered(), { type: 'select', part: 'filter' });
  assert.equal(dry.pickupMode, 'dry');
  assert.equal(dry.running, false);
  assert.ok(dry.opening >= 35, 'the filter is under the shell');
  const wet = run(dry, { type: 'select', part: 'float' });
  assert.equal(wet.pickupMode, 'wet');
  assert.equal(run(initialJunior429(), { type: 'select', part: 'motor' }).opening, 70);
  assert.equal(run(initialJunior429(), { type: 'select', part: 'cover' }).opening, 0, 'the cover is outside');
});

test('choosing an inside part while running shows it through the shell and keeps the machine running', () => {
  const state = run(powered(), { type: 'cutaway/set', on: false }, { type: 'select', part: 'motor' });
  assert.equal(state.running, true);
  assert.equal(state.opening, 0);
  assert.equal(state.cutaway, true);
});

test('an unknown part is refused; the whole machine clears the selection', () => {
  assert.ok(refused(initialJunior429(), { type: 'select', part: 'warp-core' }));
  assert.ok(refused(initialJunior429(), { type: 'hover', part: 7 }));
  const picked = run(initialJunior429(), { type: 'select', part: 'tool' });
  assert.equal(picked.selected, 'tool');
  assert.equal(run(picked, { type: 'select', part: 'overview' }).selected, null);
  assert.equal(run(picked, { type: 'select', part: null }).selected, null);
});

test('conditions: only the ones that fit the setup can be chosen, and choosing one while open assembles the machine', () => {
  const wet = initialJunior429();
  assert.match(refused(wet, { type: 'fault/set', fault: 'filter' }), /dry/i);
  assert.ok(refused(wet, { type: 'fault/set', fault: 'gremlins' }));
  const dry = run(wet, { type: 'pickup/set', mode: 'dry' });
  assert.match(refused(dry, { type: 'fault/set', fault: 'full' }), /wet/i);
  const full = run(wet, { type: 'opening/set', value: 100 }, { type: 'fault/set', fault: 'full' });
  assert.equal(full.fault, 'full');
  assert.equal(full.opening, 0);
  assert.equal(full.airflow, true);
  assert.equal(run(full, { type: 'pickup/set', mode: 'dry' }).fault, null, 'a wet-only condition goes when the setup changes');
});

test('pickup practice counts only when assembled, plugged in, running and no fault is chosen', () => {
  assert.equal(canPickup(powered()), true);
  assert.equal(canPickup(run(powered(), { type: 'fault/set', fault: 'hose' })), false);
  assert.equal(canPickup(run(powered(), { type: 'fault/set', fault: 'clear' })), true);
  assert.equal(canPickup(initialJunior429()), false);
  assert.match(refused(initialJunior429(), { type: 'pickup/pass' }), /switch on/i);
  assert.match(refused(run(powered(), { type: 'fault/set', fault: 'hose' }), { type: 'pickup/pass' }), /clear air path/i);
  const passing = run(powered(), { type: 'pickup/pass' });
  assert.equal(passing.pass, 1);
  assert.equal(passing.stroke, false);
});

test('picked markers must be a whole number up to the total, and finishing says so', () => {
  const state = initialJunior429();
  [-1, 1.5, state.total + 1, Number.NaN, '3'].forEach((picked) => assert.ok(refused(state, { type: 'pickup/progress', picked })));
  const done = run(state, { type: 'pickup/progress', picked: state.total });
  assert.match(done.message, /all virtual markers/i);
  assert.equal(run(done, { type: 'pickup/reset' }).picked, 0);
});

test('layers must be whole numbers 0 to 3, each once', () => {
  const state = initialJunior429();
  [[4], [-1], [1.5], [1, 1], 'x', [Number.NaN]].forEach((hidden) => assert.ok(refused(state, { type: 'layers/set', hidden })));
  assert.deepEqual(run(state, { type: 'layers/set', hidden: [2, 0] }).hiddenLayers, [0, 2]);
  assert.deepEqual(run(state, { type: 'layers/toggle', layer: 1 }, { type: 'layers/toggle', layer: 1 }).hiddenLayers, []);
  assert.ok(refused(state, { type: 'layers/toggle', layer: 9 }));
});

test('flags need a true or false; airflow and the floor tool put an open machine back together', () => {
  const state = initialJunior429();
  ['labels/set', 'airflow/set', 'cutaway/set', 'autoOrbit/set', 'stroke/set'].forEach((type) => assert.ok(refused(state, { type, on: 'yes' })));
  const open = run(state, { type: 'opening/set', value: 100 });
  assert.equal(run(open, { type: 'airflow/set', on: true }).opening, 0);
  assert.equal(run(open, { type: 'stroke/set', on: true }).opening, 0);
  assert.equal(run(open, { type: 'labels/set', on: true }).opening, 100, 'part names do not close the machine');
});

test('the guide kinds are checked, unknown actions are refused, and reset goes back to the start through a store', () => {
  assert.ok(refused(initialJunior429(), { type: 'guide/start', kind: 'secret' }));
  assert.equal(run(initialJunior429(), { type: 'guide/start', kind: 'page' }).guide, 'page');
  assert.match(refused(initialJunior429(), { type: 'constructor' }), /unsupported/i);
  assert.match(refused(initialJunior429(), { type: 'no-such-action' }), /unsupported/i);
  const store = new Store(reduceJunior429, initialJunior429);
  store.dispatch({ type: 'pickup/set', mode: 'dry' });
  store.dispatch({ type: 'select', part: 'motor' });
  store.dispatch({ type: 'reset' });
  const state = store.getState();
  assert.equal(state.pickupMode, 'wet');
  assert.equal(state.opening, 0);
  assert.equal(state.selected, null);
  assert.ok(state.epoch > 0, 'the scene is told to refill the markers');
});

// ---- data and config agree --------------------------------------------------------------------------------------------
test('the layers in the config agree with the shared layer table, and every part has one', () => {
  machine.parts.filter((part) => part.id !== 'overview').forEach((part) => {
    assert.equal(PART_LAYER[part.id], layerOf('junior-429', part.id, part.group), part.id);
  });
});

test('the fault finder offers the wet lessons when wet and the loaded filter only when dry', () => {
  const wet = faultsForMode(machine.faults, 'wet');
  const dry = faultsForMode(machine.faults, 'dry');
  assert.deepEqual(wet.map((fault) => fault.id), ['clear', 'hose', 'full']);
  assert.deepEqual(dry.map((fault) => fault.id), ['clear', 'hose', 'filter']);
  assert.ok(wet.find((fault) => fault.id === 'clear').parts.includes('float'));
  assert.ok(!wet.find((fault) => fault.id === 'clear').parts.includes('filter'), 'no dry filter is fitted for wet pickup');
  assert.ok(dry.find((fault) => fault.id === 'clear').parts.includes('filter'));
  assert.deepEqual(wet.find((fault) => fault.id === 'full').parts, ['float', 'tank', 'inlet']);
  assert.ok(FAULT_IDS.every((id) => machine.faults.some((fault) => fault.id === id)));
  assert.throws(() => faultsForMode(null, 'wet'), TypeError);
});

test('the parts list shows the combination tool when dry and the wide squeegee when wet', () => {
  assert.match(partsForMode(machine, 'wet').find((part) => part.id === 'tool').name, /squeegee/i);
  assert.match(partsForMode(machine, 'dry').find((part) => part.id === 'tool').name, /combination/i);
  assert.equal(partsForMode(machine, 'dry').length, machine.parts.length);
});

test('markers are collected only under the powered tool, and bad numbers are refused', () => {
  const markers = createMarkers();
  assert.equal(markers.length, MARKERS.count);
  assert.equal(collectMarkers(markers, { x: 1.28, z: 1.5, width: 1, active: false }), markers);
  const some = collectMarkers(markers, { x: 1.5, z: 1.5, width: 0.65, active: true });
  assert.ok(countCollected(some) > 0 && countCollected(some) < markers.length);
  assert.ok(countCollected(collectMarkers(markers, { x: 1.5, z: 1.5, width: 1.03, active: true })) > countCollected(some), 'the wet tool is wider');
  assert.throws(() => collectMarkers(markers, { x: Number.NaN, z: 1, width: 1, active: true }), RangeError);
  assert.throws(() => collectMarkers(markers, { x: 1, z: 1, width: 0, active: true }), RangeError);
  assert.throws(() => createMarkers(0), RangeError);
});

// ---- the 3D scene (real three, no WebGL) --------------------------------------------------------------------------------
test('every part in the machine data has a model, and every mesh knows which part it belongs to', () => {
  const scene = buildScene(THREE, { machine });
  machine.parts.forEach((part) => assert.ok(scene.parts.get(part.id), `a model for ${part.id}`));
  assert.equal(scene.partList.length, machine.parts.length - 1);
  scene.partList.forEach((group) => group.traverse((node) => {
    if (node.isMesh) {
      assert.equal(node.userData.part, group.userData.part, `${group.userData.part} mesh`);
    }
  }));
  scene.dispose();
});

test('a part that has no model is reported, not skipped', () => {
  const extra = { ...machine, parts: [...machine.parts, { id: 'turbo', name: 'Turbo', body: 'x' }] };
  assert.throws(() => buildScene(THREE, { machine: extra }), /turbo/);
  assert.throws(() => buildScene(THREE, {}), TypeError);
});

const settle = (scene, state, frames = 240) => {
  for (let i = 0; i < frames; i += 1) {
    scene.update(state, 1 / 30);
  }
};

test('the exploded view lifts the cover above the tank in stages and settles', () => {
  const scene = buildScene(THREE, { machine });
  const state = initialJunior429();
  settle(scene, state);
  const rest = scene.parts.get('cover').position.y;
  settle(scene, { ...state, opening: 100 });
  assert.ok(scene.parts.get('cover').position.y > rest + 2);
  assert.ok(scene.parts.get('motor').position.y > scene.parts.get('fan').position.y);
  assert.ok(scene.parts.get('tank').position.y < scene.parts.get('filter').position.y);
  assert.ok(scene.progress > 0.99);
  settle(scene, state);
  assert.ok(Math.abs(scene.parts.get('cover').position.y - rest) < 1e-3, 'it closes again exactly');
  assert.throws(() => scene.setOpening(Number.NaN), RangeError);
  assert.throws(() => scene.setOpening(101), RangeError);
  scene.dispose();
});

test('wet pickup shows the wide tool and the float guard; dry pickup shows the combination tool, the filter and the bag', () => {
  const scene = buildScene(THREE, { machine });
  const wet = initialJunior429();
  scene.settle(wet);
  assert.equal(scene.tools.wetTool.visible, true);
  assert.equal(scene.tools.dryTool.visible, false);
  assert.equal(scene.parts.get('float').visible, true);
  assert.equal(scene.parts.get('filter').visible, false);
  assert.equal(scene.parts.get('collector').visible, false);
  scene.settle({ ...wet, pickupMode: 'dry' });
  assert.equal(scene.tools.wetTool.visible, false);
  assert.equal(scene.tools.dryTool.visible, true);
  assert.equal(scene.parts.get('float').visible, false);
  assert.equal(scene.parts.get('filter').visible, true);
  assert.equal(scene.parts.get('collector').visible, true);
  assert.equal(scene.isFitted('float', 'dry'), false);
  scene.dispose();
});

test('a hidden layer disappears from the model and cannot be picked', () => {
  const scene = buildScene(THREE, { machine });
  scene.settle({ ...initialJunior429(), hiddenLayers: [0] });
  ['cover', 'handle', 'clips', 'switch'].forEach((id) => assert.equal(scene.parts.get(id).visible, false, id));
  assert.equal(scene.parts.get('tank').visible, true);
  scene.settle(initialJunior429());
  assert.equal(scene.parts.get('cover').visible, true);
  scene.dispose();
});

test('the plug travels into the socket when connected and the motors turn while running', () => {
  const scene = buildScene(THREE, { machine });
  settle(scene, initialJunior429());
  const away = scene.parts.get('plug').position.clone();
  const on = run(initialJunior429(), { type: 'plug/toggle' }, { type: 'power/toggle' });
  settle(scene, on);
  assert.ok(scene.parts.get('plug').position.distanceTo(away) > 0.8, 'the plug moved to the wall');
  const turn = scene.body.rotors[0].rotation.y;
  scene.update(on, 1 / 30);
  assert.notEqual(scene.body.rotors[0].rotation.y, turn);
  assert.equal(scene.update(on, 1 / 30), true, 'it asks for more frames while running');
  const still = run(on, { type: 'power/toggle' });
  settle(scene, still, 300);
  assert.equal(scene.update(still, 1 / 30), false, 'it stops asking when nothing moves');
  scene.dispose();
});

test('the floor tool picks up markers only while powered, assembled and clear, and a new epoch refills them', () => {
  const scene = buildScene(THREE, { machine });
  settle(scene, initialJunior429(), 120);
  assert.equal(scene.picked, 0);
  const on = powered();
  settle(scene, { ...on, fault: 'hose' }, 200);
  assert.equal(scene.picked, 0, 'a fault stops the practice');
  settle(scene, on, 200);
  assert.ok(scene.picked > 0);
  assert.ok(scene.fill > 0, 'the tank fills');
  const picked = scene.picked;
  settle(scene, { ...on, running: false }, 30);
  assert.equal(scene.picked, picked);
  settle(scene, { ...on, epoch: on.epoch + 1, running: false }, 2);
  assert.equal(scene.picked, 0);
  assert.equal(scene.fill, 0);
  scene.dispose();
});

test('with reduced motion one practice pass jumps over the whole patch', () => {
  const scene = buildScene(THREE, { machine });
  const on = powered();
  scene.update(on, 1 / 30, { reduced: true });
  assert.ok(scene.picked < MARKERS.count / 2, 'a still tool only picks up what is under it');
  scene.update({ ...on, pass: 1 }, 1 / 30, { reduced: true });
  assert.ok(scene.picked >= MARKERS.count * 0.8, `picked ${scene.picked}`);
  scene.dispose();
});

test('highlighting glows the named parts on the right channel and ignores unknown ids', () => {
  const scene = buildScene(THREE, { machine });
  scene.highlight(['tool', 'warp-core'], 'fault');
  assert.deepEqual(scene.highlighted('fault'), ['tool']);
  const strength = (id) => {
    let value = 0;
    scene.parts.get(id).traverse((node) => {
      if (node.isMesh && node.material.emissiveIntensity > value) {
        value = node.material.emissiveIntensity;
      }
    });
    return value;
  };
  assert.ok(strength('tool') > 0);
  assert.equal(strength('hose'), 0);
  scene.highlight(['hose'], 'hover');
  assert.ok(strength('hose') > 0);
  scene.highlight([], 'fault');
  assert.equal(strength('tool'), 0);
  assert.throws(() => scene.highlight(['tool'], 'sparkle'), RangeError);
  scene.dispose();
});

test('the see-through shell keeps the material opacity it had and gives it back', () => {
  const scene = buildScene(THREE, { machine });
  const state = initialJunior429();
  scene.settle({ ...state, cutaway: true });
  const covers = [];
  scene.parts.get('cover').traverse((node) => node.isMesh && covers.push(node.material));
  assert.ok(covers.every((material) => material.transparent && material.opacity < 0.2));
  scene.settle({ ...state, cutaway: false });
  assert.ok(covers.every((material) => material.opacity === 1));
  scene.dispose();
});

test('dispose frees every geometry, material and texture the scene made, once', () => {
  const scene = buildScene(THREE, { machine });
  scene.settle({ ...powered(), airflow: true });
  const geometries = new Set();
  const materials = new Set();
  scene.root.traverse((node) => {
    if (node.geometry) {
      geometries.add(node.geometry);
    }
    [node.material].flat().filter(Boolean).forEach((material) => materials.add(material));
  });
  const calls = new Map();
  [...geometries, ...materials].forEach((item) => {
    const original = item.dispose.bind(item);
    item.dispose = () => {
      calls.set(item, (calls.get(item) ?? 0) + 1);
      original();
    };
  });
  assert.ok(geometries.size > 100 && materials.size > 40, 'a real model, not a stub');
  assert.ok(scene.tracker.counts().geometries >= geometries.size);
  scene.dispose();
  [...geometries, ...materials].forEach((item) => assert.equal(calls.get(item), 1, 'each freed exactly once'));
  const counts = scene.tracker.counts();
  assert.equal(counts.geometries + counts.materials + counts.textures + counts.objects, 0);
  scene.dispose();
});

// ---- the stage, with a fake renderer (no WebGL) ---------------------------------------------------------------------------
test('the stage runs in the shared studio and leaves nothing behind when the page is left', async () => {
  const host = dom.window.document.getElementById('host');
  const canvas = dom.window.document.createElement('canvas');
  host.append(canvas);
  const lifecycle = new Lifecycle();
  const renders = [];
  let disposed = 0;
  const renderer = {
    shadowMap: {}, render: () => renders.push(1), dispose: () => { disposed += 1; }, setPixelRatio() {}, setSize() {},
  };
  const stage = createStage({
    THREE, canvas, lifecycle, machine, createRenderer: () => renderer,
  });
  const state = powered();
  stage.setState(state);
  await new Promise((resolve) => { setTimeout(resolve, 80); });
  assert.ok(renders.length > 0, 'it drew a frame');
  stage.cameraAction('zoom-in');
  stage.cameraAction('focus', 'motor');
  assert.equal(stage.project('nothing'), null);
  assert.ok(stage.scene.parts.get('motor'));
  lifecycle.destroy();
  assert.equal(disposed, 1);
  assert.equal(lifecycle.listenerCount(), 0);
  assert.equal(stage.scene.tracker.counts().geometries, 0);
  canvas.remove();
});

// ---- the page, in jsdom with a fake stage -------------------------------------------------------------------------------------
const hosts = [];
afterEach(() => {
  while (hosts.length) {
    hosts.pop().destroy();
  }
});

function fakeStage() {
  const calls = { state: [], highlight: [], camera: [], config: null };
  let frame = null;
  const factory = async (config) => {
    calls.config = config;
    return {
      setState: (state) => calls.state.push(state),
      highlight: (ids, channel) => calls.highlight.push([ids, channel]),
      cameraAction: (name, id) => calls.camera.push([name, id]),
      project: () => ({ x: 40, y: 60 }),
      onFrame: (listener) => { frame = listener; return () => { frame = null; }; },
      setActive() {},
    };
  };
  return { calls, factory, frame: () => frame?.() };
}

async function mountPage(extra = {}) {
  const stage = fakeStage();
  const $host = dom.$('<div></div>').appendTo(dom.window.document.body);
  const page = new Junior429({
    machine, ctx: {}, guide: guideDto, narrator: { synth: null }, createStage: stage.factory, ...extra,
  });
  await page.mount($host);
  hosts.push({ destroy: () => { page.destroy(); $host.remove(); } });
  return { page, stage, $host };
}
const press = (key, target = dom.window.document.body, init = {}) => {
  const event = new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};
const click = ($node) => $node.trigger('click');

test('the page opens collapsed and simple: the model, Start the machine, View inside and the guide', async () => {
  const { page, stage } = await mountPage();
  assert.equal(page.shell.isOpen(), false);
  assert.equal(page.shell.$sheet.prop('hidden'), true);
  assert.equal(page.shell.$startButton.text(), 'Start the machine');
  assert.equal(page.$inside.text(), 'View inside');
  assert.ok(page.shell.$stage.find('canvas').length === 1);
  assert.ok(page.shell.$guide.find('[data-guide-command="start-machine"]').length === 1, 'the Machine Guide button');
  assert.ok(page.shell.$guide.find('[data-guide-command="start-page"]').length === 1);
  assert.ok(stage.calls.state.length > 0, 'the stage was given the state');
  // The "Operate" section is now the Start and Settings tiles over the stage (same controls, folded first).
  assert.equal(page.controls.sections.operate, null);
  assert.equal(page.shell.tiles.isExpanded('start'), false, 'the working steps start folded');
  assert.equal(page.shell.tiles.isExpanded('settings'), false);
  assert.deepEqual(page.shell.$root.find('.guide-tile').map((_i, node) => node.getAttribute('data-tile')).get(), ['inside', 'start', 'maintenance', 'settings']);
  assert.equal(page.shell.$root.find('.guide-tile[data-active="true"]').attr('data-tile'), 'inside');
  assert.equal(page.controls.sections.view.prop('open'), false);
  assert.equal(page.dock.$body.prop('hidden'), true, 'the layer dock is folded');
});

test('ArrowUp and ArrowDown open and close, Home assembles, End explodes, F opens Parts & controls', async () => {
  const { page } = await mountPage();
  press('ArrowUp');
  assert.equal(page.store.getState().opening, 10);
  press('ArrowUp');
  assert.equal(page.store.getState().opening, 20);
  press('ArrowDown');
  assert.equal(page.store.getState().opening, 10);
  press('End');
  assert.equal(page.store.getState().opening, 100);
  assert.equal(page.teardown.getOpening(), 100, 'the slider follows');
  assert.equal(page.$inside.text(), 'View outside');
  press('Home');
  assert.equal(page.store.getState().opening, 0);
  press('f');
  assert.equal(page.shell.isOpen(), true);
  press('F');
  assert.equal(page.shell.isOpen(), false);
});

test('ArrowUp on the focused model opens it once, and ArrowLeft stays with the camera', async () => {
  const { page } = await mountPage();
  const canvas = page.$canvas.get(0);
  const event = press('ArrowUp', canvas);
  assert.equal(page.store.getState().opening, 10, 'one step, not two');
  assert.equal(event.defaultPrevented, true);
  press('ArrowLeft', canvas);
  assert.equal(page.store.getState().opening, 10);
});

test('typing in a field does not trigger a shortcut', async () => {
  const { page, $host } = await mountPage();
  const input = dom.$('<input type="text">').appendTo($host).get(0);
  press('End', input);
  assert.equal(page.store.getState().opening, 0);
});

test('R only recentres the view: the part is deselected and the camera resets, but the machine keeps its state', async () => {
  const { page, stage } = await mountPage();
  page.start(true);
  press('End');
  const before = page.store.getState();
  press('r');
  const state = page.store.getState();
  assert.equal(state.opening, before.opening);
  assert.equal(state.running, before.running);
  assert.equal(state.connected, before.connected);
  assert.equal(state.selected, null);
  assert.ok(stage.calls.camera.some(([name]) => name === 'reset'));
});

test('Start the machine assembles, plugs in and switches on; Stop switches off; the status explains each step', async () => {
  const { page } = await mountPage();
  press('End');
  click(page.shell.$startButton);
  let state = page.store.getState();
  assert.equal(state.opening, 0);
  assert.equal(state.connected, true);
  assert.equal(state.running, true);
  assert.equal(page.shell.$startButton.text(), 'Stop the machine');
  assert.match(page.shell.$status.text(), /squeegee/i, 'the wet explanation');
  assert.equal(page.shell.$root.find('[data-role="status"]').text(), 'Running');
  click(page.shell.$startButton);
  state = page.store.getState();
  assert.equal(state.running, false);
  assert.equal(state.connected, true);
  assert.equal(page.shell.$startButton.text(), 'Start the machine');
});

test('the Power button on an unplugged machine says why it cannot start', async () => {
  const { page } = await mountPage();
  click(page.shell.$root.find('[data-act="power"]'));
  assert.equal(page.store.getState().running, false);
  assert.match(page.shell.$status.text(), /connect the plug/i);
});

test('changing wet or dry from the page isolates the machine and changes the parts and conditions on offer', async () => {
  const { page } = await mountPage();
  page.start(true);
  assert.equal(page.store.getState().running, true);
  assert.deepEqual(page.faultFinder.$select.find('option').toArray().map((node) => node.value), ['', 'clear', 'hose', 'full']);
  click(page.shell.$root.find('[data-act="pickup"][data-value="dry"]'));
  const state = page.store.getState();
  assert.equal(state.pickupMode, 'dry');
  assert.equal(state.running, false);
  assert.equal(state.connected, false);
  assert.deepEqual(page.faultFinder.$select.find('option').toArray().map((node) => node.value), ['', 'clear', 'hose', 'filter']);
  assert.match(page.panel.$list.text(), /Combination floor tool/);
  assert.equal(page.shell.$root.find('[data-role="floor"]').prop('hidden'), false);
  assert.equal(page.shell.$root.find('[data-act="pickup"][data-value="dry"]').attr('aria-pressed'), 'true');
});

test('the fault finder highlights the parts the condition names, and clearing removes the glow', async () => {
  const { page, stage } = await mountPage();
  page.faultFinder.$select.val('hose').trigger('change');
  assert.equal(page.store.getState().fault, 'hose');
  const last = (channel) => stage.calls.highlight.filter(([, name]) => name === channel).at(-1)[0];
  assert.deepEqual(last('fault'), ['tool', 'wand', 'hose', 'inlet']);
  assert.ok(page.panel.$list.find('.is-related').length === 4, 'the parts list marks them too');
  assert.match(page.faultFinder.$card.text(), /Cause/);
  page.faultFinder.$select.val('full').trigger('change');
  assert.deepEqual(last('fault'), ['float', 'tank', 'inlet']);
  page.faultFinder.$card.find('[data-clear]').trigger('click');
  assert.deepEqual(last('fault'), []);
  assert.equal(page.store.getState().fault, null);
});

test('choosing a part in the list selects it, opens the machine to it, flies the camera there and shows a note', async () => {
  const { page, stage } = await mountPage();
  page.shell.openPanels();
  click(page.panel.$list.find('[data-part="motor"]'));
  const state = page.store.getState();
  assert.equal(state.selected, 'motor');
  assert.ok(state.opening >= 70);
  assert.deepEqual(stage.calls.highlight.filter(([, channel]) => channel === 'selected').at(-1), [['motor'], 'selected']);
  assert.deepEqual(stage.calls.camera.at(-1), ['focus', 'motor']);
  assert.deepEqual(page.notes.keys(), ['motor']);
  assert.match(page.panel.$detail.text(), /Two bypass motors/);
  click(page.panel.$list.find('[data-part="overview"]'));
  assert.equal(page.store.getState().selected, null);
  assert.deepEqual(page.notes.keys(), []);
});

test('pointing at the model hovers a part and clicking it selects it, using the stage callbacks', async () => {
  const { page, stage } = await mountPage();
  stage.calls.config.onHover('tank', { point: { x: 20, y: 30 } });
  assert.equal(page.store.getState().hovered, 'tank');
  assert.equal(page.$hover.prop('hidden'), false);
  assert.equal(page.$hover.find('[data-role="name"]').text(), 'Collection tank');
  stage.calls.config.onHover(null, null);
  assert.equal(page.$hover.prop('hidden'), true);
  stage.calls.config.onSelect('hose');
  assert.equal(page.store.getState().selected, 'hose');
  assert.equal(stage.calls.camera.filter(([name]) => name === 'focus').length, 0, 'a click on the model does not move the camera');
  stage.calls.config.onPickup(7);
  assert.equal(page.store.getState().picked, 7);
  stage.calls.config.onPickup(9999);
  assert.equal(page.store.getState().picked, 7, 'a wrong count is refused');
});

test('the teardown slider and the layer dock change the state and follow it', async () => {
  const { page } = await mountPage();
  page.teardown.change(70);
  assert.equal(page.store.getState().opening, 70);
  page.dock.toggleLayer(0);
  assert.deepEqual(page.store.getState().hiddenLayers, [0]);
  assert.equal(page.dock.$inside.text(), 'Hide inside');
  press('Home');
  assert.equal(page.teardown.getOpening(), 0);
});

test('view buttons: part names, airflow, see-through and camera actions', async () => {
  const { page, stage } = await mountPage();
  const act = (name) => click(page.controls.$root.find(`[data-act="${name}"]`));   // the View section of Parts & controls
  act('labels');
  assert.equal(page.store.getState().labels, true);
  assert.equal(page.shell.$stage.find('.j429-labels').prop('hidden'), false);
  assert.ok(page.shell.$stage.find('.j429-label').length === 18);
  act('airflow');
  act('cutaway');
  assert.equal(page.store.getState().airflow, true);
  assert.equal(page.store.getState().cutaway, true);
  assert.equal(page.controls.$root.find('[data-act="cutaway"]').text(), 'Close the shell');
  act('zoom-in');
  act('floor-view');
  click(page.$camera.find('[data-act="camera-reset"]'));
  assert.deepEqual(stage.calls.camera.map(([name]) => name), ['zoom-in', 'floor', 'reset']);
});

test('One pass is refused with a reason until the machine runs, then asks the stage for the floor view', async () => {
  const { page, stage } = await mountPage();
  click(page.shell.$root.find('[data-act="pass"]'));
  assert.equal(page.store.getState().pass, 0);
  assert.match(page.shell.$status.text(), /switch on/i);
  page.start(true);
  click(page.shell.$root.find('[data-act="pass"]'));
  assert.equal(page.store.getState().pass, 1);
  assert.ok(stage.calls.camera.some(([name]) => name === 'floor'));
});

test('Facts and sources opens a dialog with the supplier values and closes with the page', async () => {
  const { page, $host } = await mountPage();
  click(page.shell.$root.find('[data-act="facts"]'));
  const dialog = dom.window.document.querySelector('[role="dialog"]');
  assert.ok(dialog);
  assert.match(dialog.textContent, /62 L/);
  assert.match(dialog.textContent, /technical sheet/);
  assert.ok(dialog.querySelector('a[rel~="noopener"]'));
  page.destroy();
  assert.equal(dom.window.document.querySelector('[role="dialog"]'), null);
  $host.remove();
  hosts.length = 0;
});

test('the guide steps do what they say: view inside, point, view outside, connect, run, see, isolate', async () => {
  const { page } = await mountPage();
  const state = () => page.store.getState();
  page.guideStart('machine');
  page.guideStep('inside');
  assert.equal(state().opening, 100);
  page.guideStep('point');
  assert.equal(state().selected, 'cover');
  page.guideStep('outside');
  assert.equal(state().opening, 0);
  assert.equal(state().selected, null);
  page.guideStep('connect');
  assert.equal(state().connected, true);
  assert.equal(state().running, false);
  page.guideStep('run');
  assert.equal(state().running, true);
  assert.equal(state().cutaway, true);
  page.guideStep('see');
  assert.equal(state().cutaway, false);
  assert.equal(state().running, true);
  page.guideStep('isolate');
  assert.equal(state().running, false);
  assert.equal(state().connected, false);
  page.guideEnd({ completed: true, interacted: false });
  assert.equal(state().guide, null);
});

test('a guide that the learner did not touch puts the page back isolated; one they touched stays as it is', async () => {
  const { page } = await mountPage();
  press('End');
  page.guideStart('guide');
  assert.equal(page.store.getState().opening, 0, 'the guide starts from the assembled machine');
  page.guideStep('run');
  page.guideEnd({ completed: true, interacted: false });
  let state = page.store.getState();
  assert.equal(state.opening, 100);
  assert.equal(state.running, false);
  assert.equal(state.connected, false);
  page.guideStart('guide');
  page.guideStep('run');
  page.guideEnd({ completed: false, interacted: true });
  state = page.store.getState();
  assert.equal(state.running, true, 'the learner took over');
});

test('the Machine Guide button starts the guide from the toolbar', async () => {
  const { page } = await mountPage();
  click(page.shell.$guide.find('[data-guide-command="start-machine"]'));
  assert.equal(page.guide.tour.active, true);
  assert.equal(page.store.getState().guide, 'machine');
  page.guide.stopGuide();
  assert.equal(page.store.getState().guide, null);
  dom.window.document.querySelectorAll('.guide-spotlight').forEach((node) => node.remove());
});

test('if the 3D view cannot start, the page still works and says so', async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    const { page } = await mountPage({ createStage: async () => { throw new Error('no GPU'); } });
    assert.match(page.$loading.text(), /could not start/i);
    page.shell.openPanels();
    click(page.panel.$list.find('[data-part="tool"]'));
    assert.equal(page.store.getState().selected, 'tool');
    click(page.shell.$startButton);
    assert.equal(page.store.getState().running, true);
  } finally {
    console.warn = warn;
  }
});

test('leaving the page leaves no listener, timer or element behind', async () => {
  const $host = dom.$('<div></div>').appendTo(dom.window.document.body);
  const stage = fakeStage();
  const page = new Junior429({
    machine, ctx: {}, guide: guideDto, narrator: { synth: null }, createStage: stage.factory,
  });
  await page.mount($host);
  page.shell.openPanels();
  click(page.panel.$list.find('[data-part="motor"]'));
  page.stage.onFrame(() => {});
  click(page.shell.$root.find('[data-act="facts"]'));
  assert.ok(page.lifecycle.listenerCount() > 20);
  page.destroy();
  assert.equal(page.lifecycle.listenerCount(), 0);
  assert.equal(page.store.listenerCount(), 0);
  assert.equal($host.children().length, 0);
  assert.equal(dom.window.document.querySelector('[role="dialog"]'), null);
  assert.equal(dom.window.document.querySelector('.guide-toolbar'), null);
  assert.equal(page.notes.keys().length, 0);
  $host.remove();
});

test('the page gives the stage everything it needs to build the model', async () => {
  const { stage } = await mountPage();
  const { config } = stage.calls;
  assert.equal(config.machine.id, 'junior-429');
  assert.ok(config.canvas instanceof dom.window.HTMLCanvasElement);
  ['onHover', 'onSelect', 'onPickup', 'onContextLost'].forEach((name) => assert.equal(typeof config[name], 'function', name));
  assert.equal(config.lifecycle.destroyed, false);
});

test('shortcuts work straight after arriving, when focus is on the page heading or main', async () => {
  const { page } = await mountPage();
  const heading = dom.$('<h1 tabindex="-1">Junior 429</h1>').appendTo(dom.window.document.body).get(0);
  const main = dom.$('<main tabindex="-1"></main>').appendTo(dom.window.document.body).get(0);
  press('End', heading);
  assert.equal(page.store.getState().opening, 100);
  press('Home', main);
  assert.equal(page.store.getState().opening, 0);
  const other = dom.$('<button>Elsewhere</button>').appendTo(dom.window.document.body).get(0);
  press('End', other);
  assert.equal(page.store.getState().opening, 0, 'other page controls keep their keys');
});

test('a message must be text: other values are refused and the old message stays', () => {
  const state = initialJunior429();
  for (const text of [42, null, undefined, {}, ['hi']]) {
    assert.match(refused(state, { type: 'message/set', text }), /must be text/i);
  }
  assert.equal(reduceJunior429(state, { type: 'message/set', text: 'Hello' }).message, 'Hello');
});
