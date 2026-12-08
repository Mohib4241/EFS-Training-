import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { createDom } from './helpers/dom.mjs';
import Lifecycle from '../../Custom-Script/Components/Shared/Lifecycle.js';
import MaintenancePage, { clearChecklistProgress } from '../../Custom-Script/Components/Shared/MaintenancePage.js';
import { MACHINE_MODULES } from '../../Custom-Script/Config/MachineRegistry.js';
import MaintenanceChecklist from '../../Custom-Script/Components/MaintenanceChecklist/MaintenanceChecklist.js';
import { assertStage } from '../../Custom-Script/Components/MaintenanceChecklist/StageContract.js';
import { resolveStage } from '../../Custom-Script/Components/MaintenanceChecklist/StageLoader.js';
import { buildPlans } from '../../Custom-Script/Components/MaintenanceChecklist/TaskPlan.js';
import { initialPractice, reducePractice } from '../../Custom-Script/Components/MaintenanceChecklist/HardPractice.js';
import { createInspectionStage } from '../../Custom-Script/Components/MaintenanceChecklist/Stage/InspectionStage.js';
import { defineModel } from '../../Custom-Script/Components/MaintenanceChecklist/Stage/Models/InspectionModel.js';
import {
  flySeconds, focusDistance, lessonCard, lessonLook, practiceCard, practiceLook, primaryAction, standBack,
} from '../../Custom-Script/Components/MaintenanceChecklist/Stage/InspectionLook.js';

let dom;
before(() => { dom = createDom('<!doctype html><body><div id="host" style="width:900px"></div></body>'); });
after(() => dom.close());

const SCENE_MACHINES = ['motor-1ph', 'motor-3ph', 'alternator', 'megger', 'multimeter', 'cascade', 'hyper-2000b'];
const read = (folder, id) => JSON.parse(readFileSync(new URL(`../../Data/${folder}/${id}.json`, import.meta.url), 'utf8'));
const machineOf = (id) => read('Machines', id);
const plansOf = (id) => buildPlans(read('Maintenance', id));
const stubCanvas = () => ({ getContext: () => null });

// ---- a fake renderer and a hand-driven frame clock (no WebGL, no real time) -----------------------------------------------
function createHarness({ reduced = false, observer = false } = {}) {
  dom.media.matches = reduced;
  const frames = new Map();
  let next = 1;
  let stamp = 0;
  const watchers = [];
  const renderer = {
    renders: 0, disposed: 0, shadowMap: {},
    render() { this.renders += 1; }, dispose() { this.disposed += 1; }, setPixelRatio() {}, setSize() {}, clearDepth() {},
  };
  const env = {
    raf: (callback) => { const id = next; next += 1; frames.set(id, callback); return id; },
    caf: (id) => frames.delete(id),
    matchMedia: () => dom.media,
    IntersectionObserver: observer ? class { constructor(callback) { watchers.push(callback); } observe() {} disconnect() {} } : null,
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
  return {
    renderer, env, frames, flush, onScreen: (visible) => watchers.forEach((callback) => callback([{ isIntersecting: visible }])),
  };
}

const depsOf = (harness) => ({
  loadThree: async () => THREE, createRenderer: () => harness.renderer, env: harness.env, createCanvas: stubCanvas,
});

async function openStage(machineId, { task = 0, loadScene = MACHINE_MODULES[machineId].scene, harnessOptions = {} } = {}) {
  const harness = createHarness(harnessOptions);
  const $host = dom.$('#host').empty();
  const lifecycle = new Lifecycle();
  const plan = plansOf(machineId)[task];
  const stage = await createInspectionStage({
    $host, task: plan, frames: plan.frames, lifecycle, machine: machineOf(machineId), loadScene,
  }, depsOf(harness));
  return { ...harness, $host, lifecycle, plan, stage };
}

/** True when any mesh of the part glows (its emissive intensity is above zero): the learner sees it lit. */
const glows = (scene, id) => {
  let lit = false;
  scene.parts.get(id).traverse((node) => {
    if (node.isMesh && [node.material].flat().some((material) => material.emissiveIntensity > 0)) {
      lit = true;
    }
  });
  return lit;
};
const litParts = (scene) => [...scene.parts.keys()].filter((id) => glows(scene, id));
/** The glow colour of the first glowing mesh of a part. */
const glowColour = (scene, id) => {
  let colour = null;
  scene.parts.get(id).traverse((node) => {
    const lit = node.isMesh && [node.material].flat().find((material) => material.emissiveIntensity > 0);
    if (lit && colour === null) {
      colour = lit.emissive.getHexString();
    }
  });
  return colour;
};
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// ---- the rules that decide what the model shows (pure) ---------------------------------------------------------------------
const frames5 = plansOf('motor-1ph')[0].frames;

test('a lesson frame lights the part it is about; the whole machine is shown for "isolate"; the concern is marked on the last frame only', () => {
  assert.deepEqual(frames5.map((frame) => lessonLook(frames5, frame.index)), [
    { mode: 'lesson', target: null, concern: null },
    { mode: 'lesson', target: 'cowl', concern: null },
    { mode: 'lesson', target: 'feet', concern: null },
    { mode: 'lesson', target: 'capacitors', concern: null },
    { mode: 'lesson', target: 'capacitors', concern: 'capacitors' },
  ]);
  assert.deepEqual(lessonLook(frames5, 99), lessonLook(frames5, 4), 'a frame past the end shows the last one');
  assert.deepEqual(lessonLook(frames5, Number.NaN), lessonLook(frames5, 0), 'a broken index shows the first frame');
});

test('the caption card reads "Guided lesson 3 / 5", then the frame title and its text', () => {
  const card = lessonCard(frames5, 3);
  assert.equal(card.step, 'Guided lesson 4 / 5');
  assert.equal(card.title, frames5[3].title);
  assert.equal(card.body, frames5[3].body);
  assert.equal(lessonCard(frames5, 2).step, 'Guided lesson 3 / 5');
  assert.equal(lessonCard(frames5, 4).body, frames5[4].body, 'the last frame carries the finding');
});

test('in practice the whole machine is shown until isolation, then the next part is lit, and the concern is marked once every area is recorded', () => {
  const plan = plansOf('motor-1ph')[0];
  let state = initialPractice(plan);
  assert.deepEqual(practiceLook(plan, state), { mode: 'practice', target: null, concern: null });
  const apply = (action) => { state = reducePractice(state, action, plan); return state; };
  apply({ type: 'isolate' });
  assert.deepEqual(practiceLook(plan, state), { mode: 'practice', target: 'cowl', concern: null });
  apply({ type: 'check', id: 'cowl' });
  assert.equal(practiceLook(plan, state).target, 'feet');
  apply({ type: 'check', id: 'feet' });
  apply({ type: 'check', id: 'capacitors' });
  assert.deepEqual(practiceLook(plan, state), { mode: 'practice', target: 'capacitors', concern: 'capacitors' });
  apply({ type: 'report', choice: 'report' });
  assert.deepEqual(practiceLook(plan, state), { mode: 'practice', target: null, concern: 'capacitors' }, 'nothing left to look at, the marker stays until reset');
});

test('the stage button and Enter do the next step: isolate first, then record the lit part, then the learner chooses the response', () => {
  const plan = plansOf('motor-1ph')[0];
  let state = initialPractice(plan);
  assert.deepEqual(primaryAction(plan, state), { action: { type: 'isolate' }, label: plan.isolate.buttonLabel });
  assert.equal(practiceCard(plan, state, { title: 't', body: 'b' }).tip, 'Press Enter, or use the button, to isolate.');
  state = reducePractice(state, { type: 'isolate' }, plan);
  const first = plan.checks[0];
  assert.deepEqual(primaryAction(plan, state), { action: { type: 'check', id: first.part }, label: `Record: ${first.title}` });
  assert.match(practiceCard(plan, state, { title: 't', body: 'b' }).tip, /Tap the lit part/);
  assert.equal(practiceCard(plan, state, { title: 't', body: 'b' }).step, `Your practice · 0 of ${plan.checks.length} observations`);
  plan.checks.forEach((check) => { state = reducePractice(state, { type: 'check', id: check.part }, plan); });
  assert.equal(primaryAction(plan, state), null, 'the wrong answer is among the choices, so the stage does not pick for the learner');
  state = reducePractice(state, { type: 'report', choice: 'report' }, plan);
  assert.equal(practiceCard(plan, state, { title: 'Done', body: 'b' }).step, 'Practice complete');
  assert.equal(practiceCard(plan, state, { title: 'Done', body: 'b' }).tip, '');
});

test('the camera stands back on a narrow stage, stops near a part within its zoom limits, and flies faster at higher lesson speed', () => {
  assert.equal(standBack(1.6), 1);
  assert.equal(standBack(1.25), 1);
  assert.ok(standBack(1) > 1 && standBack(0.2) === 1.8, 'a tall, narrow stage stands back, but never more than 1.8 times');
  assert.equal(standBack(Number.NaN), 1);
  const camera = { minDistance: 3.2, maxDistance: 16, focusDistance: 2.6 };
  assert.ok(focusDistance(camera, 1) > focusDistance(camera, 0), 'a bigger part is seen from farther');
  assert.equal(focusDistance(camera, 100), 16);
  assert.equal(focusDistance({ ...camera, focusDistance: 0.1 }, 0), 3.2);
  assert.equal(focusDistance({ minDistance: 3, maxDistance: 9 }, Number.NaN), 3, 'a machine without a focus distance uses 2.6 and the zoom limit');
  assert.ok(flySeconds(2, false) < flySeconds(1, false) && flySeconds(0.5, false) > flySeconds(1, false));
  assert.equal(flySeconds(1, true), 0, 'reduced motion: no flight');
  assert.equal(flySeconds(Number.NaN, false), flySeconds(1, false));
});

// ---- the stage in each of the seven machines -------------------------------------------------------------------------------
test('every machine with a 3D inspection model keeps the stage contract and lights the right part on every frame of every checklist', async () => {
  for (const id of SCENE_MACHINES) {
    const count = plansOf(id).length;
    for (let task = 0; task < count; task += 1) {
      const run = await openStage(id, { task, harnessOptions: { reduced: true } });
      assertStage(run.stage, `${id} stage`);
      const { scene } = run.stage;
      const last = run.plan.frames.length - 1;
      run.plan.frames.forEach((frame) => {
        run.stage.seek(frame.index);
        run.flush();
        const where = `${id} ${run.plan.id} frame ${frame.index}`;
        const { look, card } = run.stage.snapshot();
        assert.equal(card.step, `Guided lesson ${frame.index + 1} / ${run.plan.frames.length}`, where);
        assert.equal(card.title, frame.title, where);
        assert.equal(card.body, frame.body, where);
        if (frame.part === 'overview') {
          assert.deepEqual(litParts(scene), [], `${where}: "isolate" shows the whole machine, nothing lit`);
          assert.equal(look.target, null, where);
        } else {
          assert.equal(look.target, frame.part, where);
          assert.deepEqual(litParts(scene), [frame.part], `${where}: only the part of the frame is lit`);
        }
        assert.equal(look.concern, frame.index === last ? frame.part : null, `${where}: the concern is marked on the finding frame only`);
      });
      run.lifecycle.destroy();
    }
  }
});

test('on the finding frame the concern shows in amber: the scene\'s own marker, or its amber glow in place of the plain lit colour', async () => {
  for (const id of SCENE_MACHINES) {
    const run = await openStage(id, { harnessOptions: { reduced: true } });
    const last = run.plan.frames.length - 1;
    const concern = run.plan.frames[last].part;
    const marker = run.stage.scene.root.getObjectByName('concern-marker');
    run.stage.seek(last - 1);
    run.flush();
    const plain = glowColour(run.stage.scene, concern);
    if (marker) {
      assert.equal(marker.visible, false, `${id}: no marker before the finding frame`);
    }
    run.stage.seek(last);
    run.flush();
    if (marker) {
      assert.equal(marker.visible, true, `${id}: the amber marker is shown over ${concern}`);
    } else {
      assert.notEqual(glowColour(run.stage.scene, concern), plain, `${id}: ${concern} turns amber on the finding frame`);
    }
    run.stage.seek(1);
    run.flush();
    if (marker) {
      assert.equal(marker.visible, false, `${id}: going back to an earlier frame takes the marker away`);
    }
    run.lifecycle.destroy();
  }
});

test('the camera flies to the part of the frame and back to the whole machine for "isolate"', async () => {
  const run = await openStage('motor-1ph');
  run.flush();
  const home = run.stage.snapshot().pose;
  run.stage.seek(3);
  assert.equal(run.stage.orbit.animating, true, 'the camera is on its way');
  run.flush();
  assert.equal(run.stage.orbit.animating, false);
  const part = run.plan.frames[3].part;
  const spot = run.stage.model.focusOf(part);
  assert.ok(distance(run.stage.snapshot().pose.target, spot.point) < 1e-6, `the camera looks at ${part}`);
  assert.ok(run.stage.snapshot().pose.distance < home.distance, 'and has come in close');
  run.stage.seek(0);
  run.flush();
  assert.ok(distance(run.stage.snapshot().pose.target, home.target) < 1e-6, 'isolate shows the whole machine again');
  assert.ok(Math.abs(run.stage.snapshot().pose.distance - home.distance) < 1e-6);
  run.lifecycle.destroy();
});

test('the lesson speed sets how long the flight takes', async () => {
  const framesToLand = async (speed) => {
    const run = await openStage('motor-3ph');
    run.stage.setSpeed(speed);
    run.stage.seek(1);
    let count = 0;
    while (run.stage.orbit.animating && count < 400) {
      run.flush(1);
      count += 1;
    }
    run.lifecycle.destroy();
    return count;
  };
  const normal = await framesToLand(1);
  const fast = await framesToLand(2);
  const slow = await framesToLand(0.5);
  assert.ok(normal > 20, 'a flight takes a moment');
  assert.ok(fast < normal && Math.abs(fast - normal / 2) <= 4, `twice as fast at 2x (${fast} against ${normal})`);
  assert.ok(slow > normal && Math.abs(slow - normal * 2) <= 4, `half as fast at 0.5x (${slow} against ${normal})`);
  const run = await openStage('motor-3ph');
  run.stage.setSpeed(-1);
  run.stage.setSpeed(Number.NaN);
  run.stage.setSpeed('fast');
  assert.equal(run.stage.snapshot().speed, 1, 'a broken speed is ignored');
  run.lifecycle.destroy();
});

test('with reduced motion the camera jumps instead of flying, nothing pulses, and the frame loop settles on the finding frame', async () => {
  for (const id of ['motor-1ph', 'alternator', 'hyper-2000b']) {
    const run = await openStage(id, { harnessOptions: { reduced: true } });
    const last = run.plan.frames.length - 1;
    run.stage.seek(1);
    const spot = run.stage.model.focusOf(run.plan.frames[1].part);
    assert.equal(run.stage.orbit.animating, false, `${id}: no flight`);
    assert.ok(distance(run.stage.snapshot().pose.target, spot.point) < 1e-6, `${id}: the pose is already the part's, before any frame is drawn`);
    run.stage.seek(last);
    assert.equal(run.flush(), true, `${id}: the loop comes to rest on the finding frame (a pulsing marker would never let it)`);
    assert.equal(run.stage.snapshot().reduced, true);
    run.lifecycle.destroy();
  }
  const moving = await openStage('alternator');
  moving.stage.seek(moving.plan.frames.length - 1);
  assert.equal(moving.flush(60), false, 'without reduced motion the concern pulses, so the loop keeps going');
  moving.lifecycle.destroy();
});

test('the stage draws nothing while it is scrolled off screen or the tab is hidden, and draws again when it is back', async () => {
  const run = await openStage('megger', { harnessOptions: { observer: true, reduced: true } });
  run.flush();
  const settled = run.renderer.renders;
  assert.ok(settled > 0);
  run.onScreen(false);
  assert.equal(run.stage.snapshot().paused, true);
  run.stage.seek(2);
  run.flush();
  assert.equal(run.renderer.renders, settled, 'nothing is drawn off screen');
  run.onScreen(true);
  run.flush();
  assert.ok(run.renderer.renders > settled, 'back on screen it draws the frame it missed');
  const drawn = run.renderer.renders;
  Object.defineProperty(dom.window.document, 'hidden', { configurable: true, value: true });
  dom.window.document.dispatchEvent(new dom.window.Event('visibilitychange'));
  run.stage.seek(3);
  run.flush();
  assert.equal(run.renderer.renders, drawn, 'nothing is drawn in a hidden tab');
  Object.defineProperty(dom.window.document, 'hidden', { configurable: true, value: false });
  dom.window.document.dispatchEvent(new dom.window.Event('visibilitychange'));
  run.flush();
  assert.ok(run.renderer.renders > drawn);
  run.lifecycle.destroy();
});

test('play and pause only mark the stage and cost no drawing; the speed, captions and a broken frame number are handled', async () => {
  const run = await openStage('motor-1ph', { harnessOptions: { reduced: true } });
  run.flush();
  const settled = run.renderer.renders;
  const root = run.$host.find('.mc-insp');
  run.stage.play();
  run.stage.play();
  assert.equal(root.attr('data-playing'), 'true');
  run.stage.pause();
  run.stage.pause();
  assert.equal(root.attr('data-playing'), undefined);
  run.flush();
  assert.equal(run.renderer.renders, settled, 'a lesson that plays or pauses does not make the model redraw');
  run.stage.seek(2);
  run.stage.seek(Number.NaN);
  run.stage.seek(1.5);
  assert.equal(run.stage.snapshot().frameIndex, 2);
  run.stage.seek(40);
  assert.equal(run.stage.snapshot().frameIndex, 4);
  run.stage.setCaptions(false);
  assert.equal(run.stage.snapshot().card.hidden, true, 'captions off hides the card');
  run.stage.setCaptions(true);
  assert.equal(run.stage.snapshot().card.hidden, false);
  run.lifecycle.destroy();
});

// ---- practice on the model ---------------------------------------------------------------------------------------------------
async function practising(machineId = 'motor-1ph', task = 0) {
  const run = await openStage(machineId, { task, harnessOptions: { reduced: true } });
  const events = [];
  run.stage.onPracticeEvent(({ action }) => events.push(action));
  let state = initialPractice(run.plan);
  const act = (action) => { state = reducePractice(state, action, run.plan); run.stage.setPracticeState(state); run.flush(); };
  run.stage.setPracticeEnabled(true);
  run.stage.setPracticeState(state);
  run.flush();
  return { ...run, events, act, $act: run.$host.find('[data-role="insp-act"]'), canvas: run.$host.find('canvas').get(0) };
}

const press = (canvas, key) => canvas.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

test('practice: nothing is lit until the equipment is isolated; the stage button isolates; then the next part is lit and can be recorded', async () => {
  const run = await practising();
  const snap = () => run.stage.snapshot();
  assert.equal(snap().mode, 'practice');
  assert.equal(run.$host.find('.mc-insp').attr('data-mode'), 'practice');
  assert.deepEqual(litParts(run.stage.scene), []);
  assert.equal(snap().card.step, `Your practice · 0 of ${run.plan.checks.length} observations`);
  assert.equal(snap().action, run.plan.isolate.buttonLabel);
  assert.equal(run.$act.prop('hidden'), false);

  run.$act.trigger('click');
  assert.deepEqual(run.events, [{ type: 'isolate' }], 'the stage asks the screen to isolate; the screen owns the state');
  run.act({ type: 'isolate' });
  const [first, second, third] = run.plan.checks;
  assert.deepEqual(litParts(run.stage.scene), [first.part], 'the first area to observe is lit');
  assert.equal(snap().action, `Record: ${first.title}`);

  press(run.canvas, 'Enter');
  assert.deepEqual(run.events.at(-1), { type: 'check', id: first.part }, 'Enter records the lit part');
  run.act({ type: 'check', id: first.part });
  assert.deepEqual(litParts(run.stage.scene), [second.part]);
  run.stage.pickPart(second.part);
  assert.deepEqual(run.events.at(-1), { type: 'check', id: second.part }, 'a tap on the lit part records it');
  run.act({ type: 'check', id: second.part });

  assert.equal(run.stage.model.look.concern, null);
  run.act({ type: 'check', id: third.part });
  assert.equal(run.stage.model.look.concern, third.part, 'the amber marker shows once the last area is recorded');
  assert.equal(run.stage.scene.root.getObjectByName('concern-marker').visible, true);
  assert.equal(snap().action, null, 'the response is chosen in the panel: no stage button');
  press(run.canvas, ' ');
  assert.match(snap().hint, /Choose how to respond/);
  assert.equal(run.events.length, 3, 'a key press after the last observation records nothing');
  run.act({ type: 'report', choice: 'report' });
  assert.equal(snap().card.step, 'Practice complete');
  assert.deepEqual(litParts(run.stage.scene), [third.part].filter(() => false), 'nothing is left to record');
  run.lifecycle.destroy();
});

test('practice: a wrong tap is explained on the stage and never reaches the practice state', async () => {
  const run = await practising();
  const [first, , third] = run.plan.checks;
  const refusal = run.stage.pickPart(first.part);
  assert.equal(refusal.ok, false);
  assert.match(refusal.reason, /Isolate/);
  assert.equal(run.stage.snapshot().hint, refusal.reason);
  press(run.canvas, 'Enter');
  assert.deepEqual(run.events, [{ type: 'isolate' }], 'Enter isolates, because that is the next step');
  run.act({ type: 'isolate' });
  assert.equal(run.stage.snapshot().hint, '', 'a new state clears the old reason');
  const early = run.stage.pickPart(third.part);
  assert.equal(early.ok, false);
  assert.ok(early.reason.length > 0 && run.stage.snapshot().hint === early.reason);
  assert.equal(run.stage.pickPart('not-a-part').ok, false);
  assert.equal(run.stage.pickPart('').ok, false);
  assert.equal(run.stage.pickPart(null).ok, false);
  assert.deepEqual(run.events, [{ type: 'isolate' }], 'nothing wrong was sent');
  run.lifecycle.destroy();
});

test('a tap on a lit part with a real pointer reaches the practice event; dragging the camera does not', async () => {
  const run = await practising();
  run.act({ type: 'isolate' });
  const first = run.plan.checks[0].part;
  const rect = { left: 0, top: 0, right: 800, bottom: 500, width: 800, height: 500 };
  run.canvas.getBoundingClientRect = () => rect;
  const point = new THREE.Vector3(...run.stage.model.focusOf(first).point);
  run.stage.rig.camera.updateMatrixWorld(true);
  point.project(run.stage.rig.camera);
  const at = { x: ((point.x + 1) / 2) * rect.width, y: ((1 - point.y) / 2) * rect.height };
  const fire = (type, position, id = 1) => {
    const event = new dom.window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: position.x, clientY: position.y });
    Object.defineProperty(event, 'pointerId', { value: id });
    Object.defineProperty(event, 'pointerType', { value: 'touch' });
    run.canvas.dispatchEvent(event);
  };
  fire('pointerdown', at);
  fire('pointermove', { x: at.x + 60, y: at.y });
  fire('pointerup', { x: at.x + 60, y: at.y });
  assert.deepEqual(run.events, [], 'a drag turns the model, it does not record');
  fire('pointerdown', at);
  fire('pointerup', at);
  assert.deepEqual(run.events, [{ type: 'check', id: first }], 'a tap on the lit part records it');
  run.lifecycle.destroy();
});

test('in the lesson a tap names the part; leaving practice goes back to the frame the lesson is on', async () => {
  const run = await openStage('megger', { harnessOptions: { reduced: true } });
  const part = run.plan.frames[2].part;
  run.stage.seek(2);
  run.stage.pickPart(part);
  assert.equal(run.stage.snapshot().hint, machineOf('megger').parts.find((entry) => entry.id === part).name);
  assert.equal(run.stage.snapshot().action, null, 'no stage button in the lesson');
  run.stage.setPracticeEnabled(true);
  run.stage.setPracticeEnabled(true);
  assert.equal(run.stage.snapshot().mode, 'practice');
  run.stage.setPracticeEnabled(false);
  run.flush();
  assert.equal(run.stage.snapshot().mode, 'lesson');
  assert.equal(run.stage.snapshot().card.step, `Guided lesson 3 / ${run.plan.frames.length}`);
  assert.deepEqual(litParts(run.stage.scene), [part]);
  run.lifecycle.destroy();
});

// ---- leaving leaves nothing behind -------------------------------------------------------------------------------------------
/** Every listener added to any DOM event target and not yet removed: after leaving, none of the stage's may be left. */
function trackListeners() {
  const proto = dom.window.EventTarget.prototype;
  const { addEventListener: add, removeEventListener: remove } = proto;
  const live = new Set();
  const ids = new WeakMap();
  const idOf = (object) => {
    if (!ids.has(object)) {
      ids.set(object, ids.size + 1);
    }
    return ids.get(object);
  };
  const keyOf = (target, type, listener, options) => `${idOf(target)}|${type}|${idOf(listener)}|${Boolean(typeof options === 'object' ? options?.capture : options)}`;
  proto.addEventListener = function addEventListener(type, listener, options) {
    if (listener) {
      live.add(keyOf(this, type, listener, options));
    }
    return add.call(this, type, listener, options);
  };
  proto.removeEventListener = function removeEventListener(type, listener, options) {
    if (listener) {
      live.delete(keyOf(this, type, listener, options));
    }
    return remove.call(this, type, listener, options);
  };
  return { live, restore() { proto.addEventListener = add; proto.removeEventListener = remove; } };
}

function watchDisposal() {
  const seen = { geometries: new Set(), materials: new Set(), textures: new Set() };
  const patches = [['BufferGeometry', 'geometries'], ['Material', 'materials'], ['Texture', 'textures']].map(([name, key]) => {
    const original = THREE[name].prototype.dispose;
    THREE[name].prototype.dispose = function dispose(...args) {
      seen[key].add(this);
      return original.apply(this, args);
    };
    return () => { THREE[name].prototype.dispose = original; };
  });
  return { seen, restore: () => patches.forEach((restore) => restore()) };
}

test('leaving frees the renderer, every geometry and material of the machine, every listener and the frame loop, once', async () => {
  for (const id of SCENE_MACHINES) {
    const watch = watchDisposal();
    const listeners = trackListeners();
    try {
      const run = await openStage(id, { harnessOptions: { observer: true } });
      run.stage.setPracticeEnabled(true);
      run.stage.seek(2);
      run.flush(20);
      const geometries = new Set();
      const materials = new Set();
      run.stage.scene.root.traverse((node) => {
        if (node.geometry) {
          geometries.add(node.geometry);
        }
        [node.material].flat().filter(Boolean).forEach((material) => materials.add(material));
      });
      assert.ok(geometries.size > 10 && materials.size > 3, `${id} has a model to free`);
      assert.ok(listeners.live.size >= 4, `${id}: the stage listens while it is open (pointer, keys, button)`);
      run.lifecycle.destroy();
      assert.equal(run.renderer.disposed, 1, `${id}: the renderer is disposed once`);
      assert.deepEqual([...geometries].filter((geometry) => !watch.seen.geometries.has(geometry)), [], `${id}: every geometry is disposed`);
      assert.deepEqual([...materials].filter((material) => !watch.seen.materials.has(material)), [], `${id}: every material is disposed`);
      assert.equal(run.lifecycle.listenerCount(), 0, `${id}: no listener is left`);
      assert.deepEqual([...listeners.live], [], `${id}: no DOM listener of the stage is left on any element, the document or the window`);
      assert.equal(run.frames.size, 0, `${id}: no frame is scheduled`);
      assert.equal(run.$host.children().length, 0, `${id}: no markup is left`);
      run.stage.destroy();
      run.stage.play();
      run.stage.seek(1);
      run.stage.setPracticeEnabled(false);
      run.stage.setPracticeState(initialPractice(run.plan));
      assert.equal(run.renderer.disposed, 1, `${id}: destroying twice, or using a destroyed stage, does nothing`);
      assert.equal(run.frames.size, 0);
    } finally {
      listeners.restore();
      watch.restore();
    }
  }
});

test('a stage closed while its 3D library or its machine model is still loading draws nothing and leaves nothing', async () => {
  for (const slowPart of ['three', 'scene']) {
    const harness = createHarness();
    const lifecycle = new Lifecycle();
    const $host = dom.$('#host').empty();
    const plan = plansOf('multimeter')[0];
    let release;
    const slow = new Promise((done) => { release = done; });
    const pending = createInspectionStage({
      $host, task: plan, frames: plan.frames, lifecycle, machine: machineOf('multimeter'),
      loadScene: async () => { if (slowPart === 'scene') { await slow; } return MACHINE_MODULES.multimeter.scene(); },
    }, { ...depsOf(harness), loadThree: async () => { if (slowPart === 'three') { await slow; } return THREE; } });
    lifecycle.destroy();
    release();
    const stage = await pending;
    assertStage(stage);
    stage.play();
    stage.seek(2);
    assert.equal(harness.renderer.renders, 0, slowPart);
    assert.equal(harness.renderer.disposed, 0, 'no renderer was made');
    assert.equal(harness.frames.size, 0);
    assert.equal($host.children().length, 0);
  }
});

test('a stage that cannot start leaves nothing behind: no WebGL, a model that fails, a machine without parts', async () => {
  const plan = plansOf('motor-1ph')[0];
  const base = { task: plan, frames: plan.frames, machine: machineOf('motor-1ph'), loadScene: MACHINE_MODULES['motor-1ph'].scene };
  const attempt = async (options, deps) => {
    const lifecycle = new Lifecycle();
    const $host = dom.$('#host').empty();
    await assert.rejects(createInspectionStage({ ...base, $host, lifecycle, ...options }, deps));
    assert.equal($host.children().length, 0);
    lifecycle.destroy();
    assert.equal(lifecycle.listenerCount(), 0);
  };
  const harness = createHarness();
  await attempt({}, { ...depsOf(harness), createRenderer: () => { throw new Error('no WebGL'); } });
  await attempt({ loadScene: () => Promise.reject(new Error('chunk failed')) }, depsOf(harness));
  await attempt({ loadScene: async () => ({}) }, depsOf(harness));
  await attempt({ frames: [] }, depsOf(harness));
  await attempt({ loadScene: undefined }, depsOf(harness));
});

test('a model adapter must say how to build, start, light, mark, find and move the scene', async () => {
  assert.throws(() => defineModel({ id: 'x', camera: {} }), /build/);
  assert.throws(() => defineModel({}), Error);
  for (const id of SCENE_MACHINES) {
    const definition = (await MACHINE_MODULES[id].scene()).default;
    assert.equal(definition.id, id);
    assert.equal(typeof definition.create, 'function');
    assert.ok(definition.camera.pose && definition.camera.minDistance > 0, `${id} has a camera`);
  }
});

// ---- choosing the stage -----------------------------------------------------------------------------------------------------
test('an inspection task gets the 3D stage when WebGL works and the machine has a scene; otherwise the written stage, with the right words', async () => {
  const inspection = { kind: 'inspection', id: 'motor-1ph-1' };
  const loadInspectionStage = async () => ({ default: () => ({}) });
  const loadScene = () => Promise.resolve({});
  const chosen = await resolveStage(inspection, { loadScene, loadInspectionStage, supportsWebGL: () => true });
  assert.equal(chosen.kind, 'three');
  assert.equal(typeof chosen.createStage, 'function');

  const noGpu = await resolveStage(inspection, { loadScene, loadInspectionStage, supportsWebGL: () => false });
  assert.equal(noGpu.kind, 'text');
  assert.equal(noGpu.fallback, true, '3D was wanted and is missing: the written stage says so');

  const noScene = await resolveStage(inspection, { loadInspectionStage, supportsWebGL: () => true });
  assert.equal(noScene.kind, 'text');
  assert.equal(noScene.fallback, false, 'a machine with no 3D model is written steps by design, not a failure');

  const broken = await resolveStage(inspection, { loadScene, loadInspectionStage: () => Promise.reject(new Error('Cannot find module')), supportsWebGL: () => true });
  assert.equal(broken.kind, 'text');
  assert.equal(broken.fallback, true);
  assert.equal((await resolveStage(inspection, { loadScene, loadInspectionStage: async () => ({}), supportsWebGL: () => true })).kind, 'text');
});

test('a vacuum task is unchanged: it gets the vacuum stage and never asks for a machine scene', async () => {
  let scenes = 0;
  let inspectionStages = 0;
  const vacuum = await resolveStage({ kind: 'lesson', id: 'bag' }, {
    loadScene: () => { scenes += 1; return Promise.resolve({}); },
    loadInspectionStage: async () => { inspectionStages += 1; return { default: () => ({}) }; },
    loadVacuumStage: async () => ({ default: () => ({ vacuum: true }) }),
    supportsWebGL: () => true,
  });
  assert.equal(vacuum.kind, 'three');
  assert.deepEqual(vacuum.createStage(), { vacuum: true });
  assert.equal(scenes + inspectionStages, 0);
});

// ---- the whole screen ---------------------------------------------------------------------------------------------------------
function fakeClock() {
  let time = 0;
  const timers = new Set();
  return {
    now: () => time,
    every(callback, ms) {
      const timer = { callback, ms, next: time + ms };
      timers.add(timer);
      return () => timers.delete(timer);
    },
    advance(ms) {
      const end = time + ms;
      for (;;) {
        const due = [...timers].filter((timer) => timer.next <= end).sort((a, b) => a.next - b.next)[0];
        if (!due) {
          break;
        }
        time = due.next;
        due.next += due.ms;
        due.callback();
      }
      time = end;
    },
    timers: () => timers.size,
  };
}

async function mountScreen(machineId, { harnessOptions = { reduced: true }, ...options } = {}) {
  const harness = createHarness(harnessOptions);
  const created = [];
  const $host = dom.$('<div></div>').appendTo('body');
  const clock = fakeClock();
  const component = new MaintenanceChecklist({
    machine: machineOf(machineId),
    maintenance: read('Maintenance', machineId),
    ctx: {},
    clock,
    supportsWebGL: () => true,
    reducedMotion: false,
    loadScene: MACHINE_MODULES[machineId].scene,
    loadInspectionStage: async () => ({ default: async (stageOptions) => { const stage = await createInspectionStage(stageOptions, depsOf(harness)); created.push(stage); return stage; } }),
    ...options,
  });
  await component.mount($host);
  return {
    component, $host, clock, harness, created, $: (selector) => $host.find(selector), get stage() { return created.at(-1); },
  };
}
const click = ($node) => $node.get(0).click();
const buttonByText = ($, text) => $('button').filter((_index, node) => dom.$(node).text().includes(text));

test('on the Maintenance Checklist screen the lesson plays inside the machine: frames, captions switch, speed and Next all reach the stage', async () => {
  const { component, $, clock, stage } = await mountScreen('motor-1ph');
  assert.equal(component.stageKind, 'three');
  assert.equal($('[data-role="stage"] .mc-insp').length, 1);
  assert.equal(stage.snapshot().card.step, 'Guided lesson 1 / 5');

  click($('[data-lesson="next"]'));
  assert.equal(stage.snapshot().look.target, component.plans[0].frames[1].part);
  assert.equal(stage.snapshot().card.title, component.plans[0].frames[1].title);

  $('[data-lesson="captions"]').prop('checked', false).trigger('change');
  assert.equal(stage.snapshot().card.hidden, true, 'the Captions switch also hides the card on the stage');
  $('[data-lesson="captions"]').prop('checked', true).trigger('change');
  assert.equal(stage.snapshot().card.hidden, false);

  $('[data-lesson="speed"]').val('2').trigger('change');
  assert.equal(stage.snapshot().speed, 2);

  click($('[data-lesson="replay"]'));
  assert.equal(stage.snapshot().frameIndex, 0);
  if (!component.player.state.playing) {
    click($('[data-lesson="toggle"]'));
  }
  assert.equal(stage.snapshot().playing, true, 'the stage is told when the lesson plays');
  for (let step = 0; step < 40 && stage.snapshot().frameIndex === 0; step += 1) {
    clock.advance(500);
  }
  assert.ok(stage.snapshot().frameIndex > 0, 'the lesson clock moves the model on to the next frame');
  assert.equal(stage.snapshot().frameIndex, component.player.position.index, 'the model is always on the frame the lesson is on');
  click($('[data-lesson="toggle"]'));
  assert.equal(stage.snapshot().playing, component.player.state.playing, 'and is told when the lesson pauses');
  component.destroy();
});

test('on the screen the practice buttons beside the 3D stage still work, and the stage and the panel stay in step', async () => {
  const { component, $, stage, harness } = await mountScreen('motor-1ph');
  const plan = component.plans[0];
  const practiceOf = () => component.store.getState().tasks[plan.id].practice;
  const [first, second, third] = plan.checks;
  plan.frames.forEach(() => click($('[data-lesson="next"]')));
  click($('[data-mode="practice"]'));
  harness.flush();
  assert.equal(stage.snapshot().mode, 'practice');
  assert.equal(stage.snapshot().action, plan.isolate.buttonLabel);
  assert.deepEqual(litParts(stage.scene), []);

  click(buttonByText($, first.title));
  assert.equal(practiceOf().isolated, false, 'a refused button press changes nothing');
  click(buttonByText($, plan.isolate.buttonLabel));
  harness.flush();
  assert.equal(practiceOf().isolated, true);
  assert.deepEqual(litParts(stage.scene), [first.part], 'the stage lights the next area when the panel isolates');

  const before = practiceOf();
  stage.pickPart(third.part);
  assert.equal(practiceOf(), before, 'a wrong tap on the model changes nothing');
  assert.ok(stage.snapshot().hint.length > 0, 'and the stage says why');
  stage.pickPart(first.part);
  assert.deepEqual(practiceOf().checked, [first.part], 'a right tap records the observation');
  harness.flush();
  assert.deepEqual(litParts(stage.scene), [second.part]);
  press($('canvas').get(0), 'Enter');
  assert.deepEqual(practiceOf().checked, [first.part, second.part], 'Enter on the model records the lit part');
  click($('[data-role="insp-act"]'));
  assert.deepEqual(practiceOf().checked, [first.part, second.part, third.part], 'so does the button on the stage');
  harness.flush();
  assert.equal(stage.scene.root.getObjectByName('concern-marker').visible, true);
  assert.equal($('[data-role="insp-act"]').prop('hidden'), true);

  click($('[data-mode="lesson"]'));
  assert.equal(stage.snapshot().mode, 'lesson');
  component.destroy();
});

test('each task of a machine opens its own model view, and switching tasks frees the old one', async () => {
  const { component, $, created, harness } = await mountScreen('alternator');
  assert.equal(created.length, 1);
  const second = component.plans[1];
  click($(`[data-task="${second.id}"]`));
  await component.whenReady?.();
  await new Promise((done) => { setTimeout(done, 20); });
  assert.equal(created.length, 2);
  assert.equal($('.mc-insp').length, 1, 'only one stage in the page');
  assert.equal(created[0].rig.paused, true, 'the first stage was disposed');
  assert.equal(harness.renderer.disposed, 1);
  assert.equal(created[1].snapshot().card.step, `Guided lesson 1 / ${second.frames.length}`);
  component.destroy();
  assert.equal(harness.renderer.disposed, 2, 'leaving the screen frees the last one');
});

test('leaving the screen leaves nothing behind: no listener, no clock, no markup, no frame, the renderer disposed', async () => {
  const { component, $host, clock, harness, $ } = await mountScreen('hyper-2000b', { harnessOptions: { reduced: false } });
  click($('[data-lesson="toggle"]'));
  assert.ok(clock.timers() >= 1);
  component.destroy();
  assert.equal(component.lifecycle.listenerCount(), 0);
  assert.equal(clock.timers(), 0);
  assert.equal($host.children().length, 0);
  assert.equal(harness.renderer.disposed, 1);
  assert.equal(harness.frames.size, 0);
});

test('the written stage is used, with the usual wording, when WebGL is missing, the renderer cannot start, or the model cannot load', async () => {
  const noGpu = await mountScreen('motor-3ph', { supportsWebGL: () => false });
  assert.equal(noGpu.component.stageKind, 'text');
  assert.match(noGpu.$('.mc-text-note').text(), /3D view is not available here/);
  assert.equal(noGpu.created.length, 0);
  noGpu.component.destroy();

  const deadModel = await mountScreen('motor-3ph', { loadScene: () => Promise.reject(new Error('chunk failed')) });
  assert.equal(deadModel.component.stageKind, 'text');
  assert.match(deadModel.$('.mc-text-note').text(), /3D view is not available here/);
  assert.equal(deadModel.$('.mc-insp').length, 0, 'no half-built 3D stage is left');
  click(deadModel.$('[data-lesson="next"]'));
  assert.equal(deadModel.$('.mc-text-steps li.is-current').length, 1, 'the written steps follow the lesson');
  deadModel.component.destroy();

  const noRenderer = createHarness();
  const brokenGpu = await mountScreen('megger', {
    loadInspectionStage: async () => ({ default: (stageOptions) => createInspectionStage(stageOptions, { ...depsOf(noRenderer), createRenderer: () => { throw new Error('no WebGL'); } }) }),
  });
  assert.equal(brokenGpu.component.stageKind, 'text');
  assert.match(brokenGpu.$('.mc-text-note').text(), /3D view is not available here/);
  brokenGpu.component.destroy();

  const noScene = await mountScreen('megger', { loadScene: undefined });
  assert.equal(noScene.component.stageKind, 'text');
  assert.doesNotMatch(noScene.$('.mc-text-note').text(), /not available/i, 'a machine with no model is not apologised for');
  noScene.component.destroy();
});

// ---- the page hands the machine's model to the screen, and nothing 3D loads for pages that do not need it --------------------------
test('the Maintenance page gives the screen the machine\'s own model loader; a vacuum machine has none', async () => {
  const given = {};
  const run = async (id, department) => {
    clearChecklistProgress();
    const machine = { id, short: id, route: '#/r', maintenanceRoute: '#/m' };
    const ctx = { data: { getMachine: async () => machine, getMaintenance: async () => ({ machineId: id }) }, assets: { useStyles: async () => () => {} } };
    const page = new MaintenancePage(ctx, department, {
      load: async () => ({ default: class { constructor(options) { given[id] = options; } async mount() {} destroy() {} } }), styles: [],
    });
    dom.$('body').html('<div data-title></div><a data-equipment-link></a><div data-select></div><div data-maintenance-host></div>');
    await page.mount(dom.$('body'), { id });
    page.destroy();
  };
  await run('megger', 'hard');
  await run('hyper-2000b', 'soft');
  await run('junior-103', 'soft');
  assert.equal(given.megger.loadScene, MACHINE_MODULES.megger.scene);
  assert.equal(given['hyper-2000b'].loadScene, MACHINE_MODULES['hyper-2000b'].scene);
  assert.equal(given['junior-103'].loadScene, undefined);
  clearChecklistProgress();
});

test('the registry declares a model for the six Hard machines and the scrubber, and none for the vacuums', async () => {
  assert.deepEqual(Object.entries(MACHINE_MODULES).filter(([, entry]) => entry.scene).map(([id]) => id).sort(), [...SCENE_MACHINES].sort());
  for (const id of SCENE_MACHINES) {
    const module = await MACHINE_MODULES[id].scene();
    assert.equal(module.default.id, id);
    assert.equal(typeof module.default.create, 'function');
  }
  assert.equal(MACHINE_MODULES['junior-103'].scene, undefined);
  assert.equal(MACHINE_MODULES['junior-429'].scene, undefined);
});

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../Custom-Script');
function closure(entry) {
  const seen = new Set();
  const walk = (file) => {
    if (seen.has(file)) {
      return;
    }
    seen.add(file);
    for (const match of readFileSync(file, 'utf8').matchAll(/^import[^'"]*['"](\.[^'"]+)['"]/gm)) {
      walk(resolve(dirname(file), match[1]));
    }
  };
  walk(entry);
  return [...seen].map((file) => file.slice(root.length + 1));
}

test('nothing 3D is loaded by the home page, the registry or the checklist itself: the model and the stage arrive only when an inspection task opens', () => {
  ['app.js', 'Config/MachineRegistry.js', 'Components/MaintenanceChecklist/MaintenanceChecklist.js', 'Components/Shared/MaintenancePage.js', 'Components/MaintenanceChecklist/StageLoader.js'].forEach((entry) => {
    const files = closure(resolve(root, entry));
    const heavy = files.filter((file) => /Stage\/Inspection|Stage\/Models\/|ThreeRig|ThreeLoader|OrbitCamera|Scene\.js$/.test(file));
    assert.deepEqual(heavy, [], `${entry} must not import the 3D stage or any machine model statically`);
  });
  const stage = closure(resolve(root, 'Components/MaintenanceChecklist/Stage/InspectionStage.js'));
  assert.ok(!stage.some((file) => /VacuumStage|HandRig|DemoSampler/.test(file)), 'the inspection stage does not pull in the vacuum stage');
});

test('the inspection stage is styled by the stylesheet, and the script only sets attributes; no file grows past 400 lines', () => {
  const stylesheet = readFileSync(resolve(root, '../Custom-style/MaintenanceChecklist/MaintenanceChecklist.css'), 'utf8');
  ['.mc-insp ', '.mc-insp-view', '.mc-insp-canvas', '.mc-insp-card', '.mc-insp-step', '.mc-insp-act', '.mc-insp-hint'].forEach((selector) => {
    assert.ok(stylesheet.includes(selector), `the stylesheet has a rule for ${selector}`);
  });
  assert.match(stylesheet, /@media \(max-width: 640px\)/, 'there is a phone layout');
  assert.match(stylesheet, /\.mc-stage:has\(> \.mc-insp\)[^}]*position: sticky/, 'on a phone the stage stays in view above the controls');
  const base = resolve(root, 'Components/MaintenanceChecklist/Stage');
  ['InspectionStage.js', 'InspectionDom.js', 'InspectionLook.js', 'Models/InspectionModel.js'].forEach((name) => {
    const script = readFileSync(resolve(base, name), 'utf8');
    assert.ok(!/\.css\(/.test(script), `${name}: no inline styling from JavaScript`);
    assert.ok(!/#[0-9a-f]{6}\b/i.test(script), `${name}: no hard-coded colours`);
    assert.ok(script.split('\n').length <= 400, `${name} is ${script.split('\n').length} lines`);
  });
  const models = readdirSync(resolve(base, 'Models')).filter((name) => name.endsWith('Model.js') && name !== 'InspectionModel.js');
  assert.equal(models.length, SCENE_MACHINES.length, 'one adapter per machine');
});
