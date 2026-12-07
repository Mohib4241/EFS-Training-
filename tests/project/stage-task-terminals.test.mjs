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
import { UNPLUG_DISTANCE } from '../../Custom-Script/Components/MaintenanceChecklist/Stage/StageScene.js';
import TerminalsScene, { AREAS } from '../../Custom-Script/Components/MaintenanceChecklist/Stage/Tasks/TerminalsTask.js';
import { createVacuumStage } from '../../Custom-Script/Components/MaintenanceChecklist/Stage/VacuumStage.js';

let dom;
before(() => { dom = createDom('<!doctype html><body><div id="host" style="width:900px"></div></body>'); });
after(() => dom.close());

const load = (machine) => buildPlans(JSON.parse(readFileSync(new URL(`../../Data/Maintenance/${machine}.json`, import.meta.url), 'utf8'))).find((plan) => plan.id === 'terminals');
const plan = load('junior-103');

function mount(task = plan) {
  const scene = new THREE.Scene();
  const tracker = new ResourceTracker();
  const taskScene = new TerminalsScene({ task });
  taskScene.mount(THREE, scene, tracker);
  return { scene, tracker, taskScene };
}
const helpersOf = (taskScene) => ({ scripts, anchorAt: (part, place) => taskScene.anchorAt(part, place), places: (state) => taskScene.placesFor(state) });
const finite = (list) => list.every((n) => Number.isFinite(n));

// A practice run with a fake pointer: x/1000 and y/1000 are the world x and y at whatever depth is asked.
function practiceRun(taskScene, startState = initialPractice(plan), { pick = () => null } = {}) {
  const events = [];
  const hints = [];
  let state = startState;
  const interaction = createPracticeInteraction({
    scene: taskScene,
    world: { pickPart: ({ x, y }) => pick(x, y), pointAt: ({ x, y }, depth) => [x / 1000, y / 1000, depth] },
    getState: () => state,
    getActions: () => practiceActions(plan, state),
    validate: (action) => { const next = reducePractice(state, action, plan); return isRejected(next) ? { ok: false, reason: next.reason } : { ok: true }; },
    emit: (action) => { events.push(action); const next = reducePractice(state, action, plan); if (!isRejected(next)) { state = next; } },
    hint: (text) => hints.push(text),
  });
  return { interaction, events, hints, state: () => state };
}

test('the connector task has its own scene with the plug, the mat, the heat mark and three markers', () => {
  const { taskScene } = mount();
  assert.deepEqual(AREAS, plan.areas.map((area) => area.id));
  assert.deepEqual(taskScene.partIds.filter((id) => AREAS.includes(id)), AREAS);
  assert.ok(taskScene.model.plug.getObjectByName('heat-mark'), 'the plug shows a heat mark');
  assert.ok(taskScene.scene.getObjectByName('inspection-mat'));
  assert.deepEqual(taskScene.press, AREAS);
  assert.deepEqual(taskScene.carry, ['plug']);
});

test('unplugged, the plug lies on the mat with its pin face toward the learner and the markers are shown', () => {
  const { taskScene } = mount();
  taskScene.applyStep(initialPractice(plan), { instant: true });
  AREAS.forEach((area) => assert.equal(taskScene.parts.get(area).group.visible, false, 'markers wait until the machine is isolated'));
  const isolated = reducePractice(initialPractice(plan), { type: 'isolate' }, plan);
  taskScene.applyStep(isolated, { instant: true });
  const { group } = taskScene.parts.get('plug');
  const mat = taskScene.scene.getObjectByName('inspection-mat');
  const box = new THREE.Box3().setFromObject(group);
  const top = new THREE.Box3().setFromObject(mat).max.y;
  assert.ok(Math.abs(box.min.y - top) < 0.002, 'the plug rests on the mat, not in it and not floating');
  const faceNormal = new THREE.Vector3(0, 0, -1).applyQuaternion(group.quaternion);
  assert.ok(faceNormal.z > 0.5 && faceNormal.y > 0.3, 'the pins face the viewer and tilt up');
  const cableEnd = new THREE.Vector3(0, -1, 0).applyQuaternion(group.quaternion);
  assert.ok(cableEnd.x < -0.9, 'the cable leaves toward the machine');
  AREAS.forEach((area) => assert.equal(taskScene.parts.get(area).group.visible, true));
  AREAS.forEach((area) => {
    const real = taskScene.anchorNow(area);
    taskScene.anchorAt(area, 'on').forEach((n, k) => assert.ok(Math.abs(n - real[k]) < 1e-6));
  });
});

test('checked markers turn green, and the do-not-use tag appears only when the task is finished', () => {
  const { taskScene } = mount();
  let state = reducePractice(initialPractice(plan), { type: 'isolate' }, plan);
  state = reducePractice(state, { type: 'inspect', area: 'cable' }, plan);
  taskScene.applyStep(state, { instant: true });
  const colour = (area) => taskScene.parts.get(area).group.children[0].material.color.getHexString();
  assert.notEqual(colour('cable'), colour('pins'));
  assert.equal(taskScene.scene.getObjectByName('do-not-use-tag').visible, false);
  ['pins', 'heat'].forEach((area) => { state = reducePractice(state, { type: 'inspect', area }, plan); });
  state = reducePractice(state, { type: 'decide', choice: 'report' }, plan);
  assert.equal(state.complete, true);
  taskScene.applyStep(state, { instant: true });
  assert.equal(taskScene.scene.getObjectByName('do-not-use-tag').visible, true);
  assert.equal(AREAS.map(colour).filter((value) => value === colour('cable')).length, 3, 'all three are done');
  taskScene.applyStep(initialPractice(plan), { instant: true });
  assert.equal(taskScene.scene.getObjectByName('do-not-use-tag').visible, false, 'resetting hides the tag');
});

test('every lesson step gives finite hand poses and a camera focus that keeps its subject in view', () => {
  ['junior-103', 'junior-429'].forEach((machine) => {
    const task = load(machine);
    const { taskScene } = mount(task);
    const demo = buildDemo(task.frames, { script: (frame) => taskScene.script(frame, helpersOf(taskScene)) });
    assert.equal(demo.duration, task.frames.reduce((sum, frame) => sum + frame.durationMs, 0), 'in step with the lesson clock');
    for (let t = 0; t <= demo.duration; t += 61) {
      const sample = sampleDemo(demo, t);
      sample.hands.forEach((hand) => assert.ok(finite(hand.target), `hand ${hand.side} at ${t}`));
      if (sample.held) {
        assert.ok(finite(sample.held.anchor));
      }
    }
    task.frames.forEach((frame, index) => {
      [frame.from, frame.to].forEach((state) => taskScene.applyStep(state, { instant: true }));
      const focus = taskScene.focusFor(frame.from);
      const f = resolveFocus(focus);
      assert.deepEqual(f.c.concat([f.w, f.h]), [...focus.c, focus.w, focus.h], `frame ${index} has a real focus`);
      assert.ok(finite([...f.c, f.w, f.h]));
      [1.6, 1.0].forEach((aspect) => {
        const point = frame.action.type === 'isolate' ? taskScene.anchorAt('plug', 'in') : taskScene.anchorAt(frame.action.area ?? 'heat', 'on');
        assert.ok(inView(focus, aspect, point[0], point[1]), `frame ${index} (${frame.action.type}) keeps its subject in view at aspect ${aspect}`);
      });
    });
  });
});

test('the hand shows the right thing: carry the plug out to the mat, touch each marker, point at the heat mark', () => {
  const { taskScene } = mount();
  const demo = buildDemo(plan.frames, { script: (frame) => taskScene.script(frame, helpersOf(taskScene)) });
  const kinds = demo.steps.map((step) => step.script.kind);
  assert.deepEqual(kinds, ['carry', 'press', 'press', 'press', 'look']);
  assert.deepEqual(demo.steps.slice(1, 4).map((step) => step.script.part), ['pins', 'cable', 'heat']);
  const carry = demo.steps[0].script;
  const end = carry.path.at(-1);
  taskScene.anchorAt('plug', 'out').forEach((n, k) => assert.ok(Math.abs(n - end[k]) < 1e-9));
  assert.equal(demo.steps[4].script.choice, 'report');
  assert.throws(() => taskScene.script({ action: { type: 'inspect', area: 'nowhere' }, from: plan.frames[1].from, to: plan.frames[1].to }, helpersOf(taskScene)), RangeError);
});

test('the scene frees everything it made, at every step, and disposing twice is harmless', () => {
  const states = [initialPractice(plan), ...plan.frames.map((frame) => frame.to)];
  states.forEach((state) => {
    const { taskScene, tracker, scene } = mount();
    taskScene.applyStep(state, { instant: true });
    taskScene.setHighlight(taskScene.targetPart(state), taskScene.targetZone(state));
    taskScene.update(0.016, 100, false);
    assert.ok(tracker.counts().geometries > 10);
    assert.equal(tracker.counts().textures, 3, 'one picture for each marker');
    taskScene.dispose();
    tracker.disposeAll();
    tracker.disposeAll();
    assert.deepEqual(
      { ...tracker.counts(), disposed: 0 },
      { geometries: 0, materials: 0, textures: 0, objects: 0, disposables: 0, disposed: 0 },
    );
    assert.equal(scene.children.length, 0, 'nothing is left in the scene');
  });
});

test('the rules from the reference are enforced in order: isolate, inspect all three, then report', () => {
  const run = practiceRun(mount().taskScene);
  const { interaction } = run;
  assert.equal(interaction.act({ type: 'inspect', area: 'pins' }).ok, false, 'no inspecting before unplugging');
  assert.match(run.hints.at(-1), /Switch off and unplug/);
  assert.equal(interaction.act({ type: 'decide', choice: 'report' }).ok, false, 'no decision before unplugging');
  assert.equal(interaction.act({ type: 'isolate' }).ok, true);
  assert.equal(interaction.act({ type: 'isolate' }).ok, false, 'already unplugged');
  assert.equal(interaction.act({ type: 'decide', choice: 'report' }).ok, false, 'no decision before all three areas');
  assert.match(run.hints.at(-1), /all three/i);
  ['heat', 'pins'].forEach((area) => assert.equal(interaction.act({ type: 'inspect', area }).ok, true, 'any order is allowed'));
  assert.equal(run.state().phase, 'inspect');
  assert.equal(interaction.act({ type: 'inspect', area: 'cable' }).ok, true);
  assert.equal(run.state().phase, 'decide');
  const clear = interaction.act({ type: 'decide', choice: 'clear' });
  assert.equal(clear.ok, false, 'a "no concern" answer can not pass the illustrated defect');
  assert.match(run.hints.at(-1), /heat mark/);
  assert.equal(run.state().complete, false);
  assert.equal(interaction.act({ type: 'decide', choice: 'report' }).ok, true);
  assert.equal(run.state().complete, true);
});

test('pressing the markers works in any order after unplugging, and is refused with a reason before that', () => {
  const { taskScene } = mount();
  const run = practiceRun(taskScene, initialPractice(plan), { pick: (x) => AREAS[x] });
  assert.equal(run.interaction.pointerDown(1, { x: 2, y: 0 }), false, 'a marker can not be used before unplugging');
  assert.match(run.hints.at(-1), /Switch off and unplug first/);
  const isolated = reducePractice(initialPractice(plan), { type: 'isolate' }, plan);
  const second = practiceRun(taskScene, isolated, { pick: (x) => AREAS[x] });
  [2, 0, 1].forEach((x) => {
    second.interaction.pointerDown(1, { x, y: 0 });
    assert.equal(second.interaction.pointerUp(1, { x, y: 0 }).ok, true);
  });
  assert.deepEqual(second.events.map((event) => event.area), ['heat', 'pins', 'cable']);
  assert.equal(second.state().phase, 'decide');
  assert.equal(second.interaction.pointerDown(1, { x: 0, y: 0 }), false, 'a finished area or a finished step can not be pressed again');
  assert.match(second.hints.at(-1), /already checked/);
});

test('the keyboard alone completes the whole task, and a marker digit means that marker', () => {
  const { taskScene } = mount();
  const run = practiceRun(taskScene);
  const { interaction } = run;
  assert.equal(interaction.keyboard('Tab').kind, 'none');
  assert.equal(interaction.keyboard('Enter').ok, true, 'Enter unplugs');
  assert.equal(interaction.keyboard('3').ok, true, 'digit 3 is the heat mark');
  assert.deepEqual(run.events.at(-1), { type: 'inspect', area: 'heat' });
  assert.equal(interaction.keyboard('3').ok, false, 'a done marker is not pressed again');
  assert.equal(interaction.keyboard('1').ok, true);
  assert.deepEqual(run.events.at(-1), { type: 'inspect', area: 'pins' });
  assert.equal(interaction.keyboard(' ').ok, true, 'Space takes the next marker');
  assert.deepEqual(run.events.at(-1), { type: 'inspect', area: 'cable' });
  assert.equal(interaction.keyboard('2').ok, false, 'digit 2 in the decision is "no concern", and it is refused');
  assert.match(run.hints.at(-1), /Do not treat this as a clear inspection/);
  assert.equal(interaction.keyboard('1').ok, true, 'digit 1 is remove from use and report');
  assert.equal(run.state().complete, true);
  assert.equal(interaction.keyboard('Enter').ok, false, 'nothing more to do');
});

test('dragging the plug: far enough and onto the mat unplugs; anywhere else is refused with a hint', () => {
  const { taskScene } = mount();
  const run = practiceRun(taskScene, initialPractice(plan), { pick: () => 'plug' });
  const { interaction } = run;
  assert.equal(interaction.pointerDown(1, { x: -700, y: 250 }), true);
  assert.equal(interaction.holding, 'plug');
  interaction.pointerMove(1, { x: -650, y: 250 });
  const short = interaction.pointerUp(1, { x: -650, y: 250 });
  assert.equal(short.ok, false, 'not pulled far enough');
  assert.match(run.hints.at(-1), /further/);
  interaction.pointerDown(1, { x: -700, y: 250 });
  const wrong = interaction.pointerUp(1, { x: -300, y: 250 });
  assert.equal(wrong.ok, false, 'pulled far but dropped away from the mat');
  assert.match(run.hints.at(-1), /inspection mat/);
  interaction.pointerDown(1, { x: -700, y: 250 });
  const above = interaction.pointerUp(1, { x: 360, y: 900 });
  assert.equal(above.ok, false, 'dropped far above the mat');
  assert.equal(run.events.length, 0, 'the state never changed');
  assert.equal(taskScene.parts.get('plug').held, null, 'the plug is let go after every drop');
  interaction.pointerDown(1, { x: -700, y: 250 });
  interaction.pointerMove(1, { x: 360, y: 20 });
  const ok = interaction.pointerUp(1, { x: 360, y: 20 });
  assert.equal(ok.ok, true);
  assert.deepEqual(run.events, [{ type: 'isolate' }]);
  assert.ok(taskScene.pointInZone('mat', [0.36, 0.02, 0.2]));
  assert.ok(UNPLUG_DISTANCE > 0);
});

test('a marker is pressed, not dragged: moving it away from the press does nothing', () => {
  const { taskScene } = mount();
  const isolated = reducePractice(initialPractice(plan), { type: 'isolate' }, plan);
  const run = practiceRun(taskScene, isolated, { pick: () => 'pins' });
  run.interaction.pointerDown(1, { x: 0, y: 0 });
  run.interaction.pointerMove(1, { x: 80, y: 80 });
  assert.equal(run.interaction.pointerUp(1, { x: 80, y: 80 }).ok, false);
  assert.equal(run.events.length, 0);
  assert.equal(run.interaction.holding, null);
});

test('the highlight points at the plug and the mat first, then at the next unchecked marker', () => {
  const { taskScene } = mount();
  const start = initialPractice(plan);
  assert.equal(taskScene.targetPart(start), 'plug');
  assert.equal(taskScene.targetZone(start), 'mat');
  let state = reducePractice(start, { type: 'isolate' }, plan);
  assert.equal(taskScene.targetPart(state), 'pins');
  assert.equal(taskScene.targetZone(state), null);
  state = reducePractice(state, { type: 'inspect', area: 'pins' }, plan);
  assert.equal(taskScene.targetPart(state), 'cable');
  ['cable', 'heat'].forEach((area) => { state = reducePractice(state, { type: 'inspect', area }, plan); });
  assert.equal(taskScene.targetPart(state), null);
  assert.match(taskScene.label('pins'), /marker 1 · pins and casing/);
  assert.equal(taskScene.zoneLabel('mat'), 'on the inspection mat');
  // the target marker pulses for a short time and then the frame loop is free to stop
  taskScene.applyStep(reducePractice(start, { type: 'isolate' }, plan), { instant: true });
  taskScene.setHighlight('pins', null);
  let guard = 0;
  while (taskScene.update(0.1, guard * 100, false) && guard < 100) {
    guard += 1;
  }
  assert.ok(guard > 3 && guard < 40, 'the pulse is short');
});

// ---- the real stage loads this scene for the task -----------------------------------------------------------------------
function harness() {
  dom.media.matches = false;
  const frames = new Map();
  let next = 1;
  let stamp = 0;
  const renderer = { renders: 0, disposed: 0, shadowMap: {}, render() { this.renders += 1; }, dispose() { this.disposed += 1; }, setPixelRatio() {}, setSize() {}, clearDepth() {} };
  const env = { raf: (cb) => { frames.set(next, cb); next += 1; return next - 1; }, caf: (id) => frames.delete(id), matchMedia: () => dom.media, IntersectionObserver: null, ResizeObserver: null };
  const flush = (count = 400, step = 40) => {
    for (let i = 0; i < count && frames.size > 0; i += 1) {
      const [id, cb] = [...frames][0];
      frames.delete(id);
      stamp += step;
      cb(stamp);
    }
  };
  return { renderer, env, flush };
}

test('the stage uses the connector scene: it plays every step, switches to practice and leaves nothing behind', async () => {
  const run = harness();
  const lifecycle = new Lifecycle();
  const stage = await createVacuumStage({ $host: dom.$('#host').empty(), task: plan, frames: plan.frames, lifecycle }, {
    loadThree: async () => THREE, createRenderer: () => run.renderer, env: run.env,
  });
  assert.ok(stage.scene instanceof TerminalsScene, 'the registry gives the terminals task its own scene');
  plan.frames.forEach((_frame, index) => {
    stage.seek(index);
    const shot = stage.snapshot();
    assert.equal(shot.frameIndex, index);
    assert.ok(finite([...shot.focus.c, shot.focus.w, shot.focus.h]));
  });
  stage.seek(0);
  stage.play();
  run.flush(500);
  assert.ok(run.renderer.renders > 5);
  const events = [];
  stage.onPracticeEvent((event) => events.push(event));
  stage.setPracticeEnabled(true);
  stage.setPracticeState(initialPractice(plan));
  assert.equal(stage.snapshot().highlight.part, 'plug');
  assert.equal(stage.snapshot().highlight.zone, 'mat');
  lifecycle.destroy();
  assert.equal(run.renderer.disposed, 1);
});
