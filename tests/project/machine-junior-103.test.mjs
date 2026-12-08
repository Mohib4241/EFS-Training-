import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createDom, MACHINE_DATA } from './helpers/dom.mjs';
import Store, { reject } from '../../Custom-Script/Components/Shared/Store.js';
import ResourceTracker from '../../Custom-Script/Components/Shared/ResourceTracker.js';
import { assertMachine } from '../../Custom-Script/Services/Contracts.js';
import Junior103 from '../../Custom-Script/Components/Junior103/Junior103.js';
import { buildScene } from '../../Custom-Script/Components/Junior103/Junior103Scene.js';
import { roundedBoxGeometry } from '../../Custom-Script/Components/Junior103/Junior103Kit.js';
import { layoutLabels } from '../../Custom-Script/Components/Junior103/Junior103Labels.js';
import { collectDust, createDust } from '../../Custom-Script/Components/Junior103/Junior103Cleaning.js';
import {
  canPick, collected, condition, createInitialState, isCutaway, powerStatus, reduceJunior103,
} from '../../Custom-Script/Components/Junior103/Junior103State.js';
import { FAULT_IDS, OPERATOR_CHECKS, PART_IDS, partLayer } from '../../Custom-Script/Components/Junior103/Junior103Config.js';

const machine = assertMachine(JSON.parse(readFileSync(new URL('Machines/junior-103.json', MACHINE_DATA), 'utf8')));
const guide = JSON.parse(readFileSync(new URL('Guide/junior-103.json', MACHINE_DATA), 'utf8'));
const dtoParts = machine.parts.filter((part) => part.id !== 'overview').map((part) => part.id);

let dom;
before(() => { dom = createDom('<!doctype html><body><div id="host"></div></body>'); });
after(() => dom.close());

// ---- state: the rules the learner meets ------------------------------------------------------------------------------------
const run = (state, ...actions) => actions.reduce((current, action) => {
  const next = reduceJunior103(current, action);
  assert.ok(next && !next.reason, `${action.type} was refused: ${next?.reason}`);
  return next;
}, state);
const refused = (state, action) => {
  const next = reduceJunior103(state, action);
  assert.ok(next?.reason, `${action.type} should be refused`);
  return next.reason;
};
const powered = () => run(createInitialState(), { type: 'plug/set', on: true }, { type: 'power/set', on: true });

test('the machine starts assembled, switched off and unplugged', () => {
  const state = createInitialState();
  assert.equal(state.opening, 0);
  assert.equal(state.connected, false);
  assert.equal(state.running, false);
  assert.equal(powerStatus(state), 'Unplugged');
  assert.equal(state.selected, null);
  assert.deepEqual(state.hiddenLayers, []);
});

test('connecting the plug leaves the motor off; only the switch starts it', () => {
  const plugged = run(createInitialState(), { type: 'plug/set', on: true });
  assert.equal(plugged.connected, true);
  assert.equal(plugged.running, false);
  assert.equal(powerStatus(plugged), 'Connected · off');
  const on = run(plugged, { type: 'power/set', on: true });
  assert.equal(on.running, true);
  assert.equal(powerStatus(on), 'Running');
});

test('the switch does nothing without the plug in, and nothing when the machine is not fully assembled', () => {
  const state = createInitialState();
  assert.match(refused(state, { type: 'power/set', on: true }), /connect the plug/i);
  const opened = run(createInitialState(), { type: 'opening/set', value: 35 });
  assert.match(refused(opened, { type: 'plug/set', on: true }), /assemble/i);
  const halfway = { ...run(createInitialState(), { type: 'plug/set', on: true }), opening: 1 };
  assert.match(refused(halfway, { type: 'power/set', on: true }), /assemble/i);
});

test('switching on starts the floor tool and makes the shell see-through so the motor can be watched', () => {
  const state = powered();
  assert.equal(state.stroke, true);
  assert.equal(isCutaway(state), true);
  assert.equal(run(state, { type: 'layers/set', hidden: [] }).running, true, 'closing the shell does not stop the machine');
});

test('opening a powered machine switches it off, unplugs it and stops the air and the tool', () => {
  const state = run(powered(), { type: 'airflow/set', on: true }, { type: 'opening/set', value: 1 });
  assert.equal(state.running, false);
  assert.equal(state.connected, false);
  assert.equal(state.stroke, false);
  assert.equal(state.airflow, false);
  assert.match(state.notice, /isolated/i);
  assert.equal(run(state, { type: 'opening/set', value: 0 }).opening, 0);
});

test('unplugging stops the motor; switching off keeps the plug in', () => {
  assert.equal(run(powered(), { type: 'plug/set', on: false }).running, false);
  const off = run(powered(), { type: 'power/set', on: false });
  assert.equal(off.running, false);
  assert.equal(off.connected, true);
});

test('bad input is refused and changes nothing', () => {
  const store = new Store(reduceJunior103, createInitialState);
  const before = store.getState();
  const bad = [
    { type: 'opening/set', value: Number.NaN }, { type: 'opening/set', value: Infinity }, { type: 'opening/set', value: -1 },
    { type: 'opening/set', value: 100.5 }, { type: 'opening/set', value: '50' }, { type: 'opening/set' },
    { type: 'part/select', id: 'rotor' }, { type: 'part/select', id: undefined }, { type: 'part/select', id: 7 },
    { type: 'fault/set', id: 'leak' }, { type: 'fault/set', id: undefined },
    { type: 'layers/set', hidden: [4] }, { type: 'layers/set', hidden: [-1] }, { type: 'layers/set', hidden: [1.5] }, { type: 'layers/set', hidden: 'all' }, { type: 'layers/set', hidden: ['0'] },
    { type: 'plug/set', on: 'yes' }, { type: 'power/set', on: 1 }, { type: 'stroke/set' }, { type: 'airflow/set', on: null }, { type: 'labels/set', on: 'x' },
    { type: 'floor/set', mode: 'wet' }, { type: 'guide/set', kind: 'tour' },
    { type: 'check/set', index: 6, checked: true }, { type: 'check/set', index: -1, checked: true }, { type: 'check/set', index: 0, checked: 'y' },
    { type: 'pickup/sweep', x: Number.NaN, z: 1 }, { type: 'pickup/sweep', x: 1, z: 1, width: 0 },
    { type: 'nonsense' }, { type: undefined },
  ];
  bad.forEach((action) => {
    const result = store.dispatch(action);
    assert.equal(result.ok, false, JSON.stringify(action));
    assert.equal(store.getState(), before);
  });
  assert.equal(store.dispatch(null).ok, false);
});

test('a refused action leaves a running machine exactly as it was', () => {
  const state = powered();
  assert.notEqual(reduceJunior103(state, { type: 'opening/set', value: 400 }).reason, undefined);
  assert.equal(reduceJunior103(state, { type: 'plug/set', on: true }), state, 'asking for what is already true changes nothing');
});

test('every real part can be selected; the whole machine is selected with null or overview', () => {
  PART_IDS.forEach((id) => assert.equal(run(createInitialState(), { type: 'part/select', id }).selected, id));
  assert.equal(run(createInitialState(), { type: 'part/select', id: 'motor' }, { type: 'part/select', id: 'overview' }).selected, null);
  assert.deepEqual([...PART_IDS].sort(), [...dtoParts].sort(), 'the config lists exactly the parts of the machine data');
});

test('hiding layers keeps a sorted, unique list', () => {
  assert.deepEqual(run(createInitialState(), { type: 'layers/set', hidden: [2, 0, 2] }).hiddenLayers, [0, 2]);
});

test('choosing an air-path condition assembles the machine and shows the air; clearing it keeps the air on', () => {
  const opened = run(createInitialState(), { type: 'opening/set', value: 100 });
  const state = run(opened, { type: 'fault/set', id: 'hose' });
  assert.equal(state.opening, 0);
  assert.equal(state.airflow, true);
  assert.equal(condition(state), 'hose');
  assert.equal(condition(run(state, { type: 'fault/set', id: null })), 'clear');
  assert.deepEqual(FAULT_IDS, machine.faults.map((fault) => fault.id));
});

test('the air cannot be shown, or the tool moved, while the machine is open', () => {
  const opened = run(createInitialState(), { type: 'opening/set', value: 50 });
  assert.match(refused(opened, { type: 'airflow/set', on: true }), /assemble/i);
  assert.match(refused(opened, { type: 'stroke/set', on: true }), /assemble/i);
});

test('the operator checks must be done in order; unticking one clears the ones after it', () => {
  assert.match(refused(createInitialState(), { type: 'check/set', index: 2, checked: true }), new RegExp(OPERATOR_CHECKS[0].name));
  let state = run(createInitialState(), { type: 'check/set', index: 0, checked: true }, { type: 'check/set', index: 1, checked: true }, { type: 'check/set', index: 2, checked: true });
  assert.equal(state.checks, 3);
  state = run(state, { type: 'check/set', index: 1, checked: false });
  assert.equal(state.checks, 1);
});

test('dust is picked up only by an assembled, powered machine with a clear air path', () => {
  const sweep = { type: 'pickup/sweep', x: 1.28, z: 1.5, width: 0.65, depth: 1.4 };
  assert.match(refused(createInitialState(), sweep), /powered/i);
  const state = powered();
  assert.equal(canPick(state), true);
  const swept = run(state, sweep);
  assert.ok(collected(swept) > 0);
  assert.equal(reduceJunior103(swept, sweep), swept, 'nothing new under the tool changes nothing');
  const blocked = run(state, { type: 'fault/set', id: 'filter' });
  assert.equal(canPick(blocked), false);
  assert.match(refused(blocked, sweep), /powered/i);
  assert.equal(collected(run(swept, { type: 'pickup/reset' })), 0);
});

test('a pickup pass asks for a powered machine and a clear air path', () => {
  assert.match(refused(createInitialState(), { type: 'pass/start' }), /switch on/i);
  assert.match(refused(run(powered(), { type: 'fault/set', id: 'hose' }), { type: 'pass/start' }), /clear air path/i);
  const state = run(powered(), { type: 'pass/start' });
  assert.equal(state.passes, 1);
  assert.equal(state.stroke, false);
});

test('changing the floor lays fresh dust', () => {
  const swept = run(powered(), { type: 'pickup/sweep', x: 1.28, z: 1.5, width: 0.65, depth: 1.4 });
  const soft = run(swept, { type: 'floor/set', mode: 'soft' });
  assert.equal(soft.floor, 'soft');
  assert.equal(collected(soft), 0);
});

test('reset puts everything back: assembled, off, unplugged, nothing selected', () => {
  const messy = run(powered(), { type: 'part/select', id: 'motor' }, { type: 'labels/set', on: true }, { type: 'fault/set', id: 'filter' }, { type: 'check/set', index: 0, checked: true });
  const state = run(messy, { type: 'reset' });
  const initial = createInitialState();
  ['selected', 'opening', 'hiddenLayers', 'fault', 'connected', 'running', 'stroke', 'airflow', 'labels', 'checks', 'floor'].forEach((key) => assert.deepEqual(state[key], initial[key], key));
  assert.match(state.notice, /reset/i);
});

test('dust helpers refuse bad input instead of guessing', () => {
  assert.throws(() => collectDust('x', { x: 1, z: 1 }), TypeError);
  assert.throws(() => collectDust(createDust(), { x: Number.NaN, z: 1 }), RangeError);
  assert.throws(() => collectDust(createDust(), { x: 1, z: 1, width: -1 }), RangeError);
  const dust = createDust();
  assert.equal(collectDust(dust, { x: 1, z: 1, active: false }), dust, 'inactive tool collects nothing');
  assert.ok(reject('x').reason);
});

// ---- the 3D model, built with real three and no WebGL -----------------------------------------------------------------------
const meshesOf = (group) => { const list = []; group.traverse((node) => { if (node.isMesh) { list.push(node); } }); return list; };
const frames = (scene, state, seconds, options = {}) => {
  for (let t = 0; t < seconds; t += 1 / 60) { scene.update(state, 1 / 60, options); }
};
const spinnerOf = (scene, id) => scene.parts.get(id).children.find((child) => child.isGroup);

test('every part in the machine data has a real, selectable 3D object', () => {
  const scene = buildScene(THREE, { machine });
  dtoParts.forEach((id) => {
    const group = scene.parts.get(id);
    assert.ok(group, `no 3D object for ${id}`);
    assert.ok(meshesOf(group).length > 0, `${id} has no meshes`);
    meshesOf(group).forEach((mesh) => assert.equal(mesh.userData.part, id, `a mesh of ${id} is not labelled with its part`));
    assert.equal(group.userData.layer, partLayer(id));
  });
  assert.equal(scene.parts.size, dtoParts.length);
  scene.dispose();
});

test('the parts do not share one material, so lighting one part never lights another', () => {
  const scene = buildScene(THREE, { machine });
  const owner = new Map();
  scene.parts.forEach((group, id) => meshesOf(group).forEach((mesh) => {
    const seen = owner.get(mesh.material);
    assert.ok(!seen || seen === id, `${id} shares a material with ${seen}`);
    owner.set(mesh.material, id);
  }));
  scene.dispose();
});

test('a rounded box is the size it says', () => {
  const geometry = roundedBoxGeometry(THREE, 0.65, 0.15, 0.28, 0.055);
  geometry.computeBoundingBox();
  const size = geometry.boundingBox.getSize(new THREE.Vector3());
  assert.ok(Math.abs(size.x - 0.65) < 0.01 && Math.abs(size.y - 0.15) < 0.01 && Math.abs(size.z - 0.28) < 0.01, `got ${size.toArray()}`);
});

test('the machine opens in stages: the shell first, the innermost parts last, and closing puts everything back', () => {
  const scene = buildScene(THREE, { machine });
  const lift = (id) => scene.parts.get(id).position.y - scene.parts.get(id).userData.base.y;
  const state = { ...createInitialState(), opening: 35 };
  frames(scene, state, 4);
  assert.ok(lift('cover') > 1.9, 'the cover is fully lifted at Head open');
  assert.ok(lift('motor') < 0.01, 'the motor has not moved yet at Head open');
  frames(scene, { ...state, opening: 100 }, 5);
  assert.ok(lift('motor') > 1.5 && lift('fan') > 1.2, 'the motor and fan come out when exploded');
  frames(scene, { ...state, opening: 0 }, 6);
  scene.parts.forEach((group) => assert.ok(group.position.distanceTo(group.userData.base) < 0.01 || group.userData.part === 'plug', `${group.userData.part} came back`));
  scene.dispose();
});

test('setOpening jumps straight to a stage', () => {
  const scene = buildScene(THREE, { machine });
  scene.setOpening(100);
  assert.ok(scene.parts.get('cover').position.y > 3.5);
  scene.setOpening(Number.NaN);
  assert.ok(scene.parts.get('cover').position.y > 3.5, 'a broken number is ignored');
  scene.dispose();
});

test('the plug glides into the socket and the cable follows it', () => {
  const scene = buildScene(THREE, { machine });
  const cable = meshesOf(scene.parts.get('cable'))[0];
  const reach = () => { cable.geometry.computeBoundingBox(); return cable.geometry.boundingBox.min.x; };
  const plug = scene.parts.get('plug');
  frames(scene, createInitialState(), 1, { reduced: true });
  const outReach = reach();
  const outPosition = plug.position.clone();
  frames(scene, { ...createInitialState(), connected: true }, 2);
  assert.ok(plug.position.distanceTo(outPosition) > 0.6, 'the plug moved to the wall');
  assert.ok(Math.abs(plug.position.x + 2.15) < 0.01 && Math.abs(plug.position.y - 0.76) < 0.01 && Math.abs(plug.position.z + 0.33) < 0.01, 'the plug sits in the socket');
  assert.ok(reach() < outReach - 0.1, 'the cable end moved with the plug');
  scene.dispose();
});

test('the cable rises with the motor head when the machine opens', () => {
  const scene = buildScene(THREE, { machine });
  const cable = meshesOf(scene.parts.get('cable'))[0];
  const top = () => { cable.geometry.computeBoundingBox(); return cable.geometry.boundingBox.max.y; };
  frames(scene, createInitialState(), 1, { reduced: true });
  const closed = top();
  frames(scene, { ...createInitialState(), opening: 100 }, 5, { reduced: true });
  assert.ok(top() > closed + 1.5);
  scene.dispose();
});

test('motor and fan turn while running, and stand still under reduced motion', () => {
  const scene = buildScene(THREE, { machine });
  const rotor = spinnerOf(scene, 'motor');
  const blades = spinnerOf(scene, 'fan');
  frames(scene, createInitialState(), 1);
  assert.equal(rotor.rotation.y, 0, 'switched off: no rotation');
  frames(scene, powered(), 1);
  assert.ok(rotor.rotation.y > 1 && blades.rotation.y > rotor.rotation.y, 'the fan turns faster than the motor shaft');
  const stopped = rotor.rotation.y;
  frames(scene, powered(), 1, { reduced: true });
  assert.equal(rotor.rotation.y, stopped, 'reduced motion: no spinning');
  scene.dispose();
});

test('"Show inside" makes the shell see-through, and hiding a layer hides its parts', () => {
  const scene = buildScene(THREE, { machine });
  const opacity = (id) => meshesOf(scene.parts.get(id))[0].material.opacity;
  assert.equal(opacity('cover'), 1);
  scene.update({ ...createInitialState(), hiddenLayers: [0] }, 0.016);
  assert.ok(opacity('cover') < 0.1 && opacity('tank') < 0.1, 'shell and tank are see-through');
  assert.equal(scene.parts.get('motor').visible, true);
  scene.update({ ...createInitialState(), hiddenLayers: [2] }, 0.016);
  assert.equal(opacity('cover'), 1, 'see-through is switched off again');
  assert.equal(scene.parts.get('motor').visible, false);
  assert.equal(scene.parts.get('fan').visible, false);
  assert.equal(scene.parts.get('cover').visible, true);
  scene.dispose();
});

test('the air path shows three different conditions: clear, hose restriction and loaded filter', () => {
  const scene = buildScene(THREE, { machine });
  const dots = scene.root.getObjectByName('airflow').children.filter((node) => node.isMesh && node.geometry.type === 'SphereGeometry');
  const marker = scene.root.getObjectByName('restriction');
  const cloth = meshesOf(scene.parts.get('filter'))[0];
  const base = { ...powered(), airflow: true };
  const show = (fault) => { frames(scene, { ...base, fault }, 1); return dots.filter((dot) => dot.visible).length; };
  const clear = show(null);
  assert.equal(clear, dots.length, 'clear path: air everywhere');
  assert.equal(marker.visible, false);
  const hose = show('hose');
  assert.ok(hose < clear, 'a hose restriction thins the air that reaches the collector');
  assert.equal(marker.visible, true, 'the restriction is marked');
  const filter = show('filter');
  assert.ok(filter < clear, 'a loaded filter thins the air after it');
  assert.equal(marker.visible, false);
  assert.notEqual(cloth.material.color.getHexString(), 'ffffff', 'the loaded filter looks dusty');
  show(null);
  assert.equal(cloth.material.color.getHexString(), 'ffffff');
  assert.equal(scene.root.getObjectByName('airflow').visible, true);
  scene.update({ ...base, airflow: false }, 0.016);
  assert.equal(scene.root.getObjectByName('airflow').visible, false, 'airflow can be switched off');
  scene.dispose();
});

test('dots hold still under reduced motion but the path is still drawn', () => {
  const scene = buildScene(THREE, { machine });
  const dots = scene.root.getObjectByName('airflow').children.filter((node) => node.isMesh && node.geometry.type === 'SphereGeometry');
  const state = { ...powered(), airflow: true };
  frames(scene, state, 0.2, { reduced: true });
  const first = dots.map((dot) => dot.position.toArray().join());
  frames(scene, state, 1, { reduced: true });
  assert.deepEqual(dots.map((dot) => dot.position.toArray().join()), first);
  assert.ok(dots.every((dot) => dot.visible));
  scene.dispose();
});

test('the floor tool sweeps the dust and the scene asks the rules to collect it; the bag fills', () => {
  const scene = buildScene(THREE, { machine });
  let state = powered();
  const bag = meshesOf(scene.parts.get('collector')).find((mesh) => mesh.geometry.type === 'ConeGeometry');
  assert.equal(bag.visible, false);
  for (let t = 0; t < 4; t += 1 / 60) {
    scene.update(state, 1 / 60);
    const sweep = scene.takeSweep();
    if (sweep) {
      const next = reduceJunior103(state, { type: 'pickup/sweep', ...sweep });
      if (!next.reason) { state = next; }
    }
  }
  assert.ok(collected(state) > 5, `picked ${collected(state)}`);
  scene.update(state, 1 / 60);
  assert.equal(bag.visible, true);
  assert.equal(scene.root.getObjectByName('dust-0').visible, state.dust[0].collected === false);
  scene.takeSweep();
  const paused = collected(state);
  scene.update({ ...state, stroke: false, running: false }, 1 / 60);
  assert.equal(scene.takeSweep(), null, 'a switched-off machine sweeps nothing');
  assert.equal(collected(state), paused);
  scene.dispose();
});

test('a single practice pass covers the floor, also under reduced motion', () => {
  const scene = buildScene(THREE, { machine });
  let state = run(powered(), { type: 'pass/start' });
  scene.update(state, 0.016, { reduced: true });
  const sweep = scene.takeSweep();
  assert.ok(sweep && sweep.depth >= 1.4);
  state = run(state, { type: 'pickup/sweep', ...sweep });
  assert.ok(collected(state) >= 35);
  scene.dispose();
});

test('highlighting names the parts of a condition and nothing else', () => {
  const scene = buildScene(THREE, { machine });
  const fault = machine.faults.find((item) => item.id === 'filter');
  scene.highlight(fault.parts);
  scene.update(createInitialState(), 0.016);
  scene.parts.forEach((group, id) => {
    const glow = meshesOf(group).some((mesh) => mesh.material.emissiveIntensity > 0);
    assert.equal(glow, fault.parts.includes(id), `${id}`);
  });
  assert.deepEqual(scene.highlighted, fault.parts);
  scene.highlight([]);
  scene.update(createInitialState(), 0.016);
  assert.ok([...scene.parts.values()].every((group) => meshesOf(group).every((mesh) => mesh.material.emissiveIntensity === 0)));
  scene.highlight(['motor', 'nonsense']);
  assert.deepEqual(scene.highlighted, ['motor'], 'unknown ids are ignored');
  scene.dispose();
});

test('a selected or hovered part glows; labels know where each part is', () => {
  const scene = buildScene(THREE, { machine });
  scene.setHover('tool');
  scene.setSelected('cover');
  scene.update(createInitialState(), 0.016);
  assert.ok(meshesOf(scene.parts.get('tool'))[0].material.emissiveIntensity > 0);
  assert.ok(meshesOf(scene.parts.get('cover'))[0].material.emissiveIntensity > 0);
  assert.equal(meshesOf(scene.parts.get('base'))[0].material.emissiveIntensity, 0);
  const point = scene.labelPoint('motor');
  assert.ok(point && Number.isFinite(point.y));
  scene.update({ ...createInitialState(), hiddenLayers: [2] }, 0.016);
  assert.equal(scene.labelPoint('motor'), null, 'a hidden part has no label');
  assert.equal(scene.focusPoint('nonsense'), null);
  assert.ok(scene.focusPoint('motor', 100).point[1] > scene.focusPoint('motor', 0).point[1]);
  scene.dispose();
});

test('dispose frees every geometry, material and texture exactly once', () => {
  const tracker = new ResourceTracker();
  const scene = buildScene(THREE, { machine, tracker });
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  scene.root.traverse((node) => {
    if (node.geometry) { geometries.add(node.geometry); }
    [node.material].flat().filter(Boolean).forEach((material) => {
      materials.add(material);
      Object.values(material).filter((value) => value?.isTexture).forEach((texture) => textures.add(texture));
    });
  });
  assert.ok(geometries.size > 50 && materials.size > 50 && textures.size >= 2);
  const calls = new Map();
  [...geometries, ...materials, ...textures].forEach((resource) => {
    const original = resource.dispose.bind(resource);
    resource.dispose = () => { calls.set(resource, (calls.get(resource) ?? 0) + 1); original(); };
  });
  scene.dispose();
  scene.dispose();
  [...geometries, ...materials, ...textures].forEach((resource) => assert.equal(calls.get(resource), 1, 'each resource is freed once'));
  assert.deepEqual({ ...tracker.counts(), disposed: 0 }, { geometries: 0, materials: 0, textures: 0, objects: 0, disposables: 0, disposed: 0 });
  assert.equal(scene.root.parent, null);
});

test('labels never overlap and stay inside the view', () => {
  const items = Array.from({ length: 6 }, (_unused, index) => ({ id: `p${index}`, name: 'Retaining clips', x: 300 + (index % 3) * 4, y: 120 + index }));
  const placed = layoutLabels(items, { width: 400, height: 300 });
  assert.equal(placed.length, 6);
  placed.forEach((a, i) => {
    assert.ok(a.left >= 0 && a.left + a.width <= 400 && a.top >= 0 && a.top + 24 <= 300);
    placed.slice(i + 1).forEach((b) => assert.ok(a.top + 24 <= b.top || b.top + 24 <= a.top || a.left + a.width <= b.left || b.left + b.width <= a.left, 'overlap'));
  });
  assert.deepEqual(layoutLabels(items, { width: 0, height: 0 }), []);
});

// ---- the page, mounted in jsdom with a fake renderer ------------------------------------------------------------------------
const fakeRenderer = () => ({
  renders: 0, disposed: 0, render() { this.renders += 1; }, dispose() { this.disposed += 1; }, setPixelRatio() {}, setSize() {}, shadowMap: { enabled: false }, forceContextLoss() {},
});
const key = (target, name, init = {}) => {
  const event = new dom.window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};
const settle = (ms = 60) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function mountPage(options = {}) {
  dom.$('body').empty().append('<div id="host"></div>');
  const renderer = fakeRenderer();
  const page = new Junior103({ machine, ctx: {}, guide, createRenderer: () => renderer, ...options });
  await page.mount(dom.$('#host'));
  return { page, renderer, $: dom.$ };
}

test('the page opens collapsed with the machine, the Start button and the guide', async () => {
  const { page, $ } = await mountPage();
  assert.equal(page.shell.isOpen(), false);
  assert.equal(page.shell.$sheet.prop('hidden'), true);
  assert.equal($('.j103-canvas').length, 1);
  assert.equal(page.shell.$startButton.text(), 'Start the machine');
  // The step-by-step controls used to be a folded panel under the stage; they now open inside the Start tile (same intent: folded first).
  assert.equal(page.shell.tiles.isExpanded('start'), false, 'the operating steps start folded');
  assert.equal($('.j103-steps').closest('.guide-tile-body').prop('hidden'), true);
  assert.deepEqual($('.guide-tile').map((_i, node) => node.getAttribute('data-tile')).get(), ['inside', 'start', 'maintenance', 'settings']);
  assert.equal($('.guide-tile[data-active="true"]').attr('data-tile'), 'inside', 'only the first tile is the chosen one');
  assert.ok($('.guide-toolbar').length === 1, 'the guide toolbar is there');
  assert.equal(page.scene.parts.size, dtoParts.length);
  assert.equal($('.part-row').length, dtoParts.length + 1, 'every part is in the list, plus the whole machine');
  assert.equal($('.j103-fallback').prop('hidden'), true);
  page.destroy();
});

test('Start the machine assembles, plugs in and switches on; Stop switches off', async () => {
  const { page } = await mountPage();
  page.shell.$startButton.trigger('click');
  let state = page.store.getState();
  assert.equal(state.running, true);
  assert.equal(state.connected, true);
  assert.equal(page.shell.$startButton.text(), 'Stop the machine');
  assert.match(page.$host.find('.machine-status').text(), /running/i);
  assert.equal(page.$host.find('.j103-badge').text(), 'Running');
  page.shell.$startButton.trigger('click');
  state = page.store.getState();
  assert.equal(state.running, false);
  assert.equal(state.connected, true, 'the plug stays in');
  assert.equal(page.shell.$startButton.text(), 'Start the machine');
  page.destroy();
});

test('the step buttons show the rules: no power without the plug, no plug in an open machine', async () => {
  const { page, $ } = await mountPage();
  const press = (name) => $(`[data-action="${name}"]`).trigger('click');
  press('power');
  assert.equal(page.store.getState().running, false);
  assert.match($('.machine-status').text(), /connect the plug/i);
  press('connect');
  assert.equal(page.store.getState().connected, true);
  assert.equal(page.store.getState().running, false, 'connected is not running');
  assert.equal($('.j103-badge').text(), 'Connected · off');
  press('power');
  assert.equal(page.store.getState().running, true);
  press('shell');
  assert.equal(isCutaway(page.store.getState()), false, 'See outside closes the shell and the machine keeps running');
  assert.equal(page.store.getState().running, true);
  key(page.$canvas.get(0), 'End');
  assert.equal(page.store.getState().running, false, 'opening a running machine switches it off');
  assert.equal(page.store.getState().connected, false);
  assert.match(refused(page.store.getState(), { type: 'plug/set', on: true }), /assemble/i, 'the rule itself still refuses a plug in an open machine');
  press('connect');
  assert.equal(page.store.getState().opening, 0, 'the Connect plug button puts the machine back together first');
  assert.equal(page.store.getState().connected, true);
  page.destroy();
});

test('keyboard shortcuts open, close, assemble, explode, reset and toggle the panels', async () => {
  const { page } = await mountPage();
  const body = dom.window.document.body;
  const opening = () => page.store.getState().opening;
  key(body, 'ArrowUp');
  assert.equal(opening(), 5);
  key(body, 'ArrowUp');
  assert.equal(opening(), 10);
  key(body, 'ArrowDown');
  assert.equal(opening(), 5);
  key(body, 'End');
  assert.equal(opening(), 100);
  key(body, 'ArrowUp');
  assert.equal(opening(), 100, 'cannot open past exploded');
  key(body, 'Home');
  assert.equal(opening(), 0);
  key(body, 'ArrowDown');
  assert.equal(opening(), 0);
  key(body, 'f');
  assert.equal(page.shell.isOpen(), true);
  key(body, 'f');
  assert.equal(page.shell.isOpen(), false);
  page.runMachine(true);
  page.store.dispatch({ type: 'part/select', id: 'motor' });
  const before = page.store.getState();
  assert.equal(before.running, true);
  key(body, 'r');
  assert.equal(page.store.getState().selected, null, 'R deselects the part');
  assert.equal(page.store.getState().running, true, 'R only recentres the view: the machine keeps running');
  assert.equal(page.store.getState().connected, true);
  assert.equal(page.store.getState().notice, before.notice);
  page.destroy();
});

test('with the model focused, Arrow Up and Down open the machine and Shift tilts the camera', async () => {
  const { page } = await mountPage();
  const canvas = page.$canvas.get(0);
  const tilt = page.orbit.getPose().elevation;
  key(canvas, 'ArrowUp');
  assert.equal(page.store.getState().opening, 5);
  assert.equal(page.orbit.getPose().elevation, tilt, 'the camera did not tilt');
  key(canvas, 'ArrowUp', { shiftKey: true });
  assert.ok(page.orbit.getPose().elevation > tilt);
  key(canvas, 'ArrowLeft');
  assert.ok(page.orbit.getPose().azimuth !== 0.58, 'the arrow keys still turn the model');
  page.destroy();
});

test('the slider, the stops and the layer dock drive the same state as everything else', async () => {
  const { page, $ } = await mountPage();
  $('[data-stop="70"]').trigger('click');
  assert.equal(page.store.getState().opening, 70);
  assert.equal(page.teardown.getOpening(), 70);
  key(dom.window.document.body, 'Home');
  assert.equal(page.teardown.getOpening(), 0, 'the slider follows a shortcut');
  $('.layer-dock-toggle').trigger('click');
  $('.layer-inside').trigger('click');
  assert.deepEqual(page.store.getState().hiddenLayers, [0], 'Show inside hides the outer shell');
  page.scene.update(page.store.getState(), 0.016);
  assert.ok(page.scene.parts.get('cover').children[0].material.opacity < 0.1, 'the shell is see-through on the model');
  $('.layer-toggle[data-layer="2"]').trigger('click');
  assert.deepEqual(page.store.getState().hiddenLayers, [0, 2]);
  page.destroy();
});

test('choosing a part inside the machine opens it far enough to see it', async () => {
  const { page, $ } = await mountPage();
  $('.part-row[data-part="motor"]').trigger('click');
  assert.equal(page.store.getState().selected, 'motor');
  assert.equal(page.store.getState().opening, 70, 'the motor is in the third layer, clear at Inside');
  assert.equal($('.part-detail h3').text(), 'Electric motor');
  $('.part-row[data-part="cover"]').trigger('click');
  assert.equal(page.store.getState().opening, 70, 'a shell part needs no more opening');
  $('.part-close').trigger('click');
  assert.equal(page.store.getState().selected, null);
  page.destroy();
});

test('choosing a part of a running machine shows inside instead of opening it', async () => {
  const { page, $ } = await mountPage();
  page.shell.$startButton.trigger('click');
  $('[data-action="shell"]').trigger('click');
  $('.part-row[data-part="filter"]').trigger('click');
  const state = page.store.getState();
  assert.equal(state.opening, 0);
  assert.equal(state.running, true);
  assert.equal(isCutaway(state), true);
  page.destroy();
});

test('pointing at a part shows a note when it is picked on the model', async () => {
  const { page, $ } = await mountPage();
  page.pickedOnModel('hose', { hit: { object: { userData: {} } } });
  assert.equal(page.store.getState().selected, 'hose');
  assert.equal($('.part-note').length, 1);
  assert.match($('.part-note').text(), /Flexible hose/);
  const floor = page.store.getState().floor;
  page.pickedOnModel('tool', { hit: { object: { userData: { floorSwitch: true } } } });
  assert.notEqual(page.store.getState().floor, floor, 'the orange rocker changes the floor setting');
  page.destroy();
});

test('the fault finder highlights the named parts, in the list and on the model', async () => {
  const { page, $ } = await mountPage();
  const select = $('.fault-select');
  select.val('filter').trigger('change');
  const fault = machine.faults.find((item) => item.id === 'filter');
  assert.equal(page.store.getState().fault, 'filter');
  assert.equal(page.store.getState().airflow, true);
  assert.deepEqual(page.scene.highlighted, fault.parts);
  assert.deepEqual($('.part-row.is-related').map((_i, node) => node.getAttribute('data-part')).get().sort(), [...fault.parts].sort());
  assert.match($('.fault-card').text(), /Dust adds resistance/);
  select.val('hose').trigger('change');
  assert.deepEqual(page.scene.highlighted, machine.faults.find((item) => item.id === 'hose').parts);
  select.val('').trigger('change');
  assert.deepEqual(page.scene.highlighted, []);
  assert.equal($('.part-row.is-related').length, 0);
  page.destroy();
});

test('the airflow condition needs an assembled machine: choosing one closes an open machine first', async () => {
  const { page, $ } = await mountPage();
  key(dom.window.document.body, 'End');
  $('.fault-select').val('hose').trigger('change');
  assert.equal(page.store.getState().opening, 0);
  assert.equal(page.store.getState().fault, 'hose');
  page.destroy();
});

test('operator checks must be ticked in order', async () => {
  const { page, $ } = await mountPage();
  const box = (index) => $(`.j103-checks input[data-index="${index}"]`);
  box(2).prop('checked', true).trigger('change');
  assert.equal(page.store.getState().checks, 0);
  assert.equal(box(2).prop('checked'), false, 'it unticks itself');
  assert.match($('.machine-status').text(), /comes first/);
  box(0).prop('checked', true).trigger('change');
  box(1).prop('checked', true).trigger('change');
  assert.equal(page.store.getState().checks, 2);
  assert.equal($('.j103-check-progress').text(), '2 / 6 checked');
  $('[data-clear-checks]').trigger('click');
  assert.equal(page.store.getState().checks, 0);
  page.destroy();
});

test('the spec table comes from the machine data', async () => {
  const { page, $ } = await mountPage();
  const rows = $('.j103-specs tbody tr');
  assert.equal(rows.length, machine.specs.length);
  assert.equal(rows.eq(0).find('th').text(), machine.specs[0][0]);
  assert.equal(rows.eq(0).find('td').eq(0).text(), machine.specs[0][1]);
  page.destroy();
});

test('the guide steps do what they say once spoken', async () => {
  const { page } = await mountPage();
  page.guideStep({ id: 'connect', target: 'startup' }, 'start');
  assert.equal(page.controls.isOpen, true, 'the controls open so the step can be seen');
  page.guideStep({ id: 'connect', target: 'startup' }, 'spoken');
  assert.equal(page.store.getState().connected, true);
  page.guideStep({ id: 'run', target: 'startup' }, 'spoken');
  assert.equal(page.store.getState().running, true);
  page.guideStep({ id: 'inside', target: 'inside' }, 'spoken');
  assert.equal(page.store.getState().opening, 100);
  assert.equal(page.store.getState().running, false);
  page.guideStep({ id: 'outside', target: 'inside' }, 'spoken');
  assert.equal(page.store.getState().opening, 0);
  page.guideStep({ id: 'run', target: 'startup' }, 'spoken');
  page.guideStep({ id: 'isolate', target: 'startup' }, 'spoken');
  assert.equal(page.store.getState().running, false);
  assert.equal(page.store.getState().connected, false);
  page.destroy();
});

test('reduced motion: the model stays still even while the machine runs', async () => {
  dom.media.matches = true;
  try {
    const { page, renderer } = await mountPage();
    page.shell.$startButton.trigger('click');
    await settle(120);
    assert.equal(page.rig.reducedMotion, true);
    assert.ok(renderer.renders > 0, 'a frame was drawn');
    assert.equal(spinnerOf(page.scene, 'motor').rotation.y, 0);
    assert.equal(spinnerOf(page.scene, 'fan').rotation.y, 0);
    assert.equal(page.orbit.autoOrbit, false);
    page.destroy();
  } finally {
    dom.media.matches = false;
  }
});

test('with motion allowed the motor turns while the machine runs', async () => {
  const { page, renderer } = await mountPage();
  page.shell.$startButton.trigger('click');
  await settle(250);
  assert.ok(renderer.renders > 3);
  assert.ok(spinnerOf(page.scene, 'motor').rotation.y > 0);
  page.destroy();
});

test('when 3D cannot start, the page says so and the parts list still works', async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    const { page, $ } = await mountPage({ createRenderer: () => { throw new Error('no WebGL'); } });
    assert.equal($('.j103-fallback').prop('hidden'), false);
    assert.equal(page.scene, null);
    $('.part-row[data-part="hose"]').trigger('click');
    assert.equal(page.store.getState().selected, 'hose');
    key(dom.window.document.body, 'End');
    assert.equal(page.store.getState().opening, 100);
    page.destroy();
  } finally {
    console.warn = warn;
  }
});

test('leaving the page leaves nothing behind: no listener, no frame, no GPU resource', async () => {
  const live = new Map();   // target -> listener -> the event types it is still attached for
  const proto = dom.window.EventTarget.prototype;
  const { addEventListener, removeEventListener } = proto;
  proto.addEventListener = function add(type, listener, options) {
    if (listener) {
      const byListener = live.get(this) ?? new Map();
      live.set(this, byListener);
      byListener.set(listener, (byListener.get(listener) ?? new Set()).add(type));
    }
    return addEventListener.call(this, type, listener, options);
  };
  proto.removeEventListener = function remove(type, listener, options) {
    live.get(this)?.get(listener)?.delete(type);
    return removeEventListener.call(this, type, listener, options);
  };
  try {
    const { page, renderer } = await mountPage();
    const rig = page.rig;
    const canvas = page.$canvas.get(0);
    page.shell.$startButton.trigger('click');
    key(dom.window.document.body, 'End');
    assert.ok(page.lifecycle.listenerCount() > 10);
    page.destroy();
    assert.equal(page.lifecycle.listenerCount(), 0);
    assert.equal(page.store.listenerCount(), 0);
    assert.equal(rig.frameScheduled, false, 'no frame is waiting');
    assert.equal(renderer.disposed, 1, 'the renderer was freed');
    assert.equal(rig.tracker.counts().geometries, 0);
    assert.equal(page.scene.root.parent, null, 'the model left the scene');
    assert.equal(canvas.hasAttribute('tabindex'), false, 'the camera gave the canvas back');
    const stray = [...live.entries()].flatMap(([target, listeners]) => [...listeners.values()].flatMap((types) => [...types].map((type) => `${target.nodeName ?? target.constructor.name}:${type}`)));
    assert.deepEqual(stray, [], 'listeners still attached');
    const before = page.store.getState();
    key(dom.window.document.body, 'End');
    assert.equal(page.store.getState(), before, 'shortcuts are gone');
    assert.equal(dom.$('#host').children().length, 0);
    assert.equal(dom.$('.modal-backdrop, .guide-spotlight, .tooltip').length, 0);
  } finally {
    proto.addEventListener = addEventListener;
    proto.removeEventListener = removeEventListener;
  }
});

test('leaving while the model is still loading does not mount it', async () => {
  dom.$('body').empty().append('<div id="host"></div>');
  const page = new Junior103({ machine, ctx: {}, guide, createRenderer: fakeRenderer, loadThree: async () => { await settle(30); return THREE; } });
  const mounting = page.mount(dom.$('#host'));
  page.destroy();
  await mounting;
  assert.equal(page.view, null);
});

// ---- review fixes ------------------------------------------------------------------------------------------------------------
test('recorded voice: the guide loads the audio index through the data service when no option is given', async () => {
  let asked = 0;
  const index = { 'en-test': '/Assets/Audio/en-test.mp3' };
  const ctx = { data: { getAudioIndex: async () => { asked += 1; return index; } } };
  const { page } = await mountPage({ ctx });
  assert.equal(asked, 1);
  assert.equal(page.guide.audioIndex, index);
  page.destroy();
  const override = { 'en-x': '/x.mp3' };
  const second = await mountPage({ ctx, audioIndex: override });
  assert.equal(second.page.guide.audioIndex, override, 'an audioIndex option wins');
  second.page.destroy();
});

test('the data service serves the shipped audio index', async () => {
  const { setTransport } = await import('../../Custom-Script/Services/AjaxService.js');
  const DataService = await import('../../Custom-Script/Services/DataService.js');
  setTransport(async () => JSON.parse(readFileSync(new URL('Guide/audio-index.json', MACHINE_DATA), 'utf8')));
  try {
    const index = await DataService.getAudioIndex();
    assert.ok(Object.keys(index).length > 20);
  } finally {
    setTransport(null);
  }
});

test('when the guide cannot load, nothing of it is left on the page or the document', async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    const { page } = await mountPage({ guide: null, ctx: { data: { getGuide: async () => { throw new Error('offline'); } } } });
    assert.equal(page.guide, null);
    page.destroy();
    assert.equal(dom.$('.guide-spotlight').length, 0, 'no spotlight is left in the body');
  } finally {
    console.warn = warn;
  }
});

test('Reset all is a button: it returns the machine to assembled, unplugged, nothing selected', async () => {
  const { page, $ } = await mountPage();
  page.shell.$startButton.trigger('click');
  page.select('motor');
  $('[data-action="reset-all"]').trigger('click');
  const state = page.store.getState();
  assert.equal(state.running, false);
  assert.equal(state.connected, false);
  assert.equal(state.selected, null);
  assert.equal(state.opening, 0);
  page.destroy();
});

test('Switch on and the floor buttons put an opened machine back together and get it working', async () => {
  const { page, $ } = await mountPage();
  const press = (name) => $(`[data-action="${name}"]`).trigger('click');
  key(page.$canvas.get(0), 'End');
  press('power');
  assert.equal(page.store.getState().running, true, 'Switch on assembled and plugged in');
  assert.equal(page.store.getState().opening, 0);
  page.destroy();
  const next = await mountPage();
  next.page.setOpening(100);
  next.$('[data-action="floor-soft"]').trigger('click');
  const state = next.page.store.getState();
  assert.equal(state.floor, 'soft');
  assert.equal(state.running, true);
  assert.equal(state.stroke, true);
  assert.match(next.$('.machine-status').text(), /picking up the dust/i);
  next.page.destroy();
});

test('choosing a floor setting on a stopped machine says what to press next', () => {
  const next = run(createInitialState(), { type: 'floor/set', mode: 'soft' });
  assert.match(next.notice, /switch on/i);
});

test('Move floor tool with the machine off explains that it moves by hand', () => {
  const next = run(createInitialState(), { type: 'stroke/set', on: true });
  assert.match(next.notice, /by hand/i);
  assert.doesNotMatch(run(powered(), { type: 'stroke/set', on: false }).notice, /by hand/i);
});

test('View inside on a running machine only toggles the shell; it keeps running', async () => {
  const { page, $ } = await mountPage();
  page.shell.$startButton.trigger('click');
  assert.equal($('[data-guide-target="inside"]').text(), 'See outside');
  page.$inside.trigger('click');
  let state = page.store.getState();
  assert.equal(state.running, true);
  assert.equal(state.connected, true);
  assert.equal(state.opening, 0);
  assert.equal(isCutaway(state), false);
  assert.equal(page.$inside.text(), 'View inside');
  page.$inside.trigger('click');
  state = page.store.getState();
  assert.equal(state.running, true);
  assert.equal(isCutaway(state), true);
  page.destroy();
});

test('the camera buttons turn the model left and right and switch the slow turn on and off', async () => {
  const { page, $ } = await mountPage();
  const before = page.orbit.getPose().azimuth;
  $('[data-camera="rotate-right"]').trigger('click');
  assert.ok(page.orbit.getPose().azimuth > before);
  $('[data-camera="rotate-left"]').trigger('click');
  $('[data-camera="rotate-left"]').trigger('click');
  assert.ok(page.orbit.getPose().azimuth < before);
  $('[data-camera="auto-turn"]').trigger('click');
  assert.equal(page.store.getState().autoTurn, true);
  assert.equal($('[data-camera="auto-turn"]').attr('aria-pressed'), 'true');
  assert.equal(page.orbit.autoOrbit, true);
  $('[data-camera="auto-turn"]').trigger('click');
  assert.equal(page.orbit.autoOrbit, false);
  page.destroy();
});

test('labels spread to both sides of the model, never overlap, and each one has a line to its part', () => {
  const names = ['Wheels & castors', 'Combination floor tool', 'Hose inlet', 'Extension tube', 'Retaining clips', 'Motor head'];
  const items = names.map((name, index) => ({ id: `p${index}`, name, x: 150 + index * 40, y: 200 + (index % 2) * 6 }));
  const placed = layoutLabels(items, { width: 600, height: 400 });
  assert.equal(placed.length, items.length);
  assert.ok(new Set(placed.map((label) => label.side)).size === 2, 'both sides are used');
  placed.forEach((a, i) => {
    assert.ok(Number.isFinite(a.lineX) && Number.isFinite(a.lineY) && a.anchorX === items.find((item) => item.id === a.id).x);
    assert.ok(a.left >= 0 && a.left + a.width <= 600 && a.top >= 0 && a.top + 26 <= 400);
    placed.slice(i + 1).forEach((b) => assert.ok(a.top + 26 <= b.top || b.top + 26 <= a.top || a.left + a.width <= b.left || b.left + b.width <= a.left, `${a.name} overlaps ${b.name}`));
  });
  const crowded = layoutLabels(Array.from({ length: 12 }, (_unused, index) => ({ id: `c${index}`, name: 'Hose inlet', x: 590, y: 395 })), { width: 600, height: 400 });
  crowded.filter((label) => label.side === 'right').forEach((a, i, list) => list.slice(i + 1).forEach((b) => assert.ok(a.top + 26 <= b.top || b.top + 26 <= a.top)));
});
