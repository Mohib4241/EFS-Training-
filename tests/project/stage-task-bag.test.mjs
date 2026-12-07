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
import BagScene from '../../Custom-Script/Components/MaintenanceChecklist/Stage/Tasks/BagTask.js';
import { createVacuumStage } from '../../Custom-Script/Components/MaintenanceChecklist/Stage/VacuumStage.js';

let dom;
before(() => {
  dom = createDom('<!doctype html><body><div id="host" style="width:900px"></div></body>');
  dom.window.HTMLCanvasElement.prototype.getContext = () => null; // no 2D canvas in the test window: the bag labels fall back to colour bands
});
after(() => dom.close());

const maintenance = JSON.parse(readFileSync(new URL('../../Data/Maintenance/junior-103.json', import.meta.url), 'utf8'));
const plan = buildPlans(maintenance).find((item) => item.id === 'bag');

const mount = () => {
  const scene = new THREE.Scene();
  const tracker = new ResourceTracker();
  const bag = new BagScene({ task: plan });
  bag.mount(THREE, scene, tracker);
  return { scene, tracker, bag };
};

const helpersOf = (bag) => ({ scripts, anchorAt: (part, place) => bag.anchorAt(part, place), places: (state) => bag.placesFor(state) });

const run = (state, ...actions) => actions.reduce((current, action) => {
  const next = reducePractice(current, action, plan);
  assert.equal(isRejected(next), false, `${JSON.stringify(action)} should be accepted: ${next.reason ?? ''}`);
  return next;
}, state);

// ---- the lesson --------------------------------------------------------------------------------------------------------
test('every step of the bag lesson shows finite hands, a part held in a finite place, and a camera focus that keeps the action in view', () => {
  const { bag } = mount();
  const demo = buildDemo(plan.frames, { script: (frame) => bag.script(frame, helpersOf(bag)) });
  assert.equal(plan.frames.length, 11);
  plan.frames.forEach((frame, index) => {
    assert.ok(frame.action?.type, `frame ${index} has an action`);
    const focus = resolveFocus(bag.focusFor(frame.from));
    [...focus.c, focus.w, focus.h].forEach((n) => assert.ok(Number.isFinite(n), 'finite focus'));
    assert.ok(focus.w > 0 && focus.h > 0, `frame ${index} has a focus`);
    const step = demo.steps[index];
    for (let k = 0; k <= 20; k += 1) {
      const sample = sampleDemo(demo, step.start + (step.duration * k) / 20 - (k === 20 ? 1 : 0));
      assert.equal(sample.index, index);
      sample.hands.forEach((hand) => {
        hand.target.forEach((n) => assert.ok(Number.isFinite(n), `frame ${index} hand`));
        if (hand.visible && sample.progress > 0.35 && sample.progress < 0.7) {
          assert.ok(inView(focus, 1.6, hand.target[0], hand.target[1]), `frame ${index}: the visible hand is inside the camera view (${hand.target.map((n) => n.toFixed(2))})`);
        }
      });
      if (sample.held) {
        sample.held.anchor.forEach((n) => assert.ok(Number.isFinite(n)));
        assert.ok(inView(focus, 1.6, sample.held.anchor[0], sample.held.anchor[1]), `frame ${index}: the carried part stays in view`);
      }
    }
  });
});

test('the bag carries show the right part moving between the right places, and a bag never passes through the tank wall', () => {
  const { bag } = mount();
  const demo = buildDemo(plan.frames, { script: (frame) => bag.script(frame, helpersOf(bag)) });
  const byType = (type) => demo.steps.find((step) => step.frame.action.type === type);
  const carried = (type) => {
    const step = byType(type);
    const seen = [];
    for (let t = 0; t <= step.duration; t += 20) {
      const { held } = sampleDemo(demo, step.start + t);
      if (held) {
        seen.push(held);
      }
    }
    return seen;
  };
  assert.equal(carried('remove')[0].part, 'used');
  assert.equal(carried('dispose')[0].part, 'used');
  assert.equal(carried('fit')[0].part, 'fresh');
  const end = (type) => carried(type).at(-1).anchor;
  assert.ok(end('remove')[0] < -0.4, 'the used bag ends over the tray');
  assert.ok(end('dispose')[0] > 0.8, 'the sealed bag ends over the bin');
  assert.ok(Math.abs(end('fit')[0]) < 0.1 && Math.abs(end('fit')[1] - 0.385) < 0.12, 'the clean bag ends in the tank');
  // The bag is 20 cm wide and hangs 30 cm below the hand. Below the tank rim it must be wholly inside the tank or wholly outside it.
  ['remove', 'dispose', 'fit'].forEach((type) => carried(type).forEach(({ part, anchor: [x, y, z] }) => {
    if (y - 0.3 >= 0.4) {
      return;
    }
    const radii = [[-0.1, -0.043], [0.1, -0.043], [-0.1, 0.043], [0.1, 0.043]].map(([dx, dz]) => Math.hypot(x + dx, z + dz));
    const crossing = radii.some((r) => r > 0.2) && radii.some((r) => r < 0.16);
    assert.equal(crossing, false, `${type}: ${part} crosses the tank wall at (${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)})`);
  }));
});

test('every step of the lesson shows the machine in that state, and the seal strip appears only after the bag is sealed', () => {
  const { bag } = mount();
  const seal = bag.parts.get('used').group.getObjectByName('seal-strip');
  assert.ok(seal);
  plan.frames.forEach((frame) => {
    [frame.from, frame.to].forEach((state) => {
      bag.applyStep(state, { instant: true });
      bag.update(0.016, 0, true);
      const used = bag.parts.get('used').place;
      assert.equal(used, { fitted: 'tank', removed: 'tray', sealed: 'tray', disposed: 'bin' }[state.usedBag]);
      assert.equal(bag.parts.get('fresh').place, state.newBag === 'fitted' ? 'tank' : 'shelf');
      assert.equal(seal.visible, state.usedBag === 'sealed' || state.usedBag === 'disposed', `seal strip at ${frame.action.type} (${state.usedBag})`);
      const pos = bag.parts.get('used').group.position;
      assert.ok(Number.isFinite(pos.x + pos.y + pos.z));
    });
  });
  const start = plan.frames[0].from;
  bag.applyStep(start, { instant: true });
  assert.deepEqual(bag.parts.get('used').group.position.toArray(), [0, 0.385, 0], 'the used bag starts in the tank');
  assert.ok(bag.parts.get('fresh').group.position.y > 0.7, 'the clean bag starts on the shelf');
});

test('the scene of every step disposes cleanly: nothing is left in the tracker, and the bags, tray and bin are removed from the scene', () => {
  const { scene, tracker, bag } = mount();
  plan.frames.forEach((frame) => bag.applyStep(frame.to, { instant: true }));
  const before = tracker.counts();
  assert.ok(before.geometries > 20 && before.materials > 10, 'there is a real model to free');
  bag.setHighlight('used', 'bin');
  bag.dispose();
  tracker.disposeAll();
  const after = tracker.counts();
  assert.deepEqual([after.geometries, after.materials, after.textures, after.objects, after.disposables], [0, 0, 0, 0, 0]);
  assert.equal(scene.children.length, 0);
});

// ---- the practice rules ------------------------------------------------------------------------------------------------
const interactionFor = (bag, start, { pick }) => {
  const events = [];
  const hints = [];
  let state = start;
  const world = { pickPart: () => pick(), pointAt: ({ x, y }, depth) => [x / 1000, y / 1000, depth] };
  const interaction = createPracticeInteraction({
    scene: bag,
    world,
    getState: () => state,
    getActions: () => practiceActions(plan, state),
    validate: (action) => { const next = reducePractice(state, action, plan); return isRejected(next) ? { ok: false, reason: next.reason } : { ok: true }; },
    emit: (action) => { events.push(action); state = reducePractice(state, action, plan); },
    hint: (text) => hints.push(text),
  });
  return { interaction, events, hints, state: () => state };
};

test('the keyboard alone completes the whole bag change, one rule-checked action at a time, in the reference order', () => {
  const { bag } = mount();
  const keys = interactionFor(bag, initialPractice(plan), { pick: () => null });
  const order = [];
  for (let i = 0; i < 40 && !keys.state().complete; i += 1) {
    const before = keys.events.length;
    assert.equal(keys.interaction.keyboard('Enter').ok, true, `step ${i} by keyboard`);
    assert.equal(keys.events.length, before + 1);
    order.push(keys.events.at(-1));
  }
  const final = keys.state();
  assert.equal(final.complete, true);
  assert.deepEqual(order.map((a) => a.type), ['isolate', 'unclip', 'unclip', 'open', 'remove', 'seal', 'dispose', 'fit', 'close', 'secure', 'secure']);
  assert.deepEqual([final.isolated, final.usedBag, final.newBag, final.fill, final.headOpen, final.clips], [true, 'disposed', 'fitted', 0, false, { left: true, right: true }]);
  assert.equal(keys.interaction.keyboard('Enter').ok, false, 'nothing more to do once complete');
});

test('a digit picks that step button, so either clip can be done first', () => {
  const { bag } = mount();
  const keys = interactionFor(bag, run(initialPractice(plan), { type: 'isolate' }), { pick: () => null });
  assert.equal(keys.interaction.keyboard('2').ok, true);
  assert.deepEqual(keys.events, [{ type: 'unclip', clip: 'right' }]);
  assert.equal(keys.state().phase, 'release');
});

test('the rule order of the reference is enforced: each part is refused with the rule\'s own reason until its turn', () => {
  const { bag } = mount();
  const start = initialPractice(plan);
  // Nothing but the plug works before the machine is isolated, and the learner is told why.
  const early = interactionFor(bag, start, { pick: () => 'fresh' });
  assert.equal(early.interaction.pointerDown(1, { x: 0, y: 0 }), false);
  assert.match(early.hints.at(-1), /Switch off and unplug/);
  ['used', 'tape', 'head', 'clipLeft'].forEach((id) => {
    const probe = interactionFor(bag, start, { pick: () => id });
    assert.equal(probe.interaction.pointerDown(1, { x: 0, y: 0 }), false, `${id} cannot be used first`);
    assert.ok(probe.hints.at(-1).length > 10);
    assert.equal(probe.events.length, 0);
  });
  // The reducers refuse the early actions, whoever sends them.
  const rules = interactionFor(bag, start, { pick: () => null });
  [{ type: 'unclip', clip: 'left' }, { type: 'open' }, { type: 'remove' }, { type: 'seal' }, { type: 'dispose', item: 'used' }, { type: 'fit', item: 'new' }, { type: 'close' }].forEach((action) => {
    assert.equal(rules.interaction.act(action).ok, false, `${action.type} before isolating`);
  });
  assert.equal(rules.events.length, 0);
  // Later on: the clean bag, the bin and the tape each wait for their turn.
  const opened = run(start, { type: 'isolate' }, { type: 'unclip', clip: 'left' }, { type: 'unclip', clip: 'right' }, { type: 'open' });
  const fresh = interactionFor(bag, opened, { pick: () => 'fresh' });
  assert.equal(fresh.interaction.pointerDown(1, { x: 0, y: 0 }), false);
  assert.match(fresh.hints.at(-1), /Remove, seal and dispose of the used bag before fitting/);
  const removed = run(opened, { type: 'remove' });
  const early2 = interactionFor(bag, removed, { pick: () => 'used' });
  assert.equal(early2.interaction.act({ type: 'dispose', item: 'used' }).ok, false);
  assert.match(early2.hints.at(-1), /seal the used bag before putting it in the bin/);
  const sealed = run(removed, { type: 'seal' });
  assert.equal(interactionFor(bag, sealed, { pick: () => 'used' }).interaction.act({ type: 'fit', item: 'new' }).ok, false);
  assert.equal(interactionFor(bag, sealed, { pick: () => 'used' }).interaction.act({ type: 'dispose', item: 'new' }).ok, false, 'the bin is for the used bag');
});

test('an invalid drag is rejected: a bag dropped in the wrong place does nothing and the learner is told where it goes', () => {
  const { bag } = mount();
  const opened = run(initialPractice(plan), { type: 'isolate' }, { type: 'unclip', clip: 'left' }, { type: 'unclip', clip: 'right' }, { type: 'open' });
  const wrong = interactionFor(bag, opened, { pick: () => 'used' });
  assert.equal(wrong.interaction.pointerDown(1, { x: 0, y: 380 }), true);
  assert.equal(wrong.interaction.holding, 'used');
  wrong.interaction.pointerMove(1, { x: 980, y: 300 });
  const miss = wrong.interaction.pointerUp(1, { x: 980, y: 300 }); // over the bin: right place, wrong time
  assert.equal(miss.ok, false);
  assert.match(wrong.hints.at(-1), /Put the used bag on the tray/);
  assert.equal(wrong.events.length, 0);
  assert.equal(bag.parts.get('used').held, null, 'the bag is let go');
  assert.equal(bag.parts.get('used').place, 'tank');
  // Dropped over the tray it is accepted.
  wrong.interaction.pointerDown(1, { x: 0, y: 380 });
  wrong.interaction.pointerMove(1, { x: -520, y: 150 });
  assert.equal(wrong.interaction.pointerUp(1, { x: -520, y: 150 }).ok, true);
  assert.deepEqual(wrong.events, [{ type: 'remove' }]);
  // The clean bag dropped beside the machine is a miss too.
  const ready = run(opened, { type: 'remove' }, { type: 'seal' }, { type: 'dispose', item: 'used' });
  const fit = interactionFor(bag, ready, { pick: () => 'fresh' });
  fit.interaction.pointerDown(1, { x: -580, y: 800 });
  fit.interaction.pointerMove(1, { x: 600, y: 150 });
  assert.equal(fit.interaction.pointerUp(1, { x: 600, y: 150 }).ok, false);
  assert.match(fit.hints.at(-1), /clean bag into the machine/);
  assert.equal(fit.events.length, 0);
});

test('dragging and pressing the parts does the whole task with the pointer, each part in its own place', () => {
  const { bag } = mount();
  let picked = null;
  const drive = interactionFor(bag, initialPractice(plan), { pick: () => picked });
  const drag = (part, from, to) => {
    picked = part;
    assert.equal(drive.interaction.pointerDown(1, from), true, `${part} can be picked`);
    drive.interaction.pointerMove(1, to);
    const result = drive.interaction.pointerUp(1, to);
    assert.equal(result.ok, true, `${part}: ${result.reason ?? ''}`);
  };
  const tap = (part) => {
    picked = part;
    assert.equal(drive.interaction.pointerDown(1, { x: 5, y: 5 }), true);
    assert.equal(drive.interaction.pointerUp(1, { x: 6, y: 5 }).ok, true);
  };
  drag('plug', { x: -700, y: 270 }, { x: -700 + (UNPLUG_DISTANCE * 1000 + 60), y: 270 });
  tap('clipLeft');
  tap('clipRight');
  drag('head', { x: 0, y: 620 }, { x: 500, y: 500 });
  drag('used', { x: 0, y: 385 }, { x: -520, y: 150 });
  tap('tape');
  drag('used', { x: -520, y: 340 }, { x: 980, y: 300 });
  drag('fresh', { x: -580, y: 800 }, { x: 0, y: 450 });
  drag('head', { x: 500, y: 640 }, { x: 0, y: 500 });
  tap('clipLeft');
  tap('clipRight');
  assert.equal(drive.state().complete, true);
  assert.equal(drive.events.length, 11);
  assert.equal(drive.interaction.holding, null);
  assert.equal(bag.targetPart(drive.state()), null);
  assert.equal(bag.targetZone(drive.state()), null);
});

test('the part to use next is named for the learner, with its drop area', () => {
  const { bag } = mount();
  let state = initialPractice(plan);
  const seen = [];
  const next = (...actions) => { state = run(state, ...actions); seen.push([bag.targetPart(state), bag.targetZone(state)]); };
  seen.push([bag.targetPart(state), bag.targetZone(state)]);
  next({ type: 'isolate' });
  next({ type: 'unclip', clip: 'left' }, { type: 'unclip', clip: 'right' });
  next({ type: 'open' });
  next({ type: 'remove' });
  next({ type: 'seal' });
  next({ type: 'dispose', item: 'used' });
  next({ type: 'fit', item: 'new' });
  next({ type: 'close' });
  assert.deepEqual(seen, [['plug', null], ['clipLeft', null], ['head', 'rest'], ['used', 'tray'], ['tape', null], ['used', 'bin'], ['fresh', 'machine'], ['head', 'head'], ['clipLeft', null]]);
  assert.equal(bag.label('used'), 'the used bag');
  assert.equal(bag.zoneLabel('bin'), 'in the bin');
  assert.deepEqual(bag.carry.sort(), ['fresh', 'head', 'plug', 'used']);
  assert.deepEqual(bag.press.sort(), ['clipLeft', 'clipRight', 'tape']);
  assert.ok(bag.pickables.length >= 7, 'every usable part can be picked on screen');
});

// ---- the stage loads this scene ---------------------------------------------------------------------------------------
function harness() {
  const frames = new Map();
  let next = 1;
  let stamp = 0;
  const renderer = { renders: 0, disposed: 0, shadowMap: {}, render() { this.renders += 1; }, dispose() { this.disposed += 1; }, setPixelRatio() {}, setSize() {}, clearDepth() {} };
  const env = {
    raf: (callback) => { const id = next; next += 1; frames.set(id, callback); return id; },
    caf: (id) => frames.delete(id),
    matchMedia: () => dom.media,
    IntersectionObserver: null,
    ResizeObserver: null,
  };
  const flush = (count = 400) => {
    for (let i = 0; i < count && frames.size > 0; i += 1) {
      const [id, callback] = [...frames][0];
      frames.delete(id);
      stamp += 16;
      callback(stamp);
    }
  };
  return { renderer, env, frames, flush };
}

test('the stage loads the bag scene for the bag task, shows every step, and frees everything when the learner leaves', async () => {
  dom.media.matches = false;
  const h = harness();
  const lifecycle = new Lifecycle();
  const $host = dom.$('#host').empty();
  const stage = await createVacuumStage({ $host, task: plan, frames: plan.frames, lifecycle }, { loadThree: async () => THREE, createRenderer: () => h.renderer, env: h.env });
  assert.ok(stage.scene instanceof BagScene);
  plan.frames.forEach((_frame, index) => {
    stage.seek(index);
    h.flush();
    const shot = stage.snapshot();
    assert.equal(shot.frameIndex, index);
    [...shot.focus.c, shot.focus.w, shot.focus.h].forEach((n) => assert.ok(Number.isFinite(n)));
  });
  // practice through the buttons under the model
  const events = [];
  stage.onPracticeEvent(({ action }) => events.push(action));
  stage.setPracticeEnabled(true);
  let state = initialPractice(plan);
  stage.setPracticeState(state);
  for (let i = 0; i < 40 && !state.complete; i += 1) {
    $host.find('.mc-3d-action').first().trigger('click');
    assert.equal(events.length, i + 1, `button press ${i} was accepted`);
    state = run(state, events.at(-1));
    stage.setPracticeState(state);
    h.flush();
  }
  assert.equal(state.complete, true);
  assert.equal(stage.scene.parts.get('fresh').place, 'tank');
  lifecycle.destroy();
  assert.equal(h.renderer.disposed, 1);
  assert.equal(h.frames.size, 0);
  assert.equal($host.children().length, 0);
});
