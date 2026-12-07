import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createDom } from './helpers/dom.mjs';
import Lifecycle from '../../Custom-Script/Components/Shared/Lifecycle.js';
import { assertStage } from '../../Custom-Script/Components/MaintenanceChecklist/StageContract.js';
import { buildPlans } from '../../Custom-Script/Components/MaintenanceChecklist/TaskPlan.js';
import { initialPractice, practiceActions, reducePractice } from '../../Custom-Script/Components/MaintenanceChecklist/PracticeState.js';
import { isRejected } from '../../Custom-Script/Components/MaintenanceChecklist/Tasks/Common.js';
import { buildDemo, frameAt, sampleDemo, scripts, staticTime } from '../../Custom-Script/Components/MaintenanceChecklist/Stage/DemoSampler.js';
import { POSES, POSE_NAMES, poseLandmarks } from '../../Custom-Script/Components/MaintenanceChecklist/Stage/HandPoses.js';
import { CHAINS, REST, createHandRig } from '../../Custom-Script/Components/MaintenanceChecklist/Stage/HandRig.js';
import { contactPoint, handOrientation, orientationForBlend, placeAtContact } from '../../Custom-Script/Components/MaintenanceChecklist/Stage/HandPlacement.js';
import { FOCUS, MACHINE_BOX, cameraPose, fitFocus, glideFocus, inView, isPhone, resolveFocus, tileModel } from '../../Custom-Script/Components/MaintenanceChecklist/Stage/StageLayout.js';
import TaskScene, { anchorPoint, createPracticeInteraction, pose } from '../../Custom-Script/Components/MaintenanceChecklist/Stage/TaskScene.js';
import VacuumScene, { UNPLUG_DISTANCE } from '../../Custom-Script/Components/MaintenanceChecklist/Stage/StageScene.js';
import ResourceTracker from '../../Custom-Script/Components/Shared/ResourceTracker.js';
import { createVacuumStage, registerTaskScene } from '../../Custom-Script/Components/MaintenanceChecklist/Stage/VacuumStage.js';

let dom;
before(() => { dom = createDom('<!doctype html><body><div id="host" style="width:900px"></div></body>'); });
after(() => dom.close());

const maintenance = JSON.parse(readFileSync(new URL('../../Data/Maintenance/junior-103.json', import.meta.url), 'utf8'));
const plans = Object.fromEntries(buildPlans(maintenance).filter((plan) => plan.kind === 'lesson').map((plan) => [plan.id, plan]));

// ---- DemoSampler -----------------------------------------------------------------------------------------------------
const syntheticFrames = () => [
  { durationMs: 1000, from: { n: 0 }, to: { n: 1 }, action: { type: 'a' } },
  { durationMs: 1500, from: { n: 1 }, to: { n: 2 }, action: { type: 'b' } },
  { durationMs: 800, from: { n: 2 }, to: { n: 3 }, action: { type: 'c' } },
];
const syntheticScript = (frame, index) => [
  scripts.carry({ part: 'plug', from: [0, 0.2, 0], to: [0.4, 0.1, 0], hands: [{ side: 'right', attach: [0, 0, 0] }] }),
  scripts.press({ part: 'clip', point: [0.1, 0.3, 0], side: 'left' }),
  scripts.effect({ name: 'dry' }),
][index % 3] ?? frame;

test('the lesson picture is a pure function of time, so scrubbing in any order shows the same thing', () => {
  const demo = buildDemo(syntheticFrames(), { script: syntheticScript });
  const times = [0, 400, 1200, 2600, 3300, 700, 3299, 5];
  const first = times.map((t) => JSON.stringify(sampleDemo(demo, t)));
  const again = [...times].reverse().map((t) => JSON.stringify(sampleDemo(demo, t))).reverse();
  assert.deepEqual(again, first);
  assert.equal(demo.duration, 3300);
});

test('time before the start and after the end is clamped, and a broken time shows the start', () => {
  const demo = buildDemo(syntheticFrames(), { script: syntheticScript });
  const key = (t) => JSON.stringify(sampleDemo(demo, t));
  assert.equal(key(-500), key(0));
  assert.equal(key(1e9), key(demo.duration));
  assert.equal(key(Number.NaN), key(0));
  assert.equal(sampleDemo(demo, 1e9).index, 2);
  assert.equal(frameAt(demo, 1000), 1);
});

test('a hand carries the part between grabbing and letting go, and the state changes once the action has landed', () => {
  const demo = buildDemo(syntheticFrames(), { script: syntheticScript });
  const before = sampleDemo(demo, 100);
  assert.equal(before.held, null, 'nothing is held before the hand has arrived');
  assert.equal(before.state.n, 0);
  const carrying = sampleDemo(demo, 500);
  assert.equal(carrying.held.part, 'plug');
  assert.ok(carrying.held.anchor[0] > 0 && carrying.held.anchor[0] < 0.4, 'the part is on its way');
  assert.equal(carrying.hands.find((hand) => hand.side === 'right').visible, true);
  assert.equal(carrying.hands.find((hand) => hand.side === 'left').visible, false, 'the hand not needed rests out of view');
  const after = sampleDemo(demo, 900);
  assert.equal(after.state.n, 1);
  const done = sampleDemo(demo, 990);
  assert.equal(done.held, null);
  assert.ok(Math.hypot(...done.hands[0].target.map((v, k) => v - [0.4, 0.1, 0][k])) > 0.05, 'the hand is leaving');
});

test('a hand-free step shows an effect and no hands; a still picture lands on the action', () => {
  const demo = buildDemo(syntheticFrames(), { script: syntheticScript });
  const drying = sampleDemo(demo, 2600);
  assert.equal(drying.effect.name, 'dry');
  assert.ok(drying.hands.every((hand) => !hand.visible));
  const t = staticTime(demo, 1);
  assert.equal(sampleDemo(demo, t).state.n, 2, 'the still picture shows the step after its action');
  assert.equal(sampleDemo(demo, t).index, 1);
});

test('a demonstration is refused for broken frames, scripts and poses', () => {
  assert.throws(() => buildDemo([], { script: () => null }), RangeError);
  assert.throws(() => buildDemo([{ durationMs: 0, from: {}, to: {} }], { script: () => null }), RangeError);
  assert.throws(() => buildDemo(syntheticFrames(), {}), TypeError);
  assert.throws(() => buildDemo(syntheticFrames(), { script: () => ({ kind: 'dance', t: {} }) }), RangeError);
  assert.throws(() => buildDemo(syntheticFrames(), { script: () => scripts.press({ point: [0, 0, 0], pose: 'wave' }) }), RangeError);
  assert.throws(() => scripts.press({ point: [0, 0, Number.NaN] }), RangeError);
  assert.throws(() => scripts.carry({ part: 'x', from: [0, 0, 0], to: [1, 1, 1], hands: [] }), RangeError);
  assert.throws(() => scripts.press({ point: [0, 0, 0], side: 'middle' }), RangeError);
  assert.throws(() => buildDemo(syntheticFrames(), { script: () => null, scale: -1 }), RangeError);
});

// ---- hands ---------------------------------------------------------------------------------------------------------
const lengthsOf = (landmarks) => Object.fromEntries(Object.entries(CHAINS).map(([name, chain]) => [name, [0, 1, 2].map((i) => Math.hypot(
  landmarks[chain[i + 1] * 3] - landmarks[chain[i] * 3], landmarks[chain[i + 1] * 3 + 1] - landmarks[chain[i] * 3 + 1], landmarks[chain[i + 1] * 3 + 2] - landmarks[chain[i] * 3 + 2]))]));

test('every hand pose gives 21 finite landmarks and keeps the bones the length of a real hand', () => {
  const rest = lengthsOf(REST.flat());
  POSE_NAMES.forEach((name) => {
    const landmarks = poseLandmarks([[name, 1]]);
    assert.equal(landmarks.length, 63);
    assert.ok(landmarks.every(Number.isFinite), `${name} has a broken number`);
    const lengths = lengthsOf(landmarks);
    Object.keys(rest).forEach((finger) => rest[finger].forEach((length, i) => assert.ok(Math.abs(lengths[finger][i] - length) < 1e-6, `${name} ${finger} bone ${i} changed length`)));
  });
});

test('blended poses stay finite, a pinch closes thumb and finger, a point keeps the index straight and the others curled', () => {
  const blend = poseLandmarks([['relaxed', 0.35], ['pinch', 0.65]]);
  assert.ok(blend.every(Number.isFinite));
  const tip = (landmarks, i) => [landmarks[i * 3], landmarks[i * 3 + 1], landmarks[i * 3 + 2]];
  const pinch = poseLandmarks([['pinch', 1]]);
  assert.ok(Math.hypot(...tip(pinch, 4).map((v, k) => v - tip(pinch, 8)[k])) < 0.012, 'thumb and index meet in a pinch');
  const open = poseLandmarks([['open', 1]]);
  assert.ok(Math.hypot(...tip(open, 4).map((v, k) => v - tip(open, 8)[k])) > 0.03, 'they are apart in an open hand');
  const point = poseLandmarks([['point', 1]]);
  assert.ok(tip(point, 8)[1] > tip(point, 12)[1] + 0.05, 'the index reaches further than the curled middle finger');
  assert.throws(() => poseLandmarks([['wave', 1]]), RangeError);
  assert.throws(() => poseLandmarks([['open', -1]]), RangeError);
  assert.throws(() => poseLandmarks([]), RangeError);
  assert.equal(Object.keys(POSES).length, POSE_NAMES.length);
});

test('placing a hand gives a finite transform for every pose and both hands, with the contact point on the target', () => {
  ['left', 'right'].forEach((side) => {
    POSE_NAMES.forEach((name) => {
      const blend = [[name, 1]];
      const calls = [];
      const rig = { chirality: side, pose: (landmarks) => calls.push(['pose', landmarks.length]), place: (p, q, s) => calls.push(['place', p, q, s]) };
      const target = [0.12, 0.3, 0.05];
      const placed = placeAtContact(rig, { blend, target });
      [...placed.position, ...placed.quaternion, placed.scale].forEach((n) => assert.ok(Number.isFinite(n), `${side} ${name}`));
      assert.ok(Math.abs(Math.hypot(...placed.quaternion) - 1) < 1e-9, 'the rotation is a proper rotation');
      assert.equal(calls.length, 2);
      // the contact point, carried by the same rotation, lands on the target
      const q = new THREE.Quaternion(...placed.quaternion);
      const at = new THREE.Vector3(...contactPoint(blend, side)).applyQuaternion(q).add(new THREE.Vector3(...placed.position));
      assert.ok(at.distanceTo(new THREE.Vector3(...target)) < 1e-9, `${side} ${name} contact misses the target`);
    });
  });
  [0, 0.3, -0.45].forEach((pitch) => ['left', 'right'].forEach((side) => {
    const { matrix, quaternion } = handOrientation(side, { pitch, roll: 0.4, yaw: 0.2 });
    const v = new THREE.Vector3(0.3, -0.5, 0.8).applyQuaternion(new THREE.Quaternion(...quaternion));
    const m = new THREE.Vector3(0.3 * matrix[0] - 0.5 * matrix[1] + 0.8 * matrix[2], 0.3 * matrix[3] - 0.5 * matrix[4] + 0.8 * matrix[5], 0.3 * matrix[6] - 0.5 * matrix[7] + 0.8 * matrix[8]);
    assert.ok(v.distanceTo(m) < 1e-9, 'the quaternion and the matrix are the same rotation');
  }));
  assert.ok(orientationForBlend('right', [['grip', 1]]).quaternion.every(Number.isFinite));
});

test('the animated hand follows its pose: every joint lands where the pose says, left and right', () => {
  ['right', 'left'].forEach((side) => {
    const rig = createHandRig(THREE, side);
    ['open', 'pinch', 'point', 'grip'].forEach((name) => {
      const landmarks = poseLandmarks([[name, 1]]);
      rig.pose(landmarks);
      rig.object.updateMatrixWorld(true);
      [1, 2, 3, 5, 6, 7, 9, 10, 13, 17].forEach((joint) => {
        const got = rig.jointPosition(joint);
        const want = new THREE.Vector3(landmarks[joint * 3], landmarks[joint * 3 + 1], landmarks[joint * 3 + 2] * (side === 'left' ? -1 : 1));
        assert.ok(got.distanceTo(want) < 0.004, `${side} ${name} joint ${joint} is ${got.distanceTo(want).toFixed(4)} m off`);
      });
    });
    const position = rig.geometry.getAttribute('position');
    assert.ok(position.array.every(Number.isFinite));
    assert.equal(rig.geometry.index.count % 3, 0);
    assert.ok(Math.max(...rig.geometry.getAttribute('skinIndex').array) < rig.bones.length);
  });
});

// ---- layout --------------------------------------------------------------------------------------------------------
test('every camera framing gives a finite pose that looks at the area and keeps it in view', () => {
  Object.keys(FOCUS).forEach((name) => [0.5, 1, 1.78].forEach((aspect) => {
    const pose3 = cameraPose(name, aspect);
    [...pose3.eye, ...pose3.look, pose3.dist].forEach((n) => assert.ok(Number.isFinite(n), `${name} at ${aspect}`));
    assert.ok(pose3.dist > 0.2 && pose3.dist < 6);
    const f = resolveFocus(name);
    assert.deepEqual(pose3.look, [f.c[0], f.c[1], 0]);
    [[-1, -1], [1, 1], [-1, 1], [1, -1]].forEach(([sx, sy]) => assert.ok(inView(f, aspect, f.c[0] + sx * f.w, f.c[1] + sy * f.h), `${name} corner out of view at ${aspect}`));
  }));
  assert.deepEqual(resolveFocus('nowhere'), resolveFocus('wide'), 'an unknown name shows the wide view');
  assert.deepEqual(resolveFocus({ c: [Number.NaN, 0], w: 1, h: 1 }), resolveFocus('wide'));
  assert.ok(Number.isFinite(cameraPose('wide', 0).dist), 'a broken aspect does not break the camera');
});

test('on a phone the machine always stays in view, whatever the step is about', () => {
  Object.keys(FOCUS).forEach((name) => {
    const fitted = fitFocus(name, { phone: true });
    const aspect = 0.5;
    [[MACHINE_BOX.x0, MACHINE_BOX.y0], [MACHINE_BOX.x1, MACHINE_BOX.y1], [MACHINE_BOX.x0, MACHINE_BOX.y1], [MACHINE_BOX.x1, MACHINE_BOX.y0]]
      .forEach(([x, y]) => assert.ok(inView(fitted, aspect, x, y), `${name}: the machine leaves the view on a phone`));
  });
  assert.deepEqual(fitFocus('plug', { phone: false }), resolveFocus('plug'), 'a wide stage uses the framing as it is');
  assert.equal(isPhone(360), true);
  assert.equal(isPhone(900), false);
  assert.equal(isPhone(0), false);
});

test('the step tiles are numbered, mark the current step, and on a phone show numbers only', () => {
  const steps = [{ id: 'a', label: 'Isolate' }, { id: 'b', label: 'Release' }, { id: 'c', label: 'Open' }];
  const phone = tileModel(steps, 1, { phone: true });
  assert.equal(phone.layout, 'phone');
  assert.deepEqual(phone.tiles.map((tile) => tile.number), [1, 2, 3]);
  assert.deepEqual(phone.tiles.map((tile) => tile.status), ['done', 'current', 'todo']);
  assert.ok(phone.tiles.every((tile) => !tile.showLabel));
  assert.ok(tileModel(steps, 3).tiles.every((tile) => tile.status === 'done' && tile.showLabel), 'a finished task has every step done');
});

test('the camera glides toward its goal, and reduced motion jumps there', () => {
  const goal = resolveFocus('plug');
  let now = resolveFocus('wide');
  let steps = 0;
  for (; steps < 600; steps += 1) {
    const out = glideFocus(now, goal, 1 / 60);
    now = out.focus;
    if (!out.moving) {
      break;
    }
  }
  assert.ok(steps > 5 && steps < 600, 'it takes a moment, and it arrives');
  assert.deepEqual(now, goal);
  assert.deepEqual(glideFocus(resolveFocus('wide'), goal, 1 / 60, true), { focus: goal, moving: false });
});

// ---- scenes and the practice interaction -----------------------------------------------------------------------------
function mountScene(SceneClass = VacuumScene, task = plans.filter) {
  const scene = new THREE.Scene();
  const tracker = new ResourceTracker();
  const taskScene = new SceneClass({ task });
  taskScene.mount(THREE, scene, tracker);
  return { scene, tracker, taskScene };
}

test('the scene puts the machine, the clips, the plug and the head where each practice state says', () => {
  const { taskScene } = mountScene();
  const state = plans.filter.frames.find((frame) => frame.action.type === 'open').to;
  taskScene.applyStep(state, { instant: true });
  const head = taskScene.parts.get('head').group.position;
  assert.ok(head.x > 0.3 && head.y > 0.4, 'the head is parked on the stool');
  assert.equal(taskScene.parts.get('clipLeft').place, 'released');
  assert.equal(taskScene.parts.get('plug').place, 'out');
  taskScene.applyStep(initialPractice(plans.filter), { instant: true });
  assert.deepEqual(taskScene.parts.get('head').group.position.toArray(), [0, 0.4, 0], 'sitting on the tank again');
  assert.equal(taskScene.parts.get('plug').place, 'in');
});

test('the grip point the hands aim for is where the part really is', () => {
  const { taskScene } = mountScene();
  taskScene.applyStep(plans.filter.frames[4].from, { instant: true });
  ['head', 'clipLeft', 'clipRight', 'plug'].forEach((id) => {
    const part = taskScene.parts.get(id);
    const real = taskScene.anchorNow(id);
    const planned = taskScene.anchorAt(id, part.place);
    real.forEach((n, k) => assert.ok(Math.abs(n - planned[k]) < 1e-6, `${id} anchor differs on axis ${k}`));
  });
  assert.deepEqual(anchorPoint([0, 1, 0], pose([1, 2, 3], [Math.PI / 2, 0, 0])).map((n) => Math.round(n * 1e6) / 1e6), [1, 2, 4]);
  assert.throws(() => taskScene.anchorAt('head', 'nowhere'), RangeError);
});

test('every lesson frame of every vacuum task can be turned into hands, and the hands always have finite positions', () => {
  Object.values(plans).forEach((plan) => {
    const { taskScene } = mountScene(VacuumScene, plan);
    const helpers = { scripts, anchorAt: (p, place) => taskScene.anchorAt(p, place), places: (s) => taskScene.placesFor(s) };
    const demo = buildDemo(plan.frames, { script: (frame) => taskScene.script(frame, helpers) });
    assert.equal(demo.duration, plan.frames.reduce((sum, frame) => sum + frame.durationMs, 0), 'the picture keeps pace with the lesson clock');
    for (let t = 0; t <= demo.duration; t += 97) {
      const sample = sampleDemo(demo, t);
      sample.hands.forEach((hand) => hand.target.forEach((n) => assert.ok(Number.isFinite(n), `${plan.id} at ${t}`)));
      assert.equal(sample.hands.length, 2);
    }
  });
});

const createInteractionFor = (taskScene, plan, startState, extra = {}) => {
  const events = [];
  const hints = [];
  const holds = [];
  const original = taskScene.hold.bind(taskScene);
  taskScene.hold = (id, anchor) => {
    holds.push([id, anchor]);
    original(id, anchor);
  };
  let state = startState;
  const world = {
    pickPart: ({ x }) => extra.pick?.(x) ?? null,
    pointAt: ({ x, y }, depth) => [x / 1000, y / 1000, depth],
  };
  const interaction = createPracticeInteraction({
    scene: taskScene,
    world,
    getState: () => state,
    getActions: () => practiceActions(plan, state),
    validate: (action) => { const next = reducePractice(state, action, plan); return isRejected(next) ? { ok: false, reason: next.reason } : { ok: true }; },
    emit: (action) => { events.push(action); const next = reducePractice(state, action, plan); if (!isRejected(next)) { state = next; } },
    hint: (text) => hints.push(text),
  });
  return { interaction, events, hints, holds, state: () => state };
};

test('pulling the plug far enough isolates the machine; a short pull is refused and the plug goes back', () => {
  const { taskScene } = mountScene();
  const plan = plans.filter;
  const run = createInteractionFor(taskScene, plan, initialPractice(plan), { pick: () => 'plug' });
  assert.equal(run.interaction.pointerDown(1, { x: 100, y: 100 }), true);
  assert.equal(run.interaction.holding, 'plug');
  run.interaction.pointerMove(1, { x: 160, y: 100 });
  assert.ok(taskScene.parts.get('plug').held, 'the plug follows the pointer');
  const short = run.interaction.pointerUp(1, { x: 160, y: 100 });
  assert.equal(short.ok, false);
  assert.match(run.hints.at(-1), /further/);
  assert.equal(run.events.length, 0, 'the state did not change');
  assert.equal(taskScene.parts.get('plug').held, null, 'the plug is let go');
  run.interaction.pointerDown(1, { x: 100, y: 100 });
  run.interaction.pointerMove(1, { x: 100 + UNPLUG_DISTANCE * 1000 + 40, y: 100 });
  const long = run.interaction.pointerUp(1, { x: 100 + UNPLUG_DISTANCE * 1000 + 40, y: 100 });
  assert.equal(long.ok, true);
  assert.deepEqual(run.events, [{ type: 'isolate' }]);
  assert.equal(run.state().isolated, true);
});

test('a part that is not needed yet cannot be used: the learner is told what is next, and nothing changes', () => {
  const { taskScene } = mountScene();
  const plan = plans.bag;
  const run = createInteractionFor(taskScene, plan, initialPractice(plan), { pick: (x) => (x < 500 ? 'head' : 'clipLeft') });
  assert.equal(run.interaction.pointerDown(1, { x: 100, y: 0 }), false);
  assert.match(run.hints.at(-1), /next is the plug/);
  assert.equal(run.interaction.pointerDown(1, { x: 900, y: 0 }), false);
  assert.equal(run.interaction.holding, null);
  assert.equal(run.events.length, 0);
});

test('a clip is released with a tap, not with a drag, and the second clip finishes the step', () => {
  const { taskScene } = mountScene();
  const plan = plans.bag;
  let state = initialPractice(plan);
  state = reducePractice(state, { type: 'isolate' }, plan);
  const run = createInteractionFor(taskScene, plan, state, { pick: (x) => (x < 500 ? 'clipLeft' : 'clipRight') });
  run.interaction.pointerDown(1, { x: 100, y: 100 });
  run.interaction.pointerMove(1, { x: 160, y: 100 });
  assert.equal(run.interaction.pointerUp(1, { x: 160, y: 100 }).kind, 'none', 'a drag is not a press');
  assert.equal(run.events.length, 0);
  run.interaction.pointerDown(1, { x: 100, y: 100 });
  assert.equal(run.interaction.pointerUp(1, { x: 102, y: 101 }).ok, true);
  run.interaction.pointerDown(2, { x: 900, y: 100 });
  run.interaction.pointerUp(2, { x: 900, y: 100 });
  assert.deepEqual(run.events, [{ type: 'unclip', clip: 'left' }, { type: 'unclip', clip: 'right' }]);
  assert.equal(run.state().phase, 'open');
});

test('dropping the head on the stool parks it; dropping it anywhere else is a miss with a hint', () => {
  const { taskScene } = mountScene();
  const plan = plans.bag;
  let state = initialPractice(plan);
  ['isolate'].forEach((type) => { state = reducePractice(state, { type }, plan); });
  state = reducePractice(state, { type: 'unclip', clip: 'left' }, plan);
  state = reducePractice(state, { type: 'unclip', clip: 'right' }, plan);
  assert.equal(state.phase, 'open');
  const run = createInteractionFor(taskScene, plan, state, { pick: () => 'head' });
  run.interaction.pointerDown(1, { x: 0, y: 450 });
  const miss = run.interaction.pointerUp(1, { x: 0, y: 100 });
  assert.equal(miss.ok, false);
  assert.match(run.hints.at(-1), /on the stool/);
  run.interaction.pointerDown(1, { x: 0, y: 450 });
  run.interaction.pointerMove(1, { x: 500, y: 500 });
  assert.equal(run.interaction.pointerUp(1, { x: 500, y: 500 }).ok, true);
  assert.deepEqual(run.events, [{ type: 'open' }]);
});

test('an action the practice rules refuse is never sent on, and the learner gets the rules\' reason', () => {
  class Wrong extends VacuumScene {
    get carry() { return []; }

    pressAction() { return { type: 'open' }; }
  }
  const { taskScene } = mountScene(Wrong);
  const plan = plans.bag;
  const run = createInteractionFor(taskScene, plan, initialPractice(plan), { pick: () => 'clipLeft' });
  taskScene.canGrab = () => true;
  run.interaction.pointerDown(1, { x: 1, y: 1 });
  const result = run.interaction.pointerUp(1, { x: 1, y: 1 });
  assert.equal(result.ok, false);
  assert.ok(result.reason.length > 5);
  assert.equal(run.hints.at(-1), result.reason);
  assert.equal(run.events.length, 0);
  assert.equal(run.interaction.act({ type: 'unclip', clip: 'left' }).ok, false, 'releasing a clip before isolating is refused');
  assert.equal(run.interaction.act({ type: 'fly' }).ok, false);
  assert.equal(run.events.length, 0);
});

test('the keyboard does everything the pointer does: a digit picks an action, Enter takes the first, other keys do nothing', () => {
  const { taskScene } = mountScene();
  const plan = plans.terminals;
  const run = createInteractionFor(taskScene, plan, initialPractice(plan));
  assert.equal(run.interaction.keyboard('x').kind, 'none');
  assert.equal(run.interaction.keyboard('Tab').kind, 'none', 'Tab keeps its normal job');
  assert.equal(run.interaction.keyboard('Enter').ok, true);
  assert.deepEqual(run.events, [{ type: 'isolate' }]);
  assert.equal(run.interaction.keyboard('2').ok, true, 'the second marker');
  assert.deepEqual(run.events.at(-1), { type: 'inspect', area: 'cable' });
  assert.equal(run.interaction.keyboard('9').kind, 'none', 'there is no ninth action');
  const bag = plans.bag;
  const blocked = createInteractionFor(taskScene, bag, initialPractice(bag));
  blocked.interaction.act({ type: 'unclip', clip: 'left' });
  assert.equal(blocked.events.length, 0);
  assert.ok(blocked.hints.length > 0, 'a refused key action explains itself');
});

test('a second finger never takes over a drag, and a cancelled touch lets the part go without acting', () => {
  const { taskScene } = mountScene();
  const plan = plans.filter;
  const run = createInteractionFor(taskScene, plan, initialPractice(plan), { pick: () => 'plug' });
  run.interaction.pointerDown(1, { x: 100, y: 100 });
  assert.equal(run.interaction.pointerDown(2, { x: 300, y: 100 }), false);
  assert.equal(run.interaction.pointerUp(2, { x: 700, y: 100 }).kind, 'none');
  assert.equal(run.interaction.holding, 'plug');
  run.interaction.pointerCancel(1);
  assert.equal(run.interaction.holding, null);
  assert.equal(taskScene.parts.get('plug').held, null);
  assert.equal(run.events.length, 0);
});

test('a scene must say how to build itself, and a part cannot be added twice', () => {
  const task = new TaskScene({ task: plans.bag });
  assert.throws(() => task.mount(THREE, new THREE.Scene(), new ResourceTracker()), /build/);
  const { taskScene } = mountScene();
  assert.throws(() => taskScene.addPart('head', { group: new THREE.Group(), places: { a: pose([0, 0, 0]) } }), /already/);
  assert.throws(() => taskScene.addPart('new', { group: new THREE.Group(), places: {} }), RangeError);
});

// ---- the stage ---------------------------------------------------------------------------------------------------------
function createHarness({ reduced = false } = {}) {
  dom.media.matches = reduced;
  const frames = new Map();
  let next = 1;
  let stamp = 0;
  const renderer = {
    renders: 0, disposed: 0, clears: 0, shadowMap: {},
    render() { this.renders += 1; }, dispose() { this.disposed += 1; }, setPixelRatio() {}, setSize() {}, clearDepth() { this.clears += 1; },
  };
  const env = {
    raf: (callback) => { const id = next; next += 1; frames.set(id, callback); return id; },
    caf: (id) => frames.delete(id),
    matchMedia: () => dom.media,
    IntersectionObserver: null,
    ResizeObserver: null,
  };
  const flush = (count = 400, step = 16) => {
    for (let i = 0; i < count && frames.size > 0; i += 1) {
      const [id, callback] = [...frames][0];
      frames.delete(id);
      stamp += step;
      callback(stamp);
    }
    return frames.size === 0;
  };
  return { renderer, env, frames, flush };
}

async function openStage(planId = 'filter', options = {}) {
  const harness = createHarness(options);
  const $host = dom.$('#host').empty();
  const lifecycle = new Lifecycle();
  const plan = plans[planId];
  const stage = await createVacuumStage({ $host, task: plan, frames: plan.frames, lifecycle }, {
    loadThree: async () => THREE, createRenderer: () => harness.renderer, env: harness.env,
  });
  return { ...harness, $host, lifecycle, plan, stage };
}

test('the stage keeps the stage contract and shows the first step with its numbered tiles', async () => {
  const run = await openStage('filter');
  assertStage(run.stage, 'the 3D stage');
  assert.equal(run.$host.find('canvas').length, 1);
  const tiles = run.$host.find('.mc-3d-tile');
  assert.equal(tiles.length, plans.filter.steps.length);
  assert.equal(tiles.filter('[aria-current="step"]').length, 1);
  assert.equal(tiles.filter('[aria-current="step"]').attr('data-index'), '0');
  assert.equal(run.$host.find('.mc-3d-tile-no').first().text(), '1');
  assert.equal(run.stage.snapshot().mode, 'lesson');
  assert.equal(run.$host.find('[data-stage-kind="three"]').length, 1);
  run.lifecycle.destroy();
});

test('the lesson speed changes how fast the hands move, so a frame ends when the lesson player moves on', async () => {
  const progress = async (speed) => {
    const run = await openStage('filter');
    run.stage.setSpeed(speed);
    run.stage.seek(1);
    run.stage.play();
    run.flush(10, 40);
    const { elapsed } = run.stage.snapshot();
    run.lifecycle.destroy();
    return elapsed;
  };
  const normal = await progress(1);
  const fast = await progress(2);
  const slow = await progress(0.5);
  assert.ok(normal > 0);
  assert.ok(Math.abs(fast - normal * 2) < normal * 0.25, 'twice as fast at 2x');
  assert.ok(Math.abs(slow - normal / 2) < normal * 0.25, 'half as fast at 0.5x');
  const run = await openStage('filter');
  run.stage.setSpeed(-3);
  run.stage.setSpeed(Number.NaN);
  assert.equal(run.stage.snapshot().speed, 1, 'a broken speed is ignored');
  run.lifecycle.destroy();
});

test('playing a step moves the hands and the part; pausing holds the picture; the frame loop stops by itself', async () => {
  const run = await openStage('filter');
  run.stage.seek(1);
  const clip = run.stage.scene.parts.get('clipLeft');
  assert.equal(run.stage.snapshot().frameIndex, 1);
  assert.equal(run.stage.snapshot().hands.includes('left'), true, 'the left hand comes in to press the left clip');
  assert.equal(clip.place, 'locked');
  run.stage.play();
  assert.equal(run.$host.find('[data-stage-kind="three"]').attr('data-playing'), 'true');
  run.flush(20, 40);
  const mid = run.stage.snapshot();
  assert.ok(mid.elapsed > 0);
  run.flush(400, 40);
  assert.equal(run.stage.scene.parts.get('clipLeft').place, 'released', 'the clip is released once the press lands');
  const rendered = run.renderer.renders;
  assert.ok(rendered > 5);
  assert.equal(run.frames.size, 0, 'nothing is scheduled when nothing moves');
  run.flush();
  assert.equal(run.renderer.renders, rendered, 'no more frames are drawn');
  const marker = run.stage.rig.scene.getObjectByName('stage-hands').children.find((node) => node.isMesh && node.renderOrder === 90);
  assert.equal(marker.visible, true, 'while a hand is shown, the depth is cleared before it is drawn');
  marker.onBeforeRender(run.renderer);
  assert.equal(run.renderer.clears, 1, 'so the machine never hides the hands');
  run.stage.seek(1);
  run.stage.play();
  run.flush(8, 40);
  run.stage.pause();
  const held = run.stage.snapshot().elapsed;
  run.flush(50, 40);
  assert.equal(run.stage.snapshot().elapsed, held, 'a paused lesson does not move');
  assert.equal(run.stage.snapshot().playing, false);
  run.lifecycle.destroy();
});

test('stepping to another frame shows its framing and marks its tile; a nonsense step is ignored', async () => {
  const run = await openStage('bag');
  const before = run.stage.snapshot().focus;
  run.stage.seek(4);
  const after = run.stage.snapshot();
  assert.notDeepEqual(after.focus, before, 'the camera frames the new step');
  const stepOfFrame = plans.bag.frames[4].step;
  assert.equal(run.$host.find('.mc-3d-tile[aria-current="step"]').attr('data-index'), String(stepOfFrame));
  run.stage.seek(-3);
  assert.equal(run.stage.snapshot().frameIndex, 0, 'a step before the first shows the first');
  run.stage.seek(999);
  assert.equal(run.stage.snapshot().frameIndex, plans.bag.frames.length - 1);
  run.stage.seek(Number.NaN);
  run.stage.seek('2');
  assert.equal(run.stage.snapshot().frameIndex, plans.bag.frames.length - 1, 'broken input changes nothing');
  run.lifecycle.destroy();
});

test('reduced motion shows a still picture of each step and never animates', async () => {
  const run = await openStage('filter', { reduced: true });
  run.stage.seek(1);
  run.stage.play();
  assert.equal(run.stage.snapshot().playing, false, 'play does not start an animation');
  assert.equal(run.stage.snapshot().reduced, true);
  run.flush();
  assert.equal(run.stage.scene.parts.get('clipLeft').place, 'released', 'the still picture shows the clip released');
  const q = run.stage.scene.parts.get('clipLeft').group.rotation.z;
  assert.ok(Math.abs(q - 0.72) < 1e-6, 'it is already in its final position, not on its way');
  assert.equal(run.frames.size, 0);
  const rendered = run.renderer.renders;
  run.flush();
  assert.equal(run.renderer.renders, rendered);
  run.stage.seek(3);
  run.flush();
  assert.equal(run.stage.scene.parts.get('head').place, 'rest');
  assert.deepEqual(run.stage.scene.parts.get('head').group.position.toArray().map((n) => Math.round(n * 100) / 100), [0.5, 0.47, -0.02], 'the head is on the stool, with no gliding');
  run.lifecycle.destroy();
  dom.media.matches = false;
});

test('leaving the page stops the frame loop and frees every resource exactly once', async () => {
  const counts = new Map();
  const wrap = (proto) => {
    const original = proto.dispose;
    proto.dispose = function counted(...args) { counts.set(this, (counts.get(this) ?? 0) + 1); return original.apply(this, args); };
    return () => { proto.dispose = original; };
  };
  const restore = [wrap(THREE.BufferGeometry.prototype), wrap(THREE.Material.prototype), wrap(THREE.Skeleton.prototype)];
  try {
    const run = await openStage('bag');
    run.stage.seek(2);
    run.stage.play();
    run.flush(5, 40);
    assert.ok(run.frames.size > 0, 'the loop is running while the lesson plays');
    const live = [];
    run.stage.rig.scene.traverse((node) => {
      if (node.geometry) { live.push(node.geometry); }
      [node.material].flat().filter(Boolean).forEach((material) => live.push(material));
    });
    assert.ok(live.length > 40);
    const tracked = run.stage.rig.tracker.counts();
    assert.ok(tracked.geometries > 20 && tracked.materials > 10);
    run.lifecycle.destroy();
    assert.equal(run.frames.size, 0, 'no frame is left waiting');
    assert.equal(run.renderer.disposed, 1);
    live.forEach((resource) => assert.equal(counts.get(resource), 1, 'each geometry and material is freed once'));
    const after = run.stage.rig.tracker.counts();
    assert.deepEqual([after.geometries, after.materials, after.textures, after.objects, after.disposables], [0, 0, 0, 0, 0]);
    assert.equal(run.$host.children().length, 0, 'the page markup is gone');
    run.stage.destroy();
    run.lifecycle.destroy();
    assert.equal(run.renderer.disposed, 1, 'destroying twice frees nothing twice');
    const rendered = run.renderer.renders;
    run.stage.play();
    run.stage.seek(1);
    run.flush();
    assert.equal(run.renderer.renders, rendered, 'a destroyed stage draws nothing');
  } finally {
    restore.forEach((undo) => undo());
  }
});

test('a stage that is closed while its 3D library is still loading ends cleanly and draws nothing', async () => {
  const harness = createHarness();
  const lifecycle = new Lifecycle();
  const $host = dom.$('#host').empty();
  let release;
  const slow = new Promise((resolve) => { release = resolve; });
  const pending = createVacuumStage({ $host, task: plans.filter, frames: plans.filter.frames, lifecycle }, {
    loadThree: async () => { await slow; return THREE; }, createRenderer: () => harness.renderer, env: harness.env,
  });
  lifecycle.destroy();
  release();
  const stage = await pending;
  assertStage(stage);
  stage.play();
  assert.equal(harness.renderer.renders, 0);
  assert.equal(harness.frames.size, 0);
  assert.equal($host.children().length, 0);
});

test('a renderer that cannot start gives an error and leaves nothing behind', async () => {
  const lifecycle = new Lifecycle();
  const $host = dom.$('#host').empty();
  await assert.rejects(createVacuumStage({ $host, task: plans.bag, frames: plans.bag.frames, lifecycle }, {
    loadThree: async () => THREE, createRenderer: () => { throw new Error('no WebGL'); }, env: createHarness().env,
  }), /no WebGL/);
  assert.equal($host.children().length, 0);
  await assert.rejects(createVacuumStage({ $host, task: plans.bag, frames: [], lifecycle }, {}), RangeError);
});

test('practice: the buttons under the model do each step, hands go away, and a wrong tap is explained', async () => {
  const run = await openStage('bag');
  const events = [];
  run.stage.onPracticeEvent(({ action }) => events.push(action));
  run.stage.seek(1);
  run.stage.setPracticeEnabled(true);
  assert.equal(run.stage.snapshot().mode, 'practice');
  assert.deepEqual(run.stage.snapshot().hands, [], 'no hands in practice');
  const actions = run.$host.find('.mc-3d-actions');
  assert.equal(actions.prop('hidden'), false);
  const first = initialPractice(plans.bag);
  run.stage.setPracticeState(first);
  const buttons = actions.find('button');
  assert.equal(buttons.length, practiceActions(plans.bag, first).length);
  assert.deepEqual(run.stage.snapshot().highlight, { part: 'plug', zone: null }, 'the part to use next is marked');
  buttons.first().trigger('click');
  assert.deepEqual(events, [{ type: 'isolate' }]);
  run.stage.setPracticeState(reducePractice(first, { type: 'isolate' }, plans.bag));
  assert.equal(run.stage.scene.parts.get('plug').place, 'out', 'the model shows the new state');
  assert.equal(run.$host.find('.mc-3d-tile[aria-current="step"]').attr('data-index'), '1');
  const canvas = run.$host.find('canvas').get(0);
  canvas.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: '1', bubbles: true, cancelable: true }));
  assert.deepEqual(events.at(-1), { type: 'unclip', clip: 'left' }, 'the keyboard takes the first step too');
  canvas.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: '1', ctrlKey: true, bubbles: true }));
  assert.equal(events.length, 2, 'Ctrl+1 keeps its browser job');
  run.stage.setPracticeEnabled(false);
  assert.equal(run.stage.snapshot().mode, 'lesson');
  assert.equal(run.$host.find('.mc-3d-actions').prop('hidden'), true);
  const count = events.length;
  canvas.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: '1', bubbles: true }));
  assert.equal(events.length, count, 'looking at the lesson does not act on the model');
  run.lifecycle.destroy();
});

test('practice: dragging the plug with the pointer isolates the machine; a short drag does not', async () => {
  const run = await openStage('filter');
  const events = [];
  run.stage.onPracticeEvent(({ action }) => events.push(action));
  run.stage.setPracticeEnabled(true);
  run.stage.setPracticeState(initialPractice(plans.filter));
  run.flush();
  const canvas = run.$host.find('canvas').get(0);
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 500, right: 800, bottom: 500 });
  const { camera } = run.stage.rig;
  camera.aspect = 800 / 500;
  camera.updateProjectionMatrix();
  run.stage.rig.invalidate();
  run.flush();
  const project = (point) => { const v = new THREE.Vector3(...point).project(camera); return { x: ((v.x + 1) / 2) * 800, y: ((1 - v.y) / 2) * 500 }; };
  const at = project(run.stage.scene.anchorNow('plug'));
  assert.ok(at.x > 0 && at.x < 800 && at.y > 0 && at.y < 500, 'the plug is on screen');
  const fire = (type, point, id = 1) => {
    const event = new dom.window.MouseEvent(type, { clientX: point.x, clientY: point.y, bubbles: true, cancelable: true, button: 0 });
    Object.assign(event, { pointerId: id, isPrimary: true, pointerType: 'touch' });
    canvas.dispatchEvent(event);
  };
  fire('pointerdown', at);
  fire('pointermove', { x: at.x + 20, y: at.y });
  fire('pointerup', { x: at.x + 20, y: at.y });
  assert.equal(events.length, 0, 'a short pull is refused');
  assert.match(run.stage.snapshot().hint, /further/);
  fire('pointerdown', at);
  assert.equal(run.stage.scene.parts.get('plug').held === null, false, 'the plug is held while dragging');
  fire('pointermove', { x: at.x + 160, y: at.y + 40 });
  fire('pointermove', { x: at.x + 300, y: at.y + 60 });
  fire('pointerup', { x: at.x + 300, y: at.y + 60 });
  assert.deepEqual(events, [{ type: 'isolate' }]);
  run.lifecycle.destroy();
});

test('on a narrow stage the machine stays in view and the steps are small numbered tiles in one row', async () => {
  const run = await openStage('filter');
  run.$host.find('.mc-3d-view').css('width', '360px');
  run.stage.rig.invalidate();
  run.flush();
  const shot = run.stage.snapshot();
  assert.equal(shot.layout, 'phone');
  assert.equal(run.$host.find('[data-stage-kind="three"]').attr('data-layout'), 'phone');
  assert.equal(run.$host.find('.mc-3d-tiles').attr('style'), undefined, 'the row is laid out by the stylesheet, not by inline styles');
  assert.ok(run.$host.find('.mc-3d-tile-label').toArray().every((node) => node.getAttribute('style') === null), 'labels are hidden by the stylesheet');
  [[MACHINE_BOX.x0, MACHINE_BOX.y0], [MACHINE_BOX.x1, MACHINE_BOX.y1]].forEach(([x, y]) => assert.ok(inView(shot.focus, 1, x, y)));
  run.$host.find('.mc-3d-view').css('width', '900px');
  run.stage.rig.invalidate();
  run.flush();
  assert.equal(run.stage.snapshot().layout, 'wide');
  run.lifecycle.destroy();
});

test('a task with its own scene uses it; a task without one still works with the shared scene', async () => {
  class Custom extends VacuumScene {
    focusFor() { return 'inside'; }
  }
  registerTaskScene('bag', async () => ({ default: Custom }));
  const withScene = await openStage('bag');
  assert.ok(withScene.stage.scene instanceof Custom);
  assert.deepEqual(withScene.stage.snapshot().focus, resolveFocus('inside'));
  withScene.lifecycle.destroy();
  registerTaskScene('bag', async () => ({ default: VacuumScene }));
  assert.throws(() => registerTaskScene('', () => {}), TypeError);
  assert.throws(() => registerTaskScene('x', null), TypeError);
  const plain = await openStage('terminals');
  assert.ok(plain.stage.scene instanceof VacuumScene);
  plain.stage.setPracticeEnabled(true);
  plain.stage.setPracticeState(initialPractice(plans.terminals));
  assert.equal(plain.$host.find('.mc-3d-actions button').length, 1, 'the connector task offers its first step');
  plain.lifecycle.destroy();
});
