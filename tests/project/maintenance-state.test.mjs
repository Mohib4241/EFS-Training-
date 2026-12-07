import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setTransport } from '../../Custom-Script/Services/AjaxService.js';
import * as DataService from '../../Custom-Script/Services/DataService.js';
import Store from '../../Custom-Script/Components/Shared/Store.js';
import { MACHINES } from '../../Custom-Script/Utils/Constants.js';
import { buildPlans } from '../../Custom-Script/Components/MaintenanceChecklist/TaskPlan.js';
import { allPracticed, createInitialState, createReducer, isLocked, isPracticed, practicedCount, snapshot } from '../../Custom-Script/Components/MaintenanceChecklist/MaintenanceChecklistState.js';

before(() => setTransport(async (options) => {
  try {
    return JSON.parse(await readFile(new URL(`../..${options.url}`, import.meta.url), 'utf8'));
  } catch {
    throw { status: 404 };
  }
}));
after(() => setTransport(null));

const open = async (machineId) => {
  const maintenance = await DataService.getMaintenance(machineId);
  const plans = buildPlans(maintenance);
  return { plans, store: new Store(createReducer(plans), () => createInitialState(plans, { machineId })) };
};

/** Watch a task's lesson to the end the way the screen reports it. */
const watch = (store, task) => store.dispatch({ type: 'lesson/watched', task });

test('all nine machines load their own tasks through the real fixtures, and each task builds into a plan with a lesson', async () => {
  const expected = {
    'junior-103': ['filter', 'bag', 'terminals'],
    'junior-429': ['wet-filter', 'bag', 'terminals'],
    'hyper-2000b': ['observation'],
  };
  for (const { id, department } of MACHINES) {
    const { plans, store } = await open(id);
    const ids = plans.map((plan) => plan.id);
    if (expected[id]) {
      assert.deepEqual(ids, expected[id], id);
    }
    if (department === 'hard') {
      assert.equal(plans.length, 3, `${id} keeps its three checklists`);
      plans.forEach((plan) => assert.equal(plan.ruleId, 'hard-inspection'));
    }
    plans.forEach((plan) => {
      assert.ok(plan.frames.length >= 5, `${id}/${plan.id} has lesson frames`);
      assert.ok(plan.frames.every((frame) => frame.title && frame.body && frame.durationMs > 0));
      assert.equal(plan.frames.at(-1).to.complete, true);
    });
    const state = store.getState();
    assert.equal(state.selected, plans[0].id);
    assert.equal(state.mode, 'lesson');
    assert.equal(state.machineId, id);
  }
});

test('the vacuums get filter, bag and connector tasks with their own wording and the scrubber its own observation lesson', async () => {
  const j103 = (await open('junior-103')).plans;
  const j429 = (await open('junior-429')).plans;
  assert.equal(j103[0].title, 'Weekly textile filter wash');
  assert.equal(j429[0].title, 'Weekly caged filter wash');
  assert.equal(j103[1].title, 'Change the dust bag');
  assert.equal(j429[1].title, 'Change dry dust bag');
  assert.equal(j103[0].cadence.label, 'Weekly');
  assert.match(j103[0].cadence.source, /not an OEM interval/);
  assert.equal(j103[1].scenario.triggerPercent, 70);
  assert.equal(j103[2].areas.length, 3);
  const scrubber = (await open('hyper-2000b')).plans[0];
  assert.equal(scrubber.ruleId, 'scrubber-observation');
  assert.deepEqual(scrubber.checks.map((check) => check.part), ['squeegee', 'solution-filter', 'filter']);
  assert.equal(scrubber.frames.at(-1).title, 'Keep a visible defect out of service');
});

test('practice is locked until the lesson of that task has been watched to the end', async () => {
  const { store } = await open('junior-103');
  assert.equal(isLocked(store.getState(), 'filter'), true);
  const before = store.getState();
  const result = store.dispatch({ type: 'mode/set', mode: 'practice' });
  assert.equal(result.ok, false);
  assert.match(result.reason, /Watch the lesson to the end/);
  assert.equal(store.getState(), before);
  const act = store.dispatch({ type: 'practice/act', task: 'filter', action: { type: 'isolate' } });
  assert.equal(act.ok, false, 'no practice action works while locked');
  assert.equal(store.getState(), before);
  assert.equal(store.dispatch({ type: 'lesson/progress', task: 'filter', index: 15 }).ok, true);
  assert.equal(isLocked(store.getState(), 'filter'), true, 'reaching the last frame is not the same as watching it');
  watch(store, 'filter');
  assert.equal(isLocked(store.getState(), 'filter'), false);
  assert.equal(isLocked(store.getState(), 'bag'), true, 'each task has its own lock');
  assert.equal(store.dispatch({ type: 'mode/set', mode: 'practice' }).ok, true);
  assert.equal(store.getState().mode, 'practice');
});

test('lesson progress and practice progress are kept apart: neither one moves the other', async () => {
  const { store } = await open('junior-103');
  watch(store, 'filter');
  store.dispatch({ type: 'mode/set', mode: 'practice' });
  const lessonBefore = store.getState().tasks.filter.lesson;
  assert.equal(store.dispatch({ type: 'practice/act', task: 'filter', action: { type: 'isolate' } }).ok, true);
  assert.equal(store.getState().tasks.filter.practice.isolated, true);
  assert.equal(store.getState().tasks.filter.lesson, lessonBefore, 'practice did not touch the lesson');
  const practiceBefore = store.getState().tasks.filter.practice;
  store.dispatch({ type: 'lesson/progress', task: 'filter', index: 3 });
  assert.equal(store.getState().tasks.filter.lesson.index, 3);
  assert.equal(store.getState().tasks.filter.practice, practiceBefore, 'the lesson did not touch practice');
  assert.equal(store.getState().tasks.bag.practice.isolated, false, 'another task is untouched');
});

test('a wrong or invalid practice action is refused and the whole state stays the very same object', async () => {
  const { store } = await open('junior-103');
  watch(store, 'bag');
  store.dispatch({ type: 'task/select', id: 'bag' });
  store.dispatch({ type: 'mode/set', mode: 'practice' });
  const before = store.getState();
  const cases = [
    { type: 'practice/act', task: 'bag', action: { type: 'open' } },
    { type: 'practice/act', task: 'bag', action: { type: 'unclip', clip: 'left' } },
    { type: 'practice/act', task: 'bag', action: { type: 'explode' } },
    { type: 'practice/act', task: 'bag', action: null },
    { type: 'practice/act', task: 'nothing', action: { type: 'isolate' } },
    { type: 'practice/act', action: { type: 'isolate' } },
    { type: 'lesson/progress', task: 'bag', index: 99 },
    { type: 'lesson/progress', task: 'bag', index: 1.5 },
    { type: 'lesson/progress', task: 'bag', index: Number.NaN },
    { type: 'task/select', id: 'nothing' },
    { type: 'mode/set', mode: 'exam' },
    { type: 'wipe' },
  ];
  cases.forEach((action) => {
    const result = store.dispatch(action);
    assert.equal(result.ok, false, JSON.stringify(action));
    assert.ok(result.reason.length > 0);
    assert.equal(store.getState(), before);
  });
});

test('reset sends one task back to its first step and leaves its lesson, the other tasks and the count alone', async () => {
  const { plans, store } = await open('junior-103');
  const terminals = plans.find((plan) => plan.id === 'terminals');
  watch(store, 'terminals');
  watch(store, 'bag');
  store.dispatch({ type: 'task/select', id: 'terminals' });
  store.dispatch({ type: 'mode/set', mode: 'practice' });
  terminals.frames.forEach((frame) => assert.equal(store.dispatch({ type: 'practice/act', task: 'terminals', action: frame.action }).ok, true));
  store.dispatch({ type: 'practice/act', task: 'bag', action: { type: 'isolate' } });
  assert.equal(isPracticed(store.getState(), 'terminals'), true);
  assert.equal(practicedCount(store.getState()), 1);
  assert.equal(allPracticed(store.getState()), false);
  store.dispatch({ type: 'practice/reset', task: 'terminals' });
  const state = store.getState();
  assert.equal(isPracticed(state, 'terminals'), false);
  assert.equal(state.tasks.terminals.practice.phase, 'isolate');
  assert.deepEqual(state.tasks.terminals.practice.checks, []);
  assert.equal(state.tasks.terminals.lesson.watched, true, 'the lesson is still watched');
  assert.equal(state.tasks.bag.practice.isolated, true, 'the other task keeps its progress');
  assert.equal(practicedCount(state), 0);
  assert.equal(store.dispatch({ type: 'practice/reset', task: 'nothing' }).ok, false);
});

test('finishing every task practice completes the checklist', async () => {
  const { plans, store } = await open('motor-3ph');
  plans.forEach((plan) => {
    watch(store, plan.id);
    store.dispatch({ type: 'task/select', id: plan.id });
    store.dispatch({ type: 'mode/set', mode: 'practice' });
    plan.frames.forEach((frame) => assert.equal(store.dispatch({ type: 'practice/act', task: plan.id, action: frame.action }).ok, true, `${plan.id} ${frame.id}`));
  });
  assert.equal(allPracticed(store.getState()), true);
});

test('choosing another task goes back to the lesson unless that lesson was already watched', async () => {
  const { store } = await open('junior-103');
  watch(store, 'filter');
  store.dispatch({ type: 'mode/set', mode: 'practice' });
  store.dispatch({ type: 'task/select', id: 'bag' });
  assert.equal(store.getState().selected, 'bag');
  assert.equal(store.getState().mode, 'lesson', 'bag was not watched yet');
  watch(store, 'bag');
  store.dispatch({ type: 'mode/set', mode: 'practice' });
  store.dispatch({ type: 'task/select', id: 'filter' });
  assert.equal(store.getState().mode, 'practice');
});

test('saved progress comes back: lesson position and watched, and practice only when it still fits the task', async () => {
  const { plans, store } = await open('junior-103');
  watch(store, 'filter');
  store.dispatch({ type: 'task/select', id: 'filter' });
  store.dispatch({ type: 'mode/set', mode: 'practice' });
  store.dispatch({ type: 'practice/act', task: 'filter', action: { type: 'isolate' } });
  store.dispatch({ type: 'lesson/progress', task: 'bag', index: 4 });
  const saved = JSON.parse(JSON.stringify(snapshot(store.getState())));
  const restored = createInitialState(plans, { machineId: 'junior-103', progress: saved });
  assert.equal(restored.tasks.filter.lesson.watched, true);
  assert.equal(restored.tasks.filter.practice.isolated, true);
  assert.equal(restored.tasks.bag.lesson.index, 4);
  assert.equal(restored.tasks.bag.lesson.watched, false);
  const tampered = { selected: 'nope', tasks: { filter: { lesson: { index: 99, watched: true }, practice: { kind: 'bag', phase: 'x' } }, bag: { lesson: { index: 3, watched: false }, practice: { kind: 'bag', isolated: true } } } };
  const safe = createInitialState(plans, { machineId: 'junior-103', progress: tampered });
  assert.equal(safe.selected, 'filter');
  assert.equal(safe.tasks.filter.lesson.index, 15, 'an index past the end is clamped');
  assert.equal(safe.tasks.filter.practice.isolated, false, 'a practice state of the wrong shape is dropped');
  assert.equal(safe.tasks.bag.practice.isolated, false, 'practice is not restored for an unwatched lesson');
  assert.equal(store.dispatch({ type: 'task/select', id: 'filter' }).ok, true);
});
