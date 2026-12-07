import test from 'node:test';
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
import { resolveFocus } from '../../Custom-Script/Components/MaintenanceChecklist/Stage/StageLayout.js';
import { createPracticeInteraction } from '../../Custom-Script/Components/MaintenanceChecklist/Stage/TaskScene.js';
import { createVacuumStage } from '../../Custom-Script/Components/MaintenanceChecklist/Stage/VacuumStage.js';
import FilterScene from '../../Custom-Script/Components/MaintenanceChecklist/Stage/Tasks/FilterTask.js';

const load = (id) => buildPlans(JSON.parse(readFileSync(new URL(`../../Data/Maintenance/${id}.json`, import.meta.url), 'utf8')));
const plan = load('junior-103').find((item) => item.id === 'filter');
const cagedPlan = load('junior-429').find((item) => item.id === 'wet-filter');

function mount(task = plan) {
  const scene = new THREE.Scene();
  const tracker = new ResourceTracker();
  const taskScene = new FilterScene({ task });
  taskScene.mount(THREE, scene, tracker);
  return { scene, tracker, taskScene };
}
const helpersOf = (taskScene) => ({ scripts, anchorAt: (part, place) => taskScene.anchorAt(part, place), places: (state) => taskScene.placesFor(state) });
const accept = (state, action) => {
  const next = reducePractice(state, action, plan);
  assert.ok(!isRejected(next), `${JSON.stringify(action)} was refused: ${next.reason}`);
  return next;
};

// A fake pointer: the screen is a flat map where one pixel is a millimetre, so a part and a zone can be reached by number.
function practice(taskScene, start = initialPractice(plan)) {
  const run = { state: start, events: [], hints: [] };
  let at = null;
  run.interaction = createPracticeInteraction({
    scene: taskScene,
    world: { pickPart: () => at, pointAt: ({ x, y }, depth) => [x / 1000, y / 1000, depth] },
    getState: () => run.state,
    getActions: () => practiceActions(plan, run.state),
    validate: (action) => { const next = reducePractice(run.state, action, plan); return isRejected(next) ? { ok: false, reason: next.reason } : { ok: true }; },
    emit: (action) => { run.events.push(action); run.state = reducePractice(run.state, action, plan); },
    hint: (text) => run.hints.push(text),
  });
  run.drag = (part, [fx, fy], [tx, ty]) => {
    at = part;
    const down = run.interaction.pointerDown(1, { x: fx, y: fy });
    run.interaction.pointerMove(1, { x: tx, y: ty });
    const up = run.interaction.pointerUp(1, { x: tx, y: ty });
    at = null;
    return { down, up };
  };
  run.press = (part) => {
    at = part;
    const down = run.interaction.pointerDown(1, { x: 5, y: 5 });
    const up = run.interaction.pointerUp(1, { x: 5, y: 5 });
    at = null;
    return { down, up };
  };
  run.into = (part, zone) => {
    const area = taskScene.zones[zone];
    return run.drag(part, [0, 400], [((area.x0 + area.x1) / 2) * 1000, ((area.y0 + area.y1) / 2) * 1000]);
  };
  return run;
}

test('every step of the lesson gives finite hands, a real camera focus and a clean picture of the machine', () => {
  [plan, cagedPlan].forEach((task) => {
    const { taskScene } = mount(task);
    const demo = buildDemo(task.frames, { script: (frame) => taskScene.script(frame, helpersOf(taskScene)) });
    assert.equal(demo.duration, task.frames.reduce((sum, frame) => sum + frame.durationMs, 0), 'the picture keeps pace with the lesson clock');
    for (let t = 0; t <= demo.duration; t += 83) {
      const sample = sampleDemo(demo, t);
      assert.equal(sample.hands.length, 2);
      sample.hands.forEach((hand) => hand.target.forEach((n) => assert.ok(Number.isFinite(n), `${task.id} at ${t}`)));
      sample.held?.anchor.forEach((n) => assert.ok(Number.isFinite(n)));
    }
    task.frames.forEach((frame, index) => {
      [frame.from, frame.to].forEach((state) => {
        taskScene.applyStep(state, { instant: true });
        taskScene.update(0.016, 1, true);
        const focus = taskScene.focusFor(state);
        const resolved = resolveFocus(focus);
        assert.deepEqual(resolved, typeof focus === 'string' ? resolved : { c: focus.c, w: focus.w, h: focus.h }, `frame ${index} has a real focus`);
        assert.ok(resolved.w > 0 && resolved.h > 0 && resolved.c.every(Number.isFinite));
        taskScene.parts.forEach((part) => part.group.position.toArray().forEach((n) => assert.ok(Number.isFinite(n), `${part.id} in frame ${index}`)));
      });
    });
  });
});

test('every lesson step uses the hands the data describes: the filter is carried, the tap is pressed, the checks are pointed at', () => {
  const { taskScene } = mount();
  const kinds = Object.fromEntries(plan.frames.map((frame) => [frame.action.type, taskScene.script(frame, helpersOf(taskScene))?.kind]));
  assert.equal(kinds.remove, 'carry');
  assert.equal(kinds.wash, 'carry');
  assert.equal(kinds.rack, 'carry');
  assert.equal(kinds.fit, 'carry');
  assert.equal(kinds.tap, 'press');
  assert.equal(kinds.inspect, 'look');
  assert.equal(kinds['confirm-dry'], 'look');
  assert.equal(kinds.dry, 'effect');
  assert.equal(kinds.isolate, 'carry', 'the shared steps still work');
  assert.equal(kinds.unclip, 'press');
});

test('the filter, the water and the dust follow the practice state', () => {
  const { taskScene } = mount();
  const at = (phaseAction) => plan.frames.find((frame) => frame.action.type === phaseAction);
  taskScene.applyStep(initialPractice(plan), { instant: true });
  assert.equal(taskScene.visuals.filterVisible, false, 'the closed machine hides the filter');
  taskScene.applyStep(at('remove').to, { instant: true });
  assert.equal(taskScene.visuals.filterVisible, true);
  assert.equal(taskScene.parts.get('filter').place, 'tray');
  assert.equal(taskScene.visuals.dust, 1, 'a dusty filter');
  taskScene.applyStep(at('tap').to, { instant: true });
  assert.equal(taskScene.parts.get('tap').place, 'on', 'the lever turns with the water');
  assert.equal(taskScene.visuals.water, 1);
  taskScene.applyStep(at('wash').to, { instant: true });
  assert.equal(taskScene.parts.get('filter').place, 'sink');
  assert.equal(taskScene.visuals.dust, 0, 'the rinse washes the dust off');
  assert.equal(taskScene.visuals.wet, 1, 'the filter is wet');
  taskScene.applyStep(at('rack').to, { instant: true });
  assert.equal(taskScene.visuals.water, 0, 'the tap is off');
  taskScene.applyStep(at('dry').to, { instant: true });
  assert.equal(taskScene.visuals.air, 1, 'air moves over the rack during the drying preview');
  assert.equal(taskScene.visuals.wet, 0);
  taskScene.applyStep(at('confirm-dry').to, { instant: true });
  assert.equal(taskScene.visuals.air, 0);
  taskScene.applyStep(at('fit').to, { instant: true });
  assert.equal(taskScene.parts.get('filter').place, 'tank');
});

test('the drying preview of the lesson shows moving air even before the state changes, and stops with it', () => {
  const { taskScene } = mount();
  taskScene.applyStep(plan.frames.find((frame) => frame.action.type === 'dry').from, { instant: true });
  taskScene.showEffect({ name: 'dry', progress: 0.1 });
  for (let i = 0; i < 40; i += 1) {
    taskScene.update(0.05, i * 0.05, false);
  }
  assert.ok(taskScene.visuals.air > 0.9);
  taskScene.showEffect(null);
  taskScene.applyStep(plan.frames.find((frame) => frame.action.type === 'confirm-dry').to, { instant: true });
  for (let i = 0; i < 80; i += 1) {
    taskScene.update(0.05, i * 0.05, false);
  }
  assert.ok(taskScene.visuals.air < 0.01);
});

test('the scene frees everything it made, for the plain and the caged filter', () => {
  [plan, cagedPlan].forEach((task) => {
    const { scene, tracker, taskScene } = mount(task);
    plan.frames.forEach((frame) => {
      taskScene.applyStep(frame.to, { instant: true });
      taskScene.update(0.016, 2, false);
    });
    const live = tracker.counts();
    assert.ok(live.geometries > 20 && live.materials > 5, 'the scene made real geometry');
    taskScene.dispose();
    tracker.disposeAll();
    const counts = tracker.counts();
    assert.deepEqual([counts.geometries, counts.materials, counts.textures, counts.objects], [0, 0, 0, 0]);
    assert.equal(scene.children.length, 0, 'nothing is left in the scene');
  });
});

test('the caged filter is a different shape held at a different rim', () => {
  const plain = mount(plan).taskScene;
  const caged = mount(cagedPlan).taskScene;
  assert.equal(plain.caged, false);
  assert.equal(caged.caged, true);
  assert.notDeepEqual(plain.anchorAt('filter', 'tank'), caged.anchorAt('filter', 'tank'));
});

test('the rules of the reference are enforced in order: water only after the filter is out and checked', () => {
  const { taskScene } = mount();
  let state = initialPractice(plan);
  const early = practice(taskScene, state);
  const blocked = early.press('tap');
  assert.equal(blocked.down, false, 'the tap cannot be used at the start');
  assert.ok(early.hints.at(-1).length > 0);
  assert.equal(isRejected(reducePractice(state, { type: 'tap' }, plan)), true, 'the rule refuses water before the filter is out');
  state = ['isolate', 'unclip-left', 'unclip-right', 'open', 'remove'].reduce((current, key) => {
    const action = key.startsWith('unclip') ? { type: 'unclip', clip: key.split('-')[1] } : { type: key };
    return accept(current, action);
  }, state);
  assert.equal(taskScene.canGrab(state, 'filter'), false, 'the filter cannot be lifted again before it is checked');
  assert.equal(taskScene.canGrab({ ...state, phase: 'remove' }, 'filter'), true);
  assert.equal(taskScene.blockedHint(state, 'filter'), 'This step is a check. Use the buttons under the model.');
  assert.equal(isRejected(reducePractice(state, { type: 'inspect', choice: 'paper' }, plan)), true, 'paper media is never rinsed');
  state = accept(state, { type: 'inspect', choice: 'washable' });
  assert.equal(taskScene.canGrab(state, 'filter'), false, 'the tap comes before the rinse');
  assert.equal(taskScene.targetPart(state), 'tap');
  assert.equal(taskScene.targetZone(state), null);
  state = accept(state, { type: 'tap' });
  assert.equal(taskScene.targetPart(state), 'filter');
  assert.equal(taskScene.targetZone(state), 'sink');
  state = accept(state, { type: 'wash' });
  assert.equal(taskScene.canGrab(state, 'filter'), false, 'the tap must be off before moving the rinsed filter');
  assert.equal(taskScene.blockedHint(state, 'filter'), 'Turn the tap off before moving the filter.');
  state = accept(state, { type: 'tap' });
  assert.equal(taskScene.targetZone(state), 'rack');
  assert.equal(taskScene.canGrab(state, 'filter'), true);
});

test('an invalid drag is refused: a short pull, a wrong place, and a part that is not usable yet', () => {
  const { taskScene } = mount();
  const run = practice(taskScene);
  assert.equal(run.drag('plug', [0, 300], [50, 300]).up.ok, false);
  assert.equal(run.hints.at(-1), 'Pull the plug further away from the socket.');
  assert.deepEqual(run.events, [], 'a short pull changes nothing');
  assert.equal(run.drag('plug', [0, 300], [400, 300]).up.ok, true);
  assert.equal(run.state.isolated, true);
  assert.equal(run.drag('filter', [0, 400], [-500, 100]).down, false, 'the filter is not usable before the head is parked');
  run.state = accept(accept(accept(run.state, { type: 'unclip', clip: 'left' }), { type: 'unclip', clip: 'right' }), { type: 'open' });
  const before = run.events.length;
  const miss = run.drag('filter', [0, 400], [800, 400]);
  assert.equal(miss.up.ok, false, 'the filter dropped away from the tray is refused');
  assert.equal(run.hints.at(-1), 'Lift the filter by its rim and put it on the tray.');
  assert.equal(run.events.length, before);
  assert.equal(run.state.filter, 'tank', 'the filter has not moved');
  assert.equal(taskScene.parts.get('filter').held, null, 'and it is let go');
  assert.equal(run.into('filter', 'tray').up.ok, true);
  assert.equal(run.state.filter, 'tray');
  assert.equal(run.drag('filter', [0, 400], [-500, 100]).down, false, 'the check step is answered on the buttons');
  assert.equal(run.hints.at(-1), 'This step is a check. Use the buttons under the model.');
});

test('the wrong answers are refused with the reason from the rules', () => {
  const { taskScene } = mount();
  const run = practice(taskScene);
  let state = ['isolate', 'unclip-left', 'unclip-right', 'open', 'remove'].reduce((current, key) => accept(current, key.startsWith('unclip') ? { type: 'unclip', clip: key.slice(7) } : { type: key }), initialPractice(plan));
  run.state = state;
  const paper = run.interaction.act({ type: 'inspect', choice: 'paper' });
  assert.equal(paper.ok, false);
  assert.match(paper.reason, /paper media/i);
  state = accept(accept(accept(accept(accept(accept(run.state, { type: 'inspect', choice: 'washable' }), { type: 'tap' }), { type: 'wash' }), { type: 'tap' }), { type: 'rack' }), { type: 'dry' });
  run.state = state;
  const damp = run.interaction.act({ type: 'confirm-dry', choice: 'wet' });
  assert.equal(damp.ok, false);
  assert.match(damp.reason, /wet filter/i);
  assert.equal(run.state.dryConfirmed, false);
});

test('dragging and pressing completes the whole task', () => {
  const { taskScene } = mount();
  const run = practice(taskScene);
  const step = (result, what) => assert.equal(result.up.ok, true, `${what}: ${run.hints.at(-1)}`);
  step(run.drag('plug', [0, 300], [400, 300]), 'unplug');
  step(run.press('clipLeft'), 'left clip');
  step(run.press('clipRight'), 'right clip');
  step(run.into('head', 'rest'), 'park the head');
  step(run.into('filter', 'tray'), 'filter to the tray');
  assert.equal(run.interaction.act({ type: 'inspect', choice: 'washable' }).ok, true);
  step(run.press('tap'), 'tap on');
  assert.equal(run.state.waterOn, true);
  step(run.into('filter', 'sink'), 'rinse');
  step(run.press('tap'), 'tap off');
  step(run.into('filter', 'rack'), 'rack');
  assert.equal(run.interaction.act({ type: 'dry' }).ok, true);
  assert.equal(run.interaction.act({ type: 'confirm-dry', choice: 'dry' }).ok, true);
  step(run.into('filter', 'machine'), 'refit');
  step(run.into('head', 'head'), 'head back');
  step(run.press('clipLeft'), 'lock left');
  step(run.press('clipRight'), 'lock right');
  assert.equal(run.state.complete, true);
  assert.equal(run.state.filter, 'tank');
  assert.equal(run.state.isolated, true, 'the machine stays isolated');
});

test('the keyboard alone completes the whole task', () => {
  const { taskScene } = mount();
  const run = practice(taskScene);
  let guard = 0;
  while (!run.state.complete && guard < 40) {
    const result = run.interaction.keyboard('Enter');
    assert.equal(result.ok, true, `step ${guard}: ${result.reason}`);
    guard += 1;
  }
  assert.equal(run.state.complete, true);
  assert.equal(run.state.filter, 'tank');
  assert.equal(run.events.filter((event) => event.type === 'tap').length, 2, 'the tap was turned on and off');
  // a digit picks that button, so the second answer can be chosen by key
  const second = practice(taskScene, accept(accept(accept(accept(accept(initialPractice(plan), { type: 'isolate' }), { type: 'unclip', clip: 'left' }), { type: 'unclip', clip: 'right' }), { type: 'open' }), { type: 'remove' }));
  assert.equal(second.interaction.keyboard('2').ok, false, 'the second answer on the inspect step is the paper filter');
  assert.match(second.hints.at(-1), /paper/i);
});

test('the stage loads this scene for the filter task and shows every frame without WebGL', async () => {
  const dom = createDom('<!doctype html><body><div id="host" style="width:900px"></div></body>');
  try {
    const lifecycle = new Lifecycle();
    const renderer = { shadowMap: {}, render() {}, dispose() {}, setPixelRatio() {}, setSize() {}, clearDepth() {} };
    const env = { raf: () => 1, caf() {}, matchMedia: () => dom.media, IntersectionObserver: null, ResizeObserver: null };
    const stage = await createVacuumStage({ $host: dom.$('#host'), task: plan, frames: plan.frames, lifecycle }, { loadThree: async () => THREE, createRenderer: () => renderer, env });
    assert.ok(stage.scene instanceof FilterScene);
    plan.frames.forEach((_, index) => {
      stage.seek(index);
      assert.equal(stage.snapshot().frameIndex, index);
    });
    lifecycle.destroy();
  } finally {
    dom.close();
  }
});
