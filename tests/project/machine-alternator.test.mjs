import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createDom, MACHINE_DATA } from './helpers/dom.mjs';
import Store from '../../Custom-Script/Components/Shared/Store.js';
import Lifecycle from '../../Custom-Script/Components/Shared/Lifecycle.js';
import { assertMachine, assertMaintenance } from '../../Custom-Script/Services/Contracts.js';
import { createInitialState, createReducer, faultParts, revealFor } from '../../Custom-Script/Components/Alternator/AlternatorState.js';
import { calculate, emfPerUnit, frequencyHz, phaseTraces } from '../../Custom-Script/Components/Alternator/AlternatorModel.js';
import { buildScene } from '../../Custom-Script/Components/Alternator/AlternatorScene.js';
import { createAlternatorStage } from '../../Custom-Script/Components/Alternator/AlternatorStage.js';
import * as CONFIG from '../../Custom-Script/Components/Alternator/AlternatorConfig.js';
import { createPartLabels } from '../../Custom-Script/Components/Shared/PartLabels.js';
import { layerOf } from '../../Custom-Script/Components/Shared/Layers.js';

const read = (path) => JSON.parse(readFileSync(new URL(path, MACHINE_DATA), 'utf8'));
const machine = assertMachine(read('Machines/alternator.json'));
const maintenance = assertMaintenance(read('Maintenance/alternator.json'));
const guideDto = read('Guide/alternator.json');

let dom;
let Alternator;
before(async () => {
  dom = createDom('<!doctype html><body></body>');
  ({ default: Alternator } = await import('../../Custom-Script/Components/Alternator/Alternator.js'));
});
after(() => dom.close());

const newStore = () => new Store(createReducer(machine), () => createInitialState(machine));
const send = (store, action) => store.dispatch(action);

// ---- the state rules ---------------------------------------------------------------------------------------------
test('a learner can open the machine, and every invalid opening is refused without changing anything', () => {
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

test('the alternator runs only when assembled and connected, and opening it switches it off', () => {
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
});

test('inspection keeps the machine isolated and cannot be run until it ends', () => {
  const store = newStore();
  send(store, { type: 'connect', on: true });
  send(store, { type: 'run', on: true });
  send(store, { type: 'inspect/start' });
  const state = store.getState();
  assert.equal(state.inspect.on, true);
  assert.equal(state.running, false);
  assert.equal(state.connected, false);
  assert.equal(send(store, { type: 'connect', on: true }).ok, false);
  assert.equal(send(store, { type: 'inspect/target', part: 'nope' }).ok, false);
  assert.equal(send(store, { type: 'inspect/target', part: 'rectifier' }).ok, true);
  assert.equal(store.getState().opening, revealFor('rectifier'), 'the next part is brought into reach');
  send(store, { type: 'inspect/target', part: null });
  assert.equal(store.getState().inspect.done, true);
  send(store, { type: 'inspect/stop' });
  assert.equal(send(store, { type: 'connect', on: true }).ok, false, 'the machine is still open');
  send(store, { type: 'opening', value: 0 });
  assert.equal(send(store, { type: 'connect', on: true }).ok, true);
  assert.equal(send(newStore(), { type: 'inspect/target', part: 'cowl' }).ok, false, 'needs an inspection first');
});

test('selecting a part inside the shell opens the machine just enough, but never while it runs', () => {
  const store = newStore();
  assert.equal(send(store, { type: 'select', id: 'ghost-part' }).ok, false);
  assert.equal(store.getState().selected, null);
  send(store, { type: 'select', id: 'rotor' });
  assert.equal(store.getState().selected, 'rotor');
  assert.equal(store.getState().opening, 70);
  send(store, { type: 'reset' });
  send(store, { type: 'select', id: 'cowl' });
  assert.equal(store.getState().opening, 0, 'an outside part needs no opening');
  send(store, { type: 'connect', on: true });
  send(store, { type: 'run', on: true });
  send(store, { type: 'select', id: 'stator' });
  assert.equal(store.getState().opening, 0, 'a running machine is not opened by a click');
  assert.equal(store.getState().running, true);
});

test('speed and flux must be numbers inside the ranges in the machine data', () => {
  const store = newStore();
  const speed = machine.inputs.find((input) => input.key === 'speed');
  assert.equal(send(store, { type: 'input', key: 'speed', value: 1800 }).ok, true);
  assert.equal(store.getState().inputs.speed, 1800);
  const before = store.getState();
  [speed.min - 1, speed.max + 1, Number.NaN, '1500', null].forEach((value) => {
    assert.equal(send(store, { type: 'input', key: 'speed', value }).ok, false);
  });
  assert.equal(send(store, { type: 'input', key: 'voltage', value: 5 }).ok, false);
  assert.equal(store.getState(), before);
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
  assert.equal(store.dispatch({}).ok, false);
});

test('choosing a fault isolates the machine, opens it to the named parts and can be cleared', () => {
  const store = newStore();
  send(store, { type: 'connect', on: true });
  send(store, { type: 'run', on: true });
  assert.equal(send(store, { type: 'fault', id: 'unknown' }).ok, false);
  assert.equal(send(store, { type: 'fault', id: 'rectifier-1-5' }).ok, true);
  const state = store.getState();
  assert.deepEqual(faultParts(machine, state), ['rectifier']);
  assert.equal(state.running, false);
  assert.equal(state.opening, 70);
  send(store, { type: 'fault', id: null });
  assert.deepEqual(faultParts(machine, store.getState()), []);
});

test('the quiz marks the 60 Hz answer right and counts attempts, and rejects answers that are not listed', () => {
  const store = newStore();
  assert.equal(send(store, { type: 'quiz/answer', selected: 0 }).ok, true);
  assert.deepEqual([store.getState().quiz.correct, store.getState().quiz.attempts], [false, 1]);
  send(store, { type: 'quiz/answer', selected: machine.quiz.correct });
  assert.deepEqual([store.getState().quiz.correct, store.getState().quiz.attempts], [true, 2]);
  [3, -1, 1.5, '1', Number.NaN].forEach((selected) => assert.equal(send(store, { type: 'quiz/answer', selected }).ok, false));
  send(store, { type: 'quiz/reset' });
  assert.equal(store.getState().quiz.attempts, 0);
});

test('a guide puts the machine in a clean state and gives the view back unless the learner took over', () => {
  const store = newStore();
  send(store, { type: 'opening', value: 70 });
  send(store, { type: 'select', id: 'rotor' });
  send(store, { type: 'guide/start', kind: 'guide' });
  assert.equal(send(store, { type: 'guide/start', kind: 'dance' }).ok, false);
  assert.deepEqual([store.getState().opening, store.getState().selected, store.getState().guide.active], [0, null, true]);
  send(store, { type: 'guide/end', interacted: false });
  assert.deepEqual([store.getState().opening, store.getState().selected, store.getState().guide.active], [70, 'rotor', false]);
  send(store, { type: 'guide/start', kind: 'machine' });
  send(store, { type: 'opening', value: 100 });
  send(store, { type: 'guide/end', interacted: true });
  assert.equal(store.getState().opening, 100, 'the learner moved it, so it stays');
  assert.equal(send(store, { type: 'guide/end' }).ok, false);
});

test('reset brings back the assembled, isolated page, the default inputs and a fresh quiz', () => {
  const store = newStore();
  send(store, { type: 'opening', value: 90 });
  send(store, { type: 'input', key: 'speed', value: 900 });
  send(store, { type: 'layers', hidden: [0] });
  send(store, { type: 'quiz/answer', selected: 1 });
  store.reset();
  assert.deepEqual(store.getState(), createInitialState(machine));
  send(store, { type: 'opening', value: 90 });
  send(store, { type: 'quiz/answer', selected: 1 });
  send(store, { type: 'reset' });
  assert.equal(store.getState().opening, 0);
  assert.equal(store.getState().inputs.speed, 1500);
  assert.deepEqual(store.getState().quiz, { attempts: 0, selected: null, correct: null }, 'a wrong answer does not survive reset');
});

test('an input that is off the step grid is refused like one out of range', () => {
  const store = newStore();
  assert.equal(send(store, { type: 'input', key: 'speed', value: 1001 }).ok, false);
  assert.equal(send(store, { type: 'input', key: 'flux', value: 0.93 }).ok, false);
  assert.equal(send(store, { type: 'input', key: 'speed', value: 1020 }).ok, true);
  assert.equal(send(store, { type: 'input', key: 'flux', value: 0.95 }).ok, true);
});

test('a Symbol or an object with no prototype as an id is refused with a reason, never thrown', () => {
  const store = newStore();
  const bare = Object.create(null);
  [
    { type: 'select', id: Symbol('s') }, { type: 'hover', id: bare }, { type: 'fault', id: Symbol('f') },
    { type: 'input', key: Symbol('k'), value: 1 }, { type: 'input', key: bare, value: 1 },
  ].forEach((action) => {
    const result = send(store, action);
    assert.equal(result.ok, false, action.type);
    assert.equal(typeof result.reason, 'string');
  });
  send(store, { type: 'inspect/start' });
  assert.equal(send(store, { type: 'inspect/target', part: Symbol('p') }).ok, false);
});

// ---- the teaching maths -----------------------------------------------------------------------------------------
test('four poles at 1800 rpm give 60 Hz and the open-circuit EMF follows speed and flux', () => {
  assert.equal(frequencyHz(1800), 60);
  assert.equal(frequencyHz(1500), 50);
  assert.equal(emfPerUnit(1500, 1), 1);
  assert.ok(Math.abs(emfPerUnit(900, 0.5) - 0.3) < 1e-12);
  const result = calculate({ speed: 1800, flux: 1.2 });
  assert.equal(result.display, '60.0 Hz');
  assert.match(result.explanation, /60\.0 Hz/);
  assert.deepEqual(result.readouts.map((row) => row.label), ['Generated frequency', 'Open-circuit EMF', 'Assumed shaft speed']);
  assert.throws(() => calculate({ speed: Number.NaN, flux: 1 }), RangeError);
  const [a, b, c] = phaseTraces({ speed: 1500, flux: 1 });
  assert.equal(a.points.length, 91);
  assert.ok(Math.max(...a.points.map((p) => p.y)) <= 1.0001);
  assert.ok(Math.abs(a.points[10].y + b.points[10].y + c.points[10].y) < 1e-3, 'three phases add to about zero');
});

// ---- the 3D scene (real three, no WebGL) -------------------------------------------------------------------------
test('every part of the machine data has a solid in the scene, with meshes that name it', () => {
  const scene = buildScene(THREE, { machine });
  machine.parts.forEach((part) => {
    const group = scene.parts.get(part.id);
    assert.ok(group, `no group for ${part.id}`);
    let meshes = 0;
    group.traverse((node) => {
      if (node.isMesh && node.userData.part === part.id) {
        meshes += 1;
      }
    });
    assert.ok(meshes > 0, `${part.id} has no pickable mesh`);
    assert.equal(group.userData.layer, layerOf('alternator', part.id), 'scene layers match the layer dock');
  });
  assert.equal(scene.parts.size, machine.parts.length);
  assert.throws(() => buildScene(THREE, { machine: { ...machine, parts: [...machine.parts, { id: 'flywheel', name: 'x', body: 'y' }] } }), /flywheel/);
  scene.dispose();
});

test('opening moves the shell first and the rotor last, and the rotor turns only while running', () => {
  const scene = buildScene(THREE, { machine });
  const state = createInitialState(machine);
  scene.update(state, 0.016, { reduced: true });
  const frameAt = scene.parts.get('frame').position.y;
  const rotorAt = scene.parts.get('rotor').position.z;
  scene.update({ ...state, opening: 35 }, 0.016, { reduced: true });
  assert.ok(scene.parts.get('frame').position.y > frameAt + 0.5, 'the shell has lifted');
  assert.equal(scene.parts.get('rotor').position.z, rotorAt, 'the rotor has not started to move');
  scene.setOpening(100);
  assert.ok(scene.parts.get('rotor').position.z > rotorAt + 1);
  assert.throws(() => scene.setOpening(Number.NaN), RangeError);
  assert.throws(() => scene.setOpening(120), RangeError);
  scene.setOpening(0);
  assert.equal(scene.parts.get('rotor').position.z, rotorAt);

  const spinner = scene.parts.get('rotor').children.find((node) => node.isGroup);
  const idle = spinner.rotation.x;
  assert.equal(scene.update(state, 0.016, { reduced: false }), false, 'nothing moves when idle');
  assert.equal(spinner.rotation.x, idle);
  const running = { ...state, connected: true, running: true };
  assert.equal(scene.update(running, 0.016, { reduced: false }), true);
  assert.notEqual(spinner.rotation.x, idle);
  const still = spinner.rotation.x;
  scene.update(running, 0.016, { reduced: true });
  assert.equal(spinner.rotation.x, still, 'reduced motion keeps it still');
  scene.dispose();
});

test('hidden layers disappear, the cutaway makes the shell see-through and highlights glow', () => {
  const scene = buildScene(THREE, { machine });
  const state = createInitialState(machine);
  scene.update({ ...state, hiddenLayers: [0] }, 0.016, { reduced: true });
  assert.equal(scene.isShown('frame'), false);
  assert.equal(scene.isShown('stator'), true);
  scene.update({ ...state, hiddenLayers: [] }, 0.016, { reduced: true });
  assert.equal(scene.isShown('frame'), true);

  const shellMesh = scene.parts.get('frame').children.find((node) => node.isMesh);
  const opaque = shellMesh.material.opacity;
  scene.update({ ...state, cutaway: true }, 0.016, { reduced: true });
  assert.ok(shellMesh.material.opacity < 0.2, 'the shell is see-through');
  scene.update(state, 0.016, { reduced: true });
  assert.equal(shellMesh.material.opacity, opaque, 'and comes back');

  assert.deepEqual(scene.highlight(['rectifier', 'not-a-part', 'rectifier']), ['rectifier']);
  scene.update(state, 0.016, { reduced: true, time: 0 });
  const lit = [];
  scene.parts.get('rectifier').traverse((node) => node.isMesh && node.material.emissive && lit.push(node.material.emissiveIntensity));
  assert.ok(lit.length > 0 && lit.every((value) => value > 0), 'the named part glows');
  const other = scene.parts.get('cowl').children.find((node) => node.isMesh);
  assert.equal(other.material.emissiveIntensity, 0, 'others do not');
  scene.highlight([]);
  scene.update(state, 0.016, { reduced: true, time: 0 });
  scene.parts.get('rectifier').traverse((node) => node.isMesh && node.material.emissive && assert.equal(node.material.emissiveIntensity, 0));
  scene.dispose();
});

test('dispose frees every geometry and material exactly once and leaves nothing tracked', () => {
  const scene = buildScene(THREE, { machine });
  scene.highlight(['rotor']);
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
  assert.ok(geometries.size > 50 && materials.size > 50);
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
  const picked = [];
  const stage = await createAlternatorStage({
    $stage, machine, lifecycle, THREE, onSelect: (id) => picked.push(id), createCanvas: () => ({ getContext: () => null }), rigOptions: { createRenderer: () => renderer },
  });
  assert.equal($stage.find('canvas').length, 1);
  assert.equal(stage.canvas.attr('tabindex'), '0', 'the canvas can be focused for the keyboard');
  stage.setState(createInitialState(machine));
  stage.zoomIn();
  stage.zoomOut();
  stage.resetCamera();
  assert.equal(stage.focusPart('rotor'), true);
  assert.equal(stage.focusPart('flywheel'), false);
  assert.equal(stage.scene.parts.size, 14);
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
  const page = new Alternator({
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
  const open = $host.find('details.alt-section[open]').map((_i, node) => node.getAttribute('data-section')).get();
  assert.deepEqual(open, ['parts'], 'only the parts list is unfolded');
  assert.ok($host.find('.teardown-slider').length === 1 && $host.find('.layer-dock').length === 1);
  assert.equal($host.find('.experiment-panel').length, 1);
  assert.equal($host.find('.experiment-chart').length, 1);
  assert.equal($host.find('.quiz-panel').length, 1);
  assert.equal($host.find('.fault-finder').length, 1);
  page.destroy();
  $host.remove();
});

test('the readouts show 60 Hz at 1800 rpm and follow the speed input', async () => {
  const { page, $host } = await mountPage();
  page.shell.openPanels();
  assert.match($host.find('dl.ep-readouts').text(), /50 ?Hz/);
  const $speed = $host.find('[data-key="speed"] input.ep-number');
  $speed.val('1800').trigger('change');
  assert.equal(page.store.getState().inputs.speed, 1800);
  assert.match($host.find('dl.ep-readouts').text(), /60 ?Hz/);
  assert.equal(page.store.getState().inputs.flux, 1);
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
  page.store.dispatch({ type: 'select', id: 'rotor' });
  key('r');
  assert.deepEqual([opening(), page.store.getState().selected], [0, null]);
  key('Escape');
  page.shell.openPanels();
  key('Escape');
  assert.equal(page.shell.isOpen(), false, 'Escape closes the panel when nothing is selected');
  $host.find('input.ep-number').first().get(0).dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
  assert.equal(opening(), 0, 'typing in a field does not move the machine');
  page.destroy();
  $host.remove();
});

test('the start button connects and runs, and opening the machine switches it off', async () => {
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
  $host.find('.part-list [data-part="rotor"]').trigger('click');
  assert.equal(page.store.getState().selected, 'rotor');
  assert.equal(page.store.getState().opening, 70, 'the rotor is inside, so the machine opens to reach it');
  assert.ok(log.focus.includes('rotor'));
  assert.equal(log.states.at(-1).selected, 'rotor');
  assert.match($host.find('.part-detail').text(), /Main field rotor/);
  assert.match($host.find('.part-note').text(), /Main field rotor/);
  assert.equal(page.teardown.getOpening(), 70, 'the slider follows');
  $host.find('.machine-panels-close').trigger('click');
  assert.equal(page.shell.isOpen(), false);
  // a click on the 3D view comes in through the stage's onSelect, a hover through onHover
  log.options.onHover('windings', { point: { x: 20, y: 30 } });
  assert.equal(page.store.getState().hovered, 'windings');
  assert.equal($host.find('.alt-hover').prop('hidden'), false);
  assert.match($host.find('.alt-hover').text(), /Output windings/);
  log.options.onHover(null, null);
  assert.equal($host.find('.alt-hover').prop('hidden'), true);
  log.options.onSelect('cowl');
  assert.equal(page.store.getState().selected, 'cowl');
  page.destroy();
  $host.remove();
});

test('the fault finder marks the named parts in the 3D view and on the parts list', async () => {
  const { page, log, $host } = await mountPage();
  page.shell.openPanels();
  const fault = machine.faults.find((item) => item.id === 'cowl-0-2');
  $host.find('select.fault-select').val(fault.id).trigger('change');
  assert.equal(page.store.getState().fault, fault.id);
  assert.deepEqual(log.highlights.at(-1), fault.parts);
  assert.ok(log.focus.includes(fault.parts[0]), 'the camera goes to the part');
  assert.match($host.find('.fault-card').text(), /obstructed ventilation/i);
  $host.find('select.fault-select').val('rectifier-1-5').trigger('change');
  assert.deepEqual(log.highlights.at(-1), ['rectifier']);
  assert.equal(page.store.getState().opening, 70);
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
  assert.deepEqual(page.store.getState().hiddenLayers, [0], 'Show inside hides the outer shell');
  assert.deepEqual(log.states.at(-1).hiddenLayers, [0]);
  const $slider = $host.find('.teardown-slider');
  $slider.val('100').trigger('input').trigger('change');
  assert.equal(page.store.getState().opening, 100);
  $host.find('input[data-view="cutaway"]').prop('checked', true).trigger('change');
  assert.equal(page.store.getState().cutaway, true);
  assert.equal($host.find('.alt-inside').attr('aria-pressed'), 'true');
  page.destroy();
  $host.remove();
});

test('inspect mode isolates the machine and accepts the observations in order', async () => {
  const { page, log, $host } = await mountPage();
  $host.find('.machine-start').trigger('click');
  assert.equal(page.store.getState().running, true);
  $host.find('.alt-inspect').trigger('click');
  assert.equal(page.store.getState().inspect.on, true);
  assert.equal(page.store.getState().running, false, 'inspection isolates');
  assert.equal(page.shell.isOpen(), true);
  assert.equal($host.find('.mc-inspection').length, 1);
  $host.find('.machine-start').trigger('click');
  assert.equal(page.store.getState().running, false, 'cannot run during inspection');
  $host.find('.mc-isolate button').first().trigger('click');
  $host.find('.part-list [data-part="cowl"]').trigger('click');
  assert.match($host.find('.mc-feedback').text(), /Next, identify|first/i, 'the wrong part is refused with a reason');
  $host.find('.part-list [data-part="coupling"]').trigger('click');
  assert.match($host.find('.mc-step-count').text(), /1 of 3/);
  assert.equal(page.store.getState().inspect.target, 'terminal-box', 'the next part to look at is marked');
  $host.find('.alt-inspect').trigger('click');
  assert.equal(page.store.getState().inspect.on, false);
  assert.equal($host.find('.mc-inspection').length, 0);
  assert.ok(log.states.length > 0);
  page.destroy();
  $host.remove();
});

test('the Machine Guide runs its steps on the machine and the learner keeps control afterwards', async () => {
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
  $host.find('.alt-inspect').trigger('click');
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

test('without WebGL the page still works from the parts list and says so', async () => {
  const $host = dom.$('<div></div>').appendTo('body');
  const page = new Alternator({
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
  $host.find('.part-list [data-part="fan"]').trigger('click');
  assert.equal(page.store.getState().selected, 'fan');
  page.destroy();
  $host.remove();
});

test('the config keeps the layer table, the stops and the camera limits the page relies on', () => {
  assert.deepEqual(CONFIG.STOPS.map((stop) => stop.value), [0, 35, 70, 100]);
  assert.ok(CONFIG.CAMERA.minDistance < CONFIG.CAMERA.pose.distance && CONFIG.CAMERA.pose.distance < CONFIG.CAMERA.maxDistance);
  assert.equal(Object.keys(CONFIG.LAYER_OF).length, machine.parts.length);
  machine.parts.forEach((part) => assert.ok(Object.hasOwn(CONFIG.PART_LAYOUT, part.id)));
});

// ---- reset everything, inspect wording, labels ----------------------------------------------------------------------
test('a touch learner can reset the whole machine with a visible button, and the camera button says it is only the view', async () => {
  const { page, log, $host } = await mountPage();
  const $camera = $host.find('[data-camera="reset"]');
  assert.equal($camera.text(), 'Reset view');
  assert.doesNotMatch($host.find('.alt-reset-all').text(), /camera|view/i);
  $host.find('input[data-view="labels"]').prop('checked', false).trigger('change');
  page.dispatch({ type: 'opening', value: 60 });
  page.dispatch({ type: 'input', key: 'speed', value: 900 });
  page.dispatch({ type: 'quiz/answer', selected: 0 });
  const resets = log.resets;
  $camera.trigger('click');
  assert.equal(page.store.getState().opening, 60, 'the camera button leaves the machine alone');
  $host.find('.alt-reset-all').trigger('click');
  const state = page.store.getState();
  assert.deepEqual([state.opening, state.inputs.speed, state.quiz.attempts, state.labels], [0, 1500, 0, true]);
  assert.ok(log.resets > resets + 1);
  page.destroy();
  $host.remove();
});

test('inspect mode says it is a separate quick exercise that does not count on the checklist', async () => {
  const { page, $host } = await mountPage();
  assert.match($host.find('.alt-inspection-note').text(), /separate from the lesson and the checklist/i);
  page.destroy();
  $host.remove();
});

test('part-name labels stay inside the canvas, even at the left and right edge of a phone', () => {
  const lifecycle = new Lifecycle();
  const $stage = dom.$('<div></div>').appendTo('body');
  const size = { width: 311, height: 300 };
  const widthOf = { 'coupling': 120, 'rotor': 60 };
  const proto = dom.window.HTMLElement.prototype;
  const original = Object.getOwnPropertyDescriptor(proto, 'offsetWidth');
  Object.defineProperty(proto, 'offsetWidth', { configurable: true, get() { return widthOf[this.textContent] ?? 0; } });
  const machineLike = { parts: [{ id: 'coupling', name: 'coupling' }, { id: 'rotor', name: 'rotor' }] };
  const at = { coupling: [-0.95, 0], rotor: [0.97, 0.3] };
  const camera = { updateMatrixWorld() {} };
  const fakeThree = { Vector3: class { copy(v) { this.v = v; return this; } project() { [this.x, this.y] = this.v; this.z = 0; return this; } } };
  const scene = { root: { updateMatrixWorld() {} }, opening: 0, isShown: () => true, centerOf: (id) => at[id] };
  const labels = createPartLabels({ $stage, THREE: fakeThree, scene, camera, machine: machineLike, lifecycle, classPrefix: 'alt', headline: ['coupling', 'rotor'] });
  assert.equal(labels.update({ labels: true, selected: null }, size), 2);
  const spots = Object.fromEntries(Array.from($stage.find('.alt-label').get(), (node) => [node.textContent, parseFloat(node.style.left)]));
  assert.ok(spots.coupling - 60 >= 0, `left label starts inside the canvas (${spots.coupling})`);
  assert.ok(spots.rotor + 30 <= size.width, `right label ends inside the canvas (${spots.rotor})`);
  lifecycle.destroy();
  if (original) {
    Object.defineProperty(proto, 'offsetWidth', original);
  } else {
    delete proto.offsetWidth;
  }
  $stage.remove();
});

test('an action with no type, or no action at all, is refused by the reducer and changes nothing', () => {
  const reducer = createReducer(machine);
  const state = createInitialState(machine);
  for (const bad of [null, undefined, {}, { type: 7 }, 'opening', [], { type: 'teleport' }]) {
    const next = reducer(state, bad);
    assert.equal(typeof next?.reason, 'string', JSON.stringify(bad));
  }
});
