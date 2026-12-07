import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createDom } from './helpers/dom.mjs';
import Lifecycle from '../../Custom-Script/Components/Shared/Lifecycle.js';
import ResourceTracker from '../../Custom-Script/Components/Shared/ResourceTracker.js';
import { buildPlans } from '../../Custom-Script/Components/MaintenanceChecklist/TaskPlan.js';
import { initialPractice, practiceActions, reducePractice } from '../../Custom-Script/Components/MaintenanceChecklist/PracticeState.js';
import { isRejected } from '../../Custom-Script/Components/MaintenanceChecklist/Tasks/Common.js';
import { buildDemo, sampleDemo, scripts } from '../../Custom-Script/Components/MaintenanceChecklist/Stage/DemoSampler.js';
import { inView, resolveFocus } from '../../Custom-Script/Components/MaintenanceChecklist/Stage/StageLayout.js';
import { createPracticeInteraction } from '../../Custom-Script/Components/MaintenanceChecklist/Stage/TaskScene.js';
import { createVacuumStage } from '../../Custom-Script/Components/MaintenanceChecklist/Stage/VacuumStage.js';
import WetFilterScene from '../../Custom-Script/Components/MaintenanceChecklist/Stage/Tasks/WetFilterTask.js';

let dom;
before(() => { dom = createDom('<!doctype html><body><div id="host" style="width:900px"></div></body>'); });
after(() => dom.close());

const maintenance = JSON.parse(readFileSync(new URL('../../Data/Maintenance/junior-429.json', import.meta.url), 'utf8'));
const plan = buildPlans(maintenance).find((item) => item.id === 'wet-filter');
const ORDER = ['isolate', 'unclip', 'unclip', 'open', 'remove', 'inspect', 'tap', 'wash', 'tap', 'rack', 'dry', 'confirm-dry', 'fit', 'close', 'secure', 'secure'];

function mountScene() {
  const scene = new THREE.Scene();
  const tracker = new ResourceTracker();
  const taskScene = new WetFilterScene({ task: plan });
  taskScene.mount(THREE, scene, tracker);
  return { scene, tracker, taskScene };
}

/** The practice state after the first `count` lesson actions. */
function stateAfter(count) {
  let state = initialPractice(plan);
  plan.frames.slice(0, count).forEach((frame) => {
    state = reducePractice(state, frame.action, plan);
    assert.equal(isRejected(state), false, `lesson action ${frame.action.type} must be accepted`);
  });
  return state;
}
const refused = (state, action) => {
  const next = reducePractice(state, action, plan);
  assert.equal(isRejected(next), true, `${JSON.stringify(action)} should be refused`);
  return next.reason;
};

// ---- the lesson --------------------------------------------------------------------------------------------------------
test('the lesson data is the wet-filter wash, in the order of the reference', () => {
  assert.equal(plan.id, 'wet-filter');
  assert.deepEqual(plan.frames.map((frame) => frame.action.type), ORDER);
});

test('every step of the lesson gives finite hand poses, and the camera frames what the hands work on', () => {
  const { taskScene } = mountScene();
  const helpers = { scripts, anchorAt: (part, place) => taskScene.anchorAt(part, place), places: (state) => taskScene.placesFor(state) };
  const demo = buildDemo(plan.frames, { script: (frame) => taskScene.script(frame, helpers) });
  assert.equal(demo.duration, plan.frames.reduce((sum, frame) => sum + frame.durationMs, 0));
  plan.frames.forEach((frame, index) => {
    const step = demo.steps[index];
    for (let t = step.start; t < step.end; t += 53) {
      const sample = sampleDemo(demo, t);
      assert.equal(sample.hands.length, 2);
      sample.hands.forEach((hand) => hand.target.forEach((n) => assert.ok(Number.isFinite(n), `frame ${index} at ${t}`)));
      if (sample.held) {
        sample.held.anchor.forEach((n) => assert.ok(Number.isFinite(n)));
      }
    }
    const focus = taskScene.focusFor(frame.from);
    const box = resolveFocus(focus);
    [...box.c, box.w, box.h].forEach((n) => assert.ok(Number.isFinite(n)));
    assert.ok(box.w > 0 && box.h > 0, `frame ${index} has a focus`);
    const places = taskScene.placesFor(frame.from);
    const next = taskScene.placesFor(frame.to);
    const points = [];
    if (places.filter !== next.filter) {
      points.push(taskScene.anchorAt('filter', places.filter), taskScene.anchorAt('filter', next.filter));
    }
    if (frame.action.type === 'tap') {
      points.push(taskScene.anchorAt('tap', places.tap));
    }
    points.forEach(([x, y]) => assert.ok(inView(focus, 1.6, x, y), `frame ${index} (${frame.action.type}) keeps its work in view`));
  });
});

test('a hand carries the filter for the move steps and presses the tap lever for the tap steps', () => {
  const { taskScene } = mountScene();
  const helpers = { scripts, anchorAt: (part, place) => taskScene.anchorAt(part, place), places: (state) => taskScene.placesFor(state) };
  const demo = buildDemo(plan.frames, { script: (frame) => taskScene.script(frame, helpers) });
  const kinds = demo.steps.map((step) => [step.frame.action.type, step.script.kind, step.script.part ?? null]);
  assert.deepEqual(kinds.filter(([type]) => ['remove', 'wash', 'rack', 'fit'].includes(type)), [['remove', 'carry', 'filter'], ['wash', 'carry', 'filter'], ['rack', 'carry', 'filter'], ['fit', 'carry', 'filter']]);
  assert.deepEqual(kinds.filter(([type]) => type === 'tap'), [['tap', 'press', 'tap'], ['tap', 'press', 'tap']]);
  const wash = demo.steps[7];
  const mid = sampleDemo(demo, wash.start + wash.duration * 0.5);
  assert.equal(mid.held.part, 'filter', 'the filter is in the hand on its way to the sink');
  const sink = taskScene.anchorAt('filter', 'sink');
  const end = sampleDemo(demo, wash.end - 1);
  assert.equal(end.state.filter, 'sink');
  assert.ok(Math.abs(end.hands.find((hand) => hand.visible).target[0] - sink[0]) < 0.5);
  const tap = demo.steps[6];
  const pressing = sampleDemo(demo, tap.start + tap.duration * 0.5);
  assert.equal(pressing.held, null);
  assert.equal(pressing.hands.find((hand) => hand.side === 'left').visible, true);
});

test('the scene shows the filter, the lever, the water and the drying as each step leaves them', () => {
  const { taskScene } = mountScene();
  const show = (count) => taskScene.applyStep(stateAfter(count), { instant: true });
  show(0);
  assert.deepEqual(taskScene.look, { dust: 1, wet: 0, water: 0, air: 0, dripping: false });
  assert.equal(taskScene.parts.get('filter').place, 'tank');
  show(5);
  assert.equal(taskScene.parts.get('filter').place, 'tray');
  assert.equal(taskScene.look.dust, 1, 'the dust is still on the filter');
  show(7);
  assert.equal(taskScene.parts.get('tap').place, 'on');
  assert.equal(taskScene.look.water, 1, 'the water runs');
  assert.ok(Math.abs(taskScene.parts.get('tap').group.rotation.y - 0.95) < 1e-6, 'the lever is turned');
  show(8);
  assert.equal(taskScene.parts.get('filter').place, 'sink');
  assert.equal(taskScene.look.dust, 0, 'the rinse washed the dust off');
  assert.equal(taskScene.look.wet, 1, 'the media is wet');
  assert.equal(taskScene.look.dripping, true);
  show(9);
  assert.equal(taskScene.look.water, 0, 'the tap is off');
  show(10);
  assert.equal(taskScene.parts.get('filter').place, 'rack');
  assert.equal(taskScene.look.dripping, true, 'a wet filter drips on the rack');
  show(11);
  assert.equal(taskScene.look.air, 1, 'air moves over the rack');
  assert.equal(taskScene.look.wet, 0);
  show(12);
  assert.equal(taskScene.look.air, 0, 'drying is over once the learner has confirmed it');
  show(13);
  assert.equal(taskScene.parts.get('filter').place, 'tank');
  assert.equal(taskScene.look.dripping, false);
});

test('the air-drying preview shows moving air for the whole step even before the state changes', () => {
  const { taskScene } = mountScene();
  taskScene.applyStep(stateAfter(10), { instant: true });
  assert.equal(taskScene.look.air, 0);
  taskScene.showEffect({ name: 'dry', progress: 0.1 });
  taskScene.update(0.5, 1000, false);
  assert.ok(taskScene.look.air > 0, 'the air starts at once');
  taskScene.showEffect(null);
  taskScene.update(10, 2000, false);
  assert.equal(taskScene.look.air, 0);
});

test('changes glide in normal motion and jump with reduced motion', () => {
  const { taskScene } = mountScene();
  taskScene.applyStep(stateAfter(7), { instant: true });
  taskScene.applyStep(stateAfter(8), { instant: false });
  assert.equal(taskScene.look.dust, 1);
  taskScene.update(0.1, 100, false);
  assert.ok(taskScene.look.dust < 1 && taskScene.look.dust > 0, 'the dust washes off slowly');
  taskScene.update(0.1, 200, true);
  assert.equal(taskScene.look.dust, 0, 'reduced motion: no glide');
  assert.equal(taskScene.look.wet, 1);
});

test('the scene of every step frees everything it made', () => {
  const frames = [plan.frames[0].from, ...plan.frames.map((frame) => frame.to)];
  frames.forEach((state, index) => {
    const { scene, tracker, taskScene } = mountScene();
    taskScene.applyStep(plan.frames[Math.max(0, index - 1)].from, { instant: true });
    taskScene.applyStep(state, { instant: false });
    taskScene.showEffect({ name: 'dry', progress: 0.5 });
    for (let i = 0; i < 12; i += 1) {
      taskScene.update(0.05, i * 50, false);
    }
    assert.ok(tracker.counts().geometries > 20, 'the scene made real geometry');
    taskScene.dispose();
    tracker.disposeAll();
    const left = tracker.counts();
    assert.deepEqual([left.geometries, left.materials, left.textures, left.objects, left.disposables], [0, 0, 0, 0, 0], `step ${index} leaves nothing behind`);
    assert.ok(left.disposed > 20);
    assert.equal(scene.children.length, 0, 'nothing stays in the scene');
  });
});

// ---- the rules ---------------------------------------------------------------------------------------------------------
test('water, rinsing, racking and refitting follow the reference order, and a wrong order is refused with a reason', () => {
  assert.match(refused(stateAfter(3), { type: 'tap' }), /remove and inspect/);
  assert.match(refused(stateAfter(4), { type: 'wash' }), /checklist/);
  assert.match(refused(stateAfter(5), { type: 'inspect', choice: 'paper' }), /paper|washable|approved/i);
  assert.match(refused(stateAfter(6), { type: 'wash' }), /turn on clean water/);
  assert.match(refused(stateAfter(7), { type: 'rack' }), /checklist/);
  assert.match(refused(stateAfter(8), { type: 'rack' }), /tap off/);
  assert.match(refused(stateAfter(10), { type: 'fit' }), /checklist/);
  assert.match(refused(stateAfter(11), { type: 'confirm-dry', choice: 'wet' }), /wet filter|air dry/);
  assert.match(refused(stateAfter(12), { type: 'secure', clip: 'left' }), /checklist|refitting/i);
  assert.match(refused(stateAfter(13), { type: 'secure', clip: 'left' }), /checklist|refitting/i);
  assert.equal(stateAfter(16).complete, true);
});

test('the scene allows each part only in the step that needs it', () => {
  const { taskScene } = mountScene();
  const can = (count, id) => taskScene.canGrab(stateAfter(count), id);
  assert.equal(can(0, 'filter'), false);
  assert.equal(can(0, 'plug'), true);
  assert.equal(can(4, 'filter'), true, 'lift the filter to the tray');
  assert.equal(can(4, 'tap'), false, 'no water before the filter has been checked');
  assert.equal(can(5, 'filter'), false, 'checking is answered on the buttons');
  assert.equal(can(6, 'tap'), true);
  assert.equal(can(6, 'filter'), false, 'the filter waits for the water');
  assert.equal(can(7, 'filter'), true);
  assert.equal(can(7, 'tap'), false);
  assert.equal(can(8, 'tap'), true, 'tap off before the rack');
  assert.equal(can(8, 'filter'), false);
  assert.equal(can(9, 'filter'), true);
  assert.equal(can(11, 'filter'), false, 'not before it is confirmed dry');
  assert.equal(can(12, 'filter'), true);
  assert.equal(can(16, 'filter'), false);
  assert.equal(taskScene.targetPart(stateAfter(6)), 'tap');
  assert.equal(taskScene.targetPart(stateAfter(7)), 'filter');
  assert.equal(taskScene.targetZone(stateAfter(7)), 'sink');
  assert.equal(taskScene.targetZone(stateAfter(9)), 'rack');
  assert.equal(taskScene.targetZone(stateAfter(12)), 'machine');
  assert.equal(taskScene.targetZone(stateAfter(4)), 'tray');
  assert.equal(taskScene.targetPart(stateAfter(5)), null);
});

// ---- practice ----------------------------------------------------------------------------------------------------------
function createRun(taskScene, extra = {}) {
  const events = [];
  const hints = [];
  let state = extra.start ?? initialPractice(plan);
  let picked = null;
  const world = { pickPart: () => picked, pointAt: ({ x, y }, depth) => [x / 1000, y / 1000, depth] };
  const interaction = createPracticeInteraction({
    scene: taskScene,
    world,
    getState: () => state,
    getActions: () => practiceActions(plan, state),
    validate: (action) => { const next = reducePractice(state, action, plan); return isRejected(next) ? { ok: false, reason: next.reason } : { ok: true }; },
    emit: (action) => { events.push(action); state = reducePractice(state, action, plan); },
    hint: (text) => hints.push(text),
  });
  return { interaction, events, hints, state: () => state, pick: (id) => { picked = id; } };
}
const px = (point) => ({ x: point[0] * 1000, y: point[1] * 1000 });
const centre = (zone) => px([(zone.x0 + zone.x1) / 2, (zone.y0 + zone.y1) / 2]);

test('the whole task can be done from the keyboard with the step buttons', () => {
  const { taskScene } = mountScene();
  const run = createRun(taskScene);
  for (let i = 0; i < 40 && !run.state().complete; i += 1) {
    const result = run.interaction.keyboard('Enter');
    assert.equal(result.ok, true, `step ${i}: ${result.reason ?? ''}`);
  }
  assert.equal(run.state().complete, true);
  assert.deepEqual(run.events.map((action) => action.type), ORDER);
  const second = createRun(taskScene);
  assert.equal(second.interaction.keyboard('9').ok, false, 'a number with no button does nothing');
});

test('a digit key picks that button, including the wrong answer, which the rules refuse', () => {
  const { taskScene } = mountScene();
  const run = createRun(taskScene, { start: stateAfter(5) });
  const result = run.interaction.keyboard('2');
  assert.equal(result.ok, false);
  assert.match(result.reason, /paper|washable|approved/i);
  assert.equal(run.events.length, 0);
  assert.equal(run.state().phase, 'inspect');
});

test('the whole task can be done by dragging the parts and pressing the tap and the clips', () => {
  const { taskScene } = mountScene();
  const run = createRun(taskScene);
  let down = 0;
  for (let i = 0; i < 40 && !run.state().complete; i += 1) {
    const state = run.state();
    const id = taskScene.targetPart(state);
    if (!id) {
      assert.equal(run.interaction.keyboard('Enter').ok, true);
      continue;
    }
    run.pick(id);
    down += 1;
    const zone = taskScene.zones[taskScene.targetZone(state)];
    if (taskScene.press.includes(id)) {
      assert.equal(run.interaction.pointerDown(1, { x: 10, y: 10 }), true, id);
      assert.equal(run.interaction.pointerUp(1, { x: 10, y: 10 }).ok, true, id);
    } else if (id === 'plug') {
      run.interaction.pointerDown(1, { x: 0, y: 0 });
      run.interaction.pointerMove(1, { x: 300, y: 0 });
      assert.equal(run.interaction.pointerUp(1, { x: 300, y: 0 }).ok, true);
    } else {
      assert.equal(run.interaction.pointerDown(1, { x: 0, y: 0 }), true, id);
      run.interaction.pointerMove(1, centre(zone));
      assert.ok(taskScene.parts.get(id).held, `${id} follows the pointer`);
      const result = run.interaction.pointerUp(1, centre(zone));
      assert.equal(result.ok, true, `${id}: ${result.reason ?? ''}`);
    }
  }
  assert.equal(run.state().complete, true);
  assert.deepEqual(run.events.map((action) => action.type), ORDER);
  assert.ok(down >= 12);
});

test('dropping the filter in the wrong place, or using a part too early, is refused and changes nothing', () => {
  const { taskScene } = mountScene();
  // step 4: lift the filter to the tray, but drop it over the sink
  const early = createRun(taskScene, { start: stateAfter(4) });
  early.pick('filter');
  assert.equal(early.interaction.pointerDown(1, { x: 0, y: 0 }), true);
  early.interaction.pointerMove(1, centre(taskScene.zones.sink));
  const miss = early.interaction.pointerUp(1, centre(taskScene.zones.sink));
  assert.equal(miss.ok, false);
  assert.match(early.hints.at(-1), /on the tray/);
  assert.equal(early.events.length, 0);
  assert.equal(early.state().filter, 'tank');
  assert.equal(taskScene.parts.get('filter').held, null, 'the filter is let go');
  // rinsing: dropped on the rack instead of in the sink
  const rinse = createRun(taskScene, { start: stateAfter(7) });
  rinse.pick('filter');
  rinse.interaction.pointerDown(1, { x: 0, y: 0 });
  const wrong = rinse.interaction.pointerUp(1, centre(taskScene.zones.rack));
  assert.equal(wrong.ok, false);
  assert.match(rinse.hints.at(-1), /sink/);
  assert.equal(rinse.state().filter, 'tray');
  // the filter is not usable before the tap is on
  const tooSoon = createRun(taskScene, { start: stateAfter(6) });
  tooSoon.pick('filter');
  assert.equal(tooSoon.interaction.pointerDown(1, { x: 0, y: 0 }), false);
  assert.match(tooSoon.hints.at(-1), /tap lever/);
  // the tap before the filter is out of the tank
  const noWater = createRun(taskScene, { start: stateAfter(3) });
  noWater.pick('tap');
  assert.equal(noWater.interaction.pointerDown(1, { x: 0, y: 0 }), false);
  assert.match(noWater.hints.at(-1), /remove and inspect the filter before using water/);
  // an action sent directly in the wrong order is refused by the rules
  const direct = noWater.interaction.act({ type: 'tap' });
  assert.equal(direct.ok, false);
  assert.equal(noWater.events.length, 0);
});

test('the filter cannot be refitted or the tap moved by a drag that ends nowhere useful', () => {
  const { taskScene } = mountScene();
  const run = createRun(taskScene, { start: stateAfter(12) });
  run.pick('filter');
  run.interaction.pointerDown(1, { x: 0, y: 0 });
  const result = run.interaction.pointerUp(1, px([0.9, 0.2]));
  assert.equal(result.ok, false);
  assert.match(run.hints.at(-1), /into the tank/);
  assert.equal(run.state().filter, 'rack');
});

test('the learner is told what each part is, and where it goes', () => {
  const { taskScene } = mountScene();
  assert.equal(taskScene.label('filter'), 'the filter');
  assert.equal(taskScene.label('tap'), 'the tap lever');
  assert.equal(taskScene.label('plug'), 'the plug');
  assert.equal(taskScene.zoneLabel('rack'), 'on the drying rack');
  assert.equal(taskScene.zoneLabel('rest'), 'on the stool');
  assert.deepEqual(taskScene.carry.sort(), ['filter', 'head', 'plug']);
  assert.deepEqual(taskScene.press.sort(), ['clipLeft', 'clipRight', 'tap']);
  assert.ok(taskScene.pickables.length === 6);
});

// ---- the stage ---------------------------------------------------------------------------------------------------------
test('the stage loads this scene for the wet-filter task and frames each step', async () => {
  const frames = new Map();
  let next = 1;
  const renderer = { shadowMap: {}, render() {}, dispose() {}, setPixelRatio() {}, setSize() {} };
  const env = { raf: (cb) => { frames.set(next, cb); next += 1; return next - 1; }, caf: (id) => frames.delete(id), matchMedia: () => dom.media, IntersectionObserver: null, ResizeObserver: null };
  const lifecycle = new Lifecycle();
  const $host = dom.$('#host').empty();
  const stage = await createVacuumStage({ $host, task: plan, frames: plan.frames, lifecycle }, { loadThree: async () => THREE, createRenderer: () => renderer, env });
  assert.ok(stage.scene instanceof WetFilterScene);
  assert.deepEqual(stage.snapshot().focus, resolveFocus('plug'));
  stage.seek(7);
  assert.deepEqual(stage.snapshot().focus, resolveFocus(stage.scene.focusFor(plan.frames[7].from)));
  stage.setPracticeEnabled(true);
  stage.setPracticeState(stateAfter(6));
  assert.equal(stage.snapshot().highlight.part, 'tap');
  stage.setPracticeState(stateAfter(7));
  assert.deepEqual(stage.snapshot().highlight, { part: 'filter', zone: 'sink' });
  const seen = [];
  stage.onPracticeEvent((event) => seen.push(event.action.type));
  stage.setPracticeState(stateAfter(5));
  $host.find('.mc-3d-action').first().trigger('click');
  assert.deepEqual(seen, ['inspect']);
  lifecycle.destroy();
});
