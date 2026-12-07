import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDom } from './helpers/dom.mjs';
import MaintenanceChecklist from '../../Custom-Script/Components/MaintenanceChecklist/MaintenanceChecklist.js';
import InspectionPanel from '../../Custom-Script/Components/Shared/InspectionPanel.js';
import Lifecycle from '../../Custom-Script/Components/Shared/Lifecycle.js';
import { resolveStage } from '../../Custom-Script/Components/MaintenanceChecklist/StageLoader.js';
import { missingStageMethods } from '../../Custom-Script/Components/MaintenanceChecklist/StageContract.js';

let dom;
before(() => { dom = createDom(); });
after(() => dom.close());

const data = (id) => JSON.parse(readFileSync(new URL(`../../Data/Maintenance/${id}.json`, import.meta.url), 'utf8'));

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

async function mount(machineId, options = {}) {
  const $host = dom.$('<div></div>').appendTo('body');
  const clock = fakeClock();
  const component = new MaintenanceChecklist({
    machine: { id: machineId, short: machineId }, maintenance: data(machineId), ctx: {}, clock, supportsWebGL: () => false, reducedMotion: false, ...options,
  });
  await component.mount($host);
  return { component, $host, clock, $: (selector) => $host.find(selector) };
}

const click = ($node) => $node.get(0).click();
const buttonByText = ($, text) => $('button').filter((_index, node) => dom.$(node).text().includes(text));

test('the screen opens on the first task with its lesson, a tab for every task, and practice locked', async () => {
  const { component, $ } = await mount('junior-103');
  assert.equal($('[data-task]').length, 3);
  assert.equal($('[data-task]').first().attr('aria-pressed'), 'true');
  assert.equal($('[data-role="title"]').text(), 'Weekly textile filter wash');
  assert.equal($('[data-role="progress"]').text(), '0 of 3 tasks practised');
  assert.equal($('[data-mode="practice"]').attr('aria-disabled'), 'true');
  assert.match($('[data-role="lock-hint"]').text(), /Watch the lesson to the end/);
  assert.equal($('[data-role="practice"]').prop('hidden'), true);
  assert.equal($('[data-role="lesson"]').prop('hidden'), false);
  assert.equal(component.stageKind, 'text');
  assert.equal($('.mc-text-steps li').length, 16, 'the written stage lists every lesson step');
  assert.equal($('[data-role="count"]').text(), 'Step 1 of 16');
  assert.match($('[data-role="caption"]').text(), /Isolate before weekly filter care/);
  component.destroy();
});

test('pressing Practise before the lesson was watched is refused with a reason and the lesson stays open', async () => {
  const { component, $ } = await mount('junior-103');
  click($('[data-mode="practice"]'));
  assert.equal(component.store.getState().mode, 'lesson');
  assert.match($('[data-role="lesson-status"]').text(), /Watch the lesson to the end first/);
  assert.equal($('[data-role="practice"]').prop('hidden'), true);
  component.destroy();
});

test('Play moves through the lesson on the clock; Pause holds it; the steps, caption and written stage follow', async () => {
  const { component, $, clock } = await mount('junior-103');
  const total = component.plans[0].frames.at(-1).end;
  click($('[data-lesson="toggle"]'));
  assert.equal($('[data-lesson="toggle"]').text(), 'Pause');
  clock.advance(2000);
  assert.equal(component.player.position.index, 1);
  assert.equal($('[data-role="count"]').text(), 'Step 2 of 16');
  assert.match($('[data-role="caption-title"]').text(), /Release the first clip/);
  assert.equal($('.mc-text-steps li.is-current').text(), 'Release the first clip');
  assert.equal($('[data-role="caption"]').attr('aria-live'), 'off', 'captions do not interrupt a screen reader while playing');
  click($('[data-lesson="toggle"]'));
  assert.equal($('[data-lesson="toggle"]').text(), 'Resume');
  assert.equal(clock.timers(), 0);
  const held = component.player.state.elapsed;
  clock.advance(5000);
  assert.equal(component.player.state.elapsed, held);
  click($('[data-lesson="toggle"]'));
  clock.advance(total);
  assert.equal($('[data-lesson="toggle"]').text(), 'Replay');
  assert.match($('[data-role="count"]').text(), /Step 16 of 16 · watched/);
  assert.equal(component.store.getState().tasks.filter.lesson.watched, true);
  assert.equal($('[data-mode="practice"]').attr('aria-disabled'), 'false');
  component.destroy();
});

test('Previous, Next, the step slider, captions and speed all work from the keyboard-reachable controls', async () => {
  const { component, $ } = await mount('junior-103');
  click($('[data-lesson="next"]'));
  click($('[data-lesson="next"]'));
  assert.equal(component.player.position.index, 2);
  click($('[data-lesson="previous"]'));
  assert.equal(component.player.position.index, 1);
  const $seek = $('[data-lesson="seek"]');
  assert.equal($seek.attr('max'), '15');
  $seek.val('9').trigger('input');
  assert.equal(component.player.position.index, 9);
  assert.equal(component.store.getState().tasks.filter.lesson.index, 9, 'lesson progress is kept in the state');
  $('[data-lesson="captions"]').prop('checked', false).trigger('change');
  assert.equal($('[data-role="caption"]').prop('hidden'), true);
  $('[data-lesson="speed"]').val('2').trigger('change');
  assert.equal(component.player.state.speed, 2);
  click($('[data-lesson="replay"]'));
  assert.equal(component.player.position.index, 0);
  assert.equal($('button[data-lesson]').toArray().every((node) => node.tagName === 'BUTTON' && node.type === 'button'), true);
  component.destroy();
});

test('after the lesson is watched, practice works with buttons: a wrong choice is refused with its reason, the right one moves on, and the task completes', async () => {
  const { component, $ } = await mount('junior-103');
  click($('[data-task="terminals"]'));
  await component.whenReady();
  assert.equal($('[data-role="title"]').text(), 'Inspect the connector');
  const frames = component.plans[2].frames;
  frames.forEach(() => click($('[data-lesson="next"]')));
  assert.equal(component.store.getState().tasks.terminals.lesson.watched, true);
  click($('[data-mode="practice"]'));
  assert.equal(component.store.getState().mode, 'practice');
  assert.equal($('[data-role="practice"]').prop('hidden'), false);
  assert.equal($('[data-role="lesson"]').prop('hidden'), true);
  assert.equal($('.mc-steps li[aria-current="step"]').text().includes('Switch off & unplug'), true);

  click(buttonByText($, 'Isolate before checking'));
  assert.equal(component.store.getState().tasks.terminals.practice.isolated, true);
  const areas = $('.mc-action');
  assert.equal(areas.length, 3);
  click(buttonByText($, 'Pins and casing'));
  click(buttonByText($, 'Cable entry'));
  click(buttonByText($, 'Heat mark'));
  assert.equal(component.store.getState().tasks.terminals.practice.phase, 'decide');
  assert.match($('[data-role="p-feedback"]').text(), /Heat marks/);

  const before = component.store.getState().tasks.terminals.practice;
  click(buttonByText($, 'No visible concern'));
  assert.equal(component.store.getState().tasks.terminals.practice, before, 'a defect cannot be passed as no concern');
  assert.match($('[data-role="p-feedback"]').text(), /Do not treat this as a clear inspection/);
  assert.equal($('[data-role="p-feedback"]').hasClass('is-refused'), true);

  click(buttonByText($, 'Remove from use & report'));
  assert.equal(component.store.getState().tasks.terminals.practice.complete, true);
  assert.equal($('.mc-done').prop('hidden'), false);
  assert.equal($('[data-role="progress"]').text(), '1 of 3 tasks practised');
  assert.equal($('[data-task="terminals"]').hasClass('is-done'), true);
  assert.equal($('[data-role="all-done"]').prop('hidden'), true);

  click($('[data-role="p-reset"]'));
  assert.equal(component.store.getState().tasks.terminals.practice.complete, false);
  assert.equal(component.store.getState().tasks.terminals.lesson.watched, true, 'reset does not undo the lesson');
  assert.equal($('[data-role="progress"]').text(), '0 of 3 tasks practised');
  component.destroy();
});

test('each task remembers its own lesson position while the learner moves between tasks', async () => {
  const { component, $ } = await mount('junior-103');
  click($('[data-lesson="next"]'));
  click($('[data-lesson="next"]'));
  click($('[data-lesson="next"]'));
  click($('[data-task="bag"]'));
  await component.whenReady();
  assert.equal($('[data-role="title"]').text(), 'Change the dust bag');
  assert.equal(component.player.position.index, 0);
  assert.equal($('.mc-text-steps li').length, 11);
  click($('[data-task="filter"]'));
  await component.whenReady();
  assert.equal(component.player.position.index, 3, 'the filter lesson is where it was left');
  assert.equal($('[data-role="count"]').text(), 'Step 4 of 16');
  component.destroy();
});

test('a Hard checklist uses the observation panel: isolate first, observations in order, then report; the part to look at is announced', async () => {
  const parts = [];
  const { component, $ } = await mount('motor-1ph', { onPart: (part) => parts.push(part) });
  assert.equal($('[data-task]').length, 3, 'three checklists');
  assert.equal($('[data-role="title"]').text(), 'Enclosure, cooling and mounting');
  assert.equal($('.mc-text-steps li').length, 5);
  for (let step = 0; step < 5; step += 1) {
    click($('[data-lesson="next"]'));
  }
  click($('[data-mode="practice"]'));
  assert.equal($('.mc-inspection').length, 1);
  assert.deepEqual(parts, ['overview']);
  click(buttonByText($, 'Inspect the fan guard'));
  assert.match($('[data-role="p-feedback"]').text(), /Isolate the virtual equipment before recording/);
  assert.equal($('[data-role="p-feedback"]').hasClass('is-refused'), true);
  click(buttonByText($, 'Isolate virtual equipment'));
  assert.deepEqual(parts, ['overview', 'cowl']);
  click(buttonByText($, 'Observe the capacitor enclosure'));
  assert.match($('[data-role="p-feedback"]').text(), /Do this first: Inspect the fan guard\./);
  click(buttonByText($, 'Inspect the fan guard'));
  click(buttonByText($, 'Observe the mounting'));
  click(buttonByText($, 'Observe the capacitor enclosure'));
  assert.match($('[data-role="p-finding"]').text(), /damaged capacitor housing is represented by the amber marker/);
  assert.equal($('.mc-report button').length, 2);
  click(buttonByText($, 'No concern'));
  assert.match($('[data-role="p-feedback"]').text(), /Do not clear the equipment/);
  assert.equal(component.store.getState().tasks['motor-1ph-1'].practice.complete, false);
  click(buttonByText($, 'Remove from use & report'));
  assert.equal(component.store.getState().tasks['motor-1ph-1'].practice.complete, true);
  assert.equal(parts.at(-1), null);
  component.destroy();
});

test('the 3D stage slot: a stage that keeps the contract is given the frames, is played, paused, seeked and told when practice starts', async () => {
  const calls = [];
  let created = null;
  let listener = null;
  const loadStage = async () => ({
    default: (options) => {
      created = options;
      return {
        play: () => calls.push('play'), pause: () => calls.push('pause'), seek: (index) => calls.push(`seek:${index}`),
        setPracticeEnabled: (value) => calls.push(`practice:${value}`), onPracticeEvent: (callback) => { listener = callback; },
        setPracticeState: (state) => calls.push(`state:${state.phase}`), destroy: () => calls.push('destroy'),
      };
    },
  });
  const { component, $, clock } = await mount('junior-429', { loadStage, supportsWebGL: () => true });
  assert.equal(component.stageKind, 'three');
  assert.equal(created.task.id, 'wet-filter');
  assert.equal(created.frames.length, 16);
  assert.ok(created.frames.every((frame) => frame.from && frame.to && frame.action));
  assert.equal(created.$host.length, 1);
  assert.equal(typeof created.lifecycle.add, 'function');
  assert.deepEqual(calls.slice(0, 2), ['seek:0', 'practice:false']);
  click($('[data-lesson="toggle"]'));
  clock.advance(2000);
  click($('[data-lesson="toggle"]'));
  assert.ok(calls.includes('play') && calls.includes('pause'));
  assert.ok(calls.includes('seek:1'), 'the stage is told when the lesson moves to the next frame');

  // the learner drags something on the model before the lesson was watched: refused, nothing changes
  const before = component.store.getState();
  listener({ action: { type: 'isolate' } });
  assert.equal(component.store.getState(), before);
  assert.match($('[data-role="p-feedback"]').text(), /Watch the lesson to the end first/);

  component.plans[0].frames.forEach(() => click($('[data-lesson="next"]')));
  click($('[data-mode="practice"]'));
  assert.ok(calls.includes('practice:true'));
  listener({ action: { type: 'open' } });
  assert.equal(component.store.getState().tasks['wet-filter'].practice.isolated, false, 'a wrong drag is refused');
  assert.match($('[data-role="p-feedback"]').text(), /next step/);
  listener({ action: { type: 'isolate' } });
  assert.equal(component.store.getState().tasks['wet-filter'].practice.isolated, true);
  assert.ok(calls.includes('state:release'), 'the stage sees the new practice state');
  component.destroy();
  assert.ok(calls.includes('destroy'));
});

test('without WebGL, or when the 3D module is missing, broken or does not keep the contract, the written stage is used instead', async () => {
  const plan = { kind: 'lesson', id: 'bag' };
  assert.equal((await resolveStage(plan, { supportsWebGL: () => false })).kind, 'text');
  assert.equal((await resolveStage({ kind: 'inspection' }, { supportsWebGL: () => true, loadVacuumStage: async () => ({ default: () => ({}) }) })).kind, 'text');
  const missing = await resolveStage(plan, { supportsWebGL: () => true, loadVacuumStage: () => Promise.reject(new Error('Cannot find module')) });
  assert.equal(missing.kind, 'text');
  assert.match(missing.reason, /could not be loaded/);
  assert.equal((await resolveStage(plan, { supportsWebGL: () => true, loadVacuumStage: async () => ({}) })).kind, 'text');

  const broken = await mount('junior-103', { supportsWebGL: () => true, loadStage: async () => ({ default: () => ({ play() {} }) }) });
  assert.equal(broken.component.stageKind, 'text');
  assert.equal(broken.$('.mc-text-steps li').length, 16);
  broken.component.destroy();
  const throwing = await mount('junior-103', { supportsWebGL: () => true, loadStage: async () => ({ default: () => { throw new Error('no GPU'); } }) });
  assert.equal(throwing.component.stageKind, 'text');
  throwing.component.destroy();
  assert.deepEqual(missingStageMethods({ play() {} }).sort(), ['destroy', 'onPracticeEvent', 'pause', 'seek', 'setPracticeEnabled']);
});

test('with reduced motion the lesson does not play by itself and says how to go through it', async () => {
  const { component, $, clock } = await mount('junior-103', { reducedMotion: true });
  click($('[data-lesson="toggle"]'));
  assert.match($('[data-role="lesson-status"]').text(), /Reduced motion is on/);
  assert.equal(clock.timers(), 0);
  click($('[data-lesson="next"]'));
  assert.equal(component.player.position.index, 1);
  component.destroy();
});

test('progress can be saved and given back when the screen is opened again', async () => {
  const saved = [];
  const first = await mount('junior-103', { onProgress: (snapshot) => saved.push(snapshot) });
  first.component.plans[0].frames.forEach(() => click(first.$('[data-lesson="next"]')));
  assert.ok(saved.length > 0);
  const progress = JSON.parse(JSON.stringify(first.component.snapshot()));
  first.component.destroy();
  const second = await mount('junior-103', { progress });
  assert.equal(second.$('[data-mode="practice"]').attr('aria-disabled'), 'false');
  assert.equal(second.component.player.state.watched, true);
  second.component.destroy();
});

test('leaving the screen leaves nothing behind: no listeners, no clock, no markup, the stage is destroyed', async () => {
  let destroyed = 0;
  const loadStage = async () => ({
    default: () => ({ play() {}, pause() {}, seek() {}, setPracticeEnabled() {}, onPracticeEvent() {}, destroy: () => { destroyed += 1; } }),
  });
  const { component, $host, clock, $ } = await mount('junior-103', { loadStage, supportsWebGL: () => true });
  const root = $('.mc').get(0);
  click($('[data-lesson="toggle"]'));
  assert.equal(clock.timers(), 1);
  assert.ok(component.lifecycle.listenerCount() > 0);
  assert.ok(dom.$._data(root, 'events'), 'the screen listens while it is open');
  component.destroy();
  assert.equal(component.lifecycle.listenerCount(), 0);
  assert.equal(clock.timers(), 0);
  assert.equal($host.children().length, 0);
  assert.equal(dom.$._data(root, 'events'), undefined);
  assert.equal(destroyed, 1);
  component.destroy();
  assert.equal(destroyed, 1, 'destroying twice is harmless');
});

test('leaving while the 3D stage is still loading does not leave a stage behind', async () => {
  let release = null;
  let destroyed = 0;
  let created = 0;
  const loadStage = () => new Promise((resolve) => {
    release = () => resolve({
      default: () => {
        created += 1;
        return { play() {}, pause() {}, seek() {}, setPracticeEnabled() {}, onPracticeEvent() {}, destroy: () => { destroyed += 1; } };
      },
    });
  });
  const $host = dom.$('<div></div>').appendTo('body');
  const component = new MaintenanceChecklist({ machine: { id: 'junior-103' }, maintenance: data('junior-103'), ctx: {}, clock: fakeClock(), supportsWebGL: () => true, loadStage, reducedMotion: false });
  const mounting = component.mount($host);
  await Promise.resolve();
  component.destroy();
  release();
  await mounting;
  assert.equal(created, 0, 'a stage is not even built for a screen that was left');
  assert.equal(destroyed, 0);
  assert.equal(component.lifecycle.listenerCount(), 0);
});

test('InspectionPanel works on its own beside a machine model: observe(part) is what a click on the model calls', () => {
  const task = data('hyper-2000b').tasks[0];
  const $host = dom.$('<div></div>').appendTo('body');
  const lifecycle = new Lifecycle();
  const parts = [];
  const events = [];
  const panel = new InspectionPanel({ $host, task, machineId: 'hyper-2000b', lifecycle, onPart: (part) => parts.push(part), onEvent: (event) => events.push(`${event.type}:${event.ok}`) });
  assert.equal(panel.observe('squeegee').ok, false, 'isolate first');
  assert.equal(panel.isolate().ok, true);
  assert.equal(panel.observe('filter').ok, false, 'out of order');
  assert.match($host.find('[data-role="p-feedback"]').text(), /Do this first: Observe the squeegee blades\./);
  assert.equal(panel.observe('squeegee').ok, true);
  assert.equal(panel.observe('solution-filter').ok, true);
  assert.equal(panel.observe('filter').ok, true);
  assert.equal(panel.report('clear').ok, false);
  assert.equal(panel.getState().complete, false);
  assert.equal(panel.report('report').ok, true);
  assert.equal(panel.getState().complete, true);
  assert.deepEqual(parts, ['overview', 'squeegee', 'solution-filter', 'filter', null]);
  assert.deepEqual(events.slice(0, 2), ['check:false', 'isolate:true']);
  panel.reset();
  assert.equal(panel.getState().complete, false);
  assert.equal($host.find('.mc-practice').length, 1);
  lifecycle.destroy();
  assert.equal($host.children().length, 0);
  assert.equal(lifecycle.listenerCount(), 0);
});

test('the lesson speed the learner picks reaches the 3D stage when it opens and when it changes', async () => {
  const speeds = [];
  const loadStage = async () => ({
    default: () => ({
      play() {}, pause() {}, seek() {}, setPracticeEnabled() {}, onPracticeEvent() {}, destroy() {}, setSpeed: (value) => speeds.push(value),
    }),
  });
  const { component, $ } = await mount('junior-103', { loadStage, supportsWebGL: () => true });
  assert.deepEqual(speeds, [1], 'a newly opened stage starts at the current speed');
  $('[data-lesson="speed"]').val('2').get(0).dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.equal(speeds.at(-1), 2);
  component.destroy();
});

test('every hand frame of a vacuum lesson lasts long enough for the hand to arrive, act and leave', async () => {
  const { component } = await mount('junior-103');
  component.plans.forEach((plan) => {
    plan.frames.forEach((frame) => assert.ok(frame.durationMs >= 1750, `${plan.id} ${frame.id} lasts ${frame.durationMs} ms`));
    plan.frames.forEach((frame, index) => assert.equal(frame.start, index === 0 ? 0 : plan.frames[index - 1].end, 'the lesson clock follows the same lengths'));
  });
  component.destroy();
});

test('the written stage only says 3D is unavailable when 3D was wanted and could not be used', async () => {
  const written = await mount('megger', { supportsWebGL: () => true });
  assert.equal(written.component.stageKind, 'text');
  assert.doesNotMatch(written.$('.mc-text-note').text(), /not available/i, 'WebGL works, so the page must not claim 3D is missing');
  assert.match(written.$('.mc-text-note').text(), /written steps/i);
  written.component.destroy();
  const failed = await mount('junior-103', { supportsWebGL: () => false });
  assert.match(failed.$('.mc-text-note').text(), /3D view is not available/i);
  failed.component.destroy();
});

test('when the lesson ends a Now you try button opens the practice, and the stage can go full screen', async () => {
  const { component, $ } = await mount('junior-103');
  const $try = $('[data-lesson="try"]');
  assert.equal($try.prop('hidden'), true, 'not shown while the lesson is still running');
  component.plans[0].frames.forEach(() => click($('[data-lesson="next"]')));
  click($('[data-lesson="next"]'));
  assert.equal(component.player.state.watched, true);
  assert.equal($try.prop('hidden'), false);
  click($try);
  assert.equal(component.store.getState().mode, 'practice');
  click($('[data-mode="lesson"]'));
  const stageNode = $('[data-role="stage"]').get(0);
  let asked = 0;
  stageNode.requestFullscreen = () => { asked += 1; return Promise.resolve(); };
  click($('[data-lesson="full"]'));
  assert.equal(asked, 1);
  assert.equal($('[data-lesson="full"]').text(), 'Exit full screen');
  component.destroy();
});
