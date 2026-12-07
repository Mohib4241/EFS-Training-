import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPlan, buildPlans, TaskPlanError } from '../../Custom-Script/Components/MaintenanceChecklist/TaskPlan.js';
import { initialPractice, practiceActions, practiceInstruction, practiceSteps, reducePractice } from '../../Custom-Script/Components/MaintenanceChecklist/PracticeState.js';
import { isRejected } from '../../Custom-Script/Components/MaintenanceChecklist/Tasks/Common.js';

const load = (id) => JSON.parse(readFileSync(new URL(`../../Data/Maintenance/${id}.json`, import.meta.url), 'utf8'));
const plansOf = (id) => Object.fromEntries(buildPlans(load(id)).map((plan) => [plan.id, plan]));
const j103 = plansOf('junior-103');
const j429 = plansOf('junior-429');

/** Do an action and expect it to be accepted. */
function accept(plan, state, action) {
  const next = reducePractice(state, action, plan);
  assert.equal(isRejected(next), false, `${JSON.stringify(action)} should be accepted: ${next.reason}`);
  return next;
}

/** Try an action and expect it to be refused with a reason, leaving the state exactly as it was. */
function refuse(plan, state, action, pattern) {
  const frozen = JSON.stringify(state);
  const next = reducePractice(state, action, plan);
  assert.equal(isRejected(next), true, `${JSON.stringify(action)} should be refused`);
  assert.match(next.reason, pattern);
  assert.equal(JSON.stringify(state), frozen, 'the state did not change');
}

const runFrames = (plan, upTo = plan.frames.length) => plan.frames.slice(0, upTo).reduce((state, frame) => accept(plan, state, frame.action), initialPractice(plan));

test('the dust bag is over the 70% trigger, so the scenario says so, and nothing can be touched before the machine is isolated', () => {
  const plan = j103.bag;
  const start = initialPractice(plan);
  assert.equal(start.fill, 80);
  assert.equal(start.trigger, 70);
  assert.equal(start.due, true);
  assert.match(start.note, /80% full, above this scenario's 70% trigger/);
  refuse(plan, start, { type: 'unclip', clip: 'left' }, /Switch off and unplug/);
  refuse(plan, start, { type: 'open' }, /Switch off and unplug/);
  refuse(plan, start, { type: 'remove' }, /Switch off and unplug/);
  refuse(plan, start, { type: 'dispose', item: 'used' }, /Switch off and unplug/);
  const isolated = accept(plan, start, { type: 'isolate' });
  assert.equal(isolated.isolated, true);
  assert.equal(isolated.phase, 'release');
});

test('bag change: the head only opens after both clips, the bag is sealed before the bin, the clean bag goes in only after the old one is gone', () => {
  const plan = j103.bag;
  let state = accept(plan, initialPractice(plan), { type: 'isolate' });
  refuse(plan, state, { type: 'open' }, /next step/);
  state = accept(plan, state, { type: 'unclip', clip: 'left' });
  refuse(plan, state, { type: 'unclip', clip: 'left' }, /already released/);
  refuse(plan, state, { type: 'open' }, /next step/);
  state = accept(plan, state, { type: 'unclip', clip: 'right' });
  state = accept(plan, state, { type: 'open' });
  assert.match(state.note, /80% full, above this scenario's 70% trigger/);
  refuse(plan, state, { type: 'fit', item: 'new' }, /Remove, seal and dispose of the used bag/);
  state = accept(plan, state, { type: 'remove' });
  refuse(plan, state, { type: 'dispose', item: 'used' }, /Remove and seal the used bag/);
  state = accept(plan, state, { type: 'seal' });
  refuse(plan, state, { type: 'dispose', item: 'new' }, /bin is for the sealed used bag/);
  state = accept(plan, state, { type: 'dispose', item: 'used' });
  refuse(plan, state, { type: 'fit', item: 'used' }, /clean replacement bag/);
  refuse(plan, state, { type: 'secure', clip: 'left' }, /Fit the clean bag/);
  state = accept(plan, state, { type: 'fit', item: 'new' });
  assert.equal(state.fill, 0);
  state = accept(plan, state, { type: 'close' });
  state = accept(plan, state, { type: 'secure', clip: 'left' });
  assert.equal(state.complete, false);
  state = accept(plan, state, { type: 'secure', clip: 'right' });
  assert.equal(state.complete, true);
  assert.match(state.note, /Power stays isolated/);
  refuse(plan, state, { type: 'unclip', clip: 'left' }, /complete/);
});

test('weekly filter wash: water, rinse, rack and refit must happen in the right order with the same filter', () => {
  for (const plan of [j103.filter, j429['wet-filter']]) {
    let state = initialPractice(plan);
    refuse(plan, state, { type: 'tap' }, /remove and inspect the filter before using water/);
    refuse(plan, state, { type: 'wash' }, /next step/);
    state = accept(plan, state, { type: 'isolate' });
    state = accept(plan, state, { type: 'unclip', clip: 'left' });
    state = accept(plan, state, { type: 'unclip', clip: 'right' });
    refuse(plan, state, { type: 'remove' }, /next step/);
    state = accept(plan, state, { type: 'open' });
    state = accept(plan, state, { type: 'remove' });
    assert.equal(state.filter, 'tray');
    refuse(plan, state, { type: 'inspect', choice: 'paper' }, /Do not water-wash paper media/);
    refuse(plan, state, { type: 'tap' }, /remove and inspect the filter before using water/);
    state = accept(plan, state, { type: 'inspect', choice: 'washable' });
    refuse(plan, state, { type: 'wash' }, /turn on clean water/);
    state = accept(plan, state, { type: 'tap' });
    assert.equal(state.waterOn, true);
    state = accept(plan, state, { type: 'wash' });
    assert.equal(state.wet, true);
    refuse(plan, state, { type: 'rack' }, /turn the tap off/);
    state = accept(plan, state, { type: 'tap' });
    refuse(plan, state, { type: 'tap' }, /Water is already off/);
    state = accept(plan, state, { type: 'rack' });
    refuse(plan, state, { type: 'fit' }, /next step/);
    state = accept(plan, state, { type: 'dry' });
    refuse(plan, state, { type: 'confirm-dry', choice: 'wet' }, /Do not refit a wet filter/);
    assert.equal(state.wet, true, 'a wet filter stays wet');
    state = accept(plan, state, { type: 'confirm-dry', choice: 'dry' });
    state = accept(plan, state, { type: 'fit' });
    refuse(plan, state, { type: 'secure', clip: 'left' }, /next step/);
    state = accept(plan, state, { type: 'close' });
    state = accept(plan, state, { type: 'secure', clip: 'left' });
    state = accept(plan, state, { type: 'secure', clip: 'right' });
    assert.equal(state.complete, true, plan.id);
    assert.match(state.note, /Power stays isolated/);
  }
});

test('connector check: a defect cannot be passed as "no concern", and the report only comes after all three areas were inspected', () => {
  const plan = j103.terminals;
  let state = initialPractice(plan);
  refuse(plan, state, { type: 'inspect', area: 'pins' }, /Switch off and unplug/);
  state = accept(plan, state, { type: 'isolate' });
  refuse(plan, state, { type: 'inspect', area: 'wiring' }, /Unknown inspection area/);
  refuse(plan, state, { type: 'decide', choice: 'report' }, /Inspect all three/);
  state = accept(plan, state, { type: 'inspect', area: 'pins' });
  state = accept(plan, state, { type: 'inspect', area: 'cable' });
  refuse(plan, state, { type: 'decide', choice: 'report' }, /Inspect all three/);
  state = accept(plan, state, { type: 'inspect', area: 'heat' });
  assert.equal(state.phase, 'decide');
  refuse(plan, state, { type: 'decide', choice: 'clear' }, /Do not treat this as a clear inspection/);
  refuse(plan, state, { type: 'decide' }, /Do not treat this as a clear inspection/);
  state = accept(plan, state, { type: 'decide', choice: 'report' });
  assert.equal(state.complete, true);
});

test('Hard checklist and scrubber observation: isolate first, in order, and the concern can only be reported, never cleared', () => {
  for (const [machine, taskId, rule] of [['motor-1ph', 'motor-1ph-3', 'hard-inspection'], ['hyper-2000b', 'observation', 'scrubber-observation']]) {
    const plan = plansOf(machine)[taskId];
    assert.equal(plan.ruleId, rule);
    const [first, second, third] = plan.checks;
    let state = initialPractice(plan);
    refuse(plan, state, { type: 'check', id: first.part }, /Isolate the virtual equipment/);
    state = accept(plan, state, { type: 'isolate' });
    refuse(plan, state, { type: 'isolate' }, /already isolated/);
    refuse(plan, state, { type: 'check', id: second.part }, new RegExp(`Do this first: ${first.title}\\.`));
    refuse(plan, state, { type: 'check', id: 'not-a-part' }, /Do this first:/);
    refuse(plan, state, { type: 'report', choice: 'report' }, /Observe all highlighted areas first/);
    state = accept(plan, state, { type: 'check', id: first.part });
    refuse(plan, state, { type: 'check', id: first.part }, /Do this first:/);
    state = accept(plan, state, { type: 'check', id: second.part });
    state = accept(plan, state, { type: 'check', id: third.part });
    assert.equal(state.note, third.finding, 'the concern is explained when the last area is observed');
    refuse(plan, state, { type: 'check', id: third.part }, /All areas reviewed/);
    refuse(plan, state, { type: 'report', choice: 'clear' }, /Do not clear the equipment/);
    state = accept(plan, state, { type: 'report', choice: 'report' });
    assert.equal(state.complete, true);
    assert.match(state.note, /not a maintenance certificate/);
  }
});

test('invalid input is refused with a reason and never throws or changes anything', () => {
  for (const plan of [j103.filter, j103.bag, j103.terminals, plansOf('megger')['megger-1'], plansOf('hyper-2000b').observation]) {
    const state = initialPractice(plan);
    for (const bad of [null, undefined, 'isolate', 42, {}, { type: '' }, { type: 7 }, { type: 'fly' }, { type: 'unclip', clip: 'middle' }]) {
      const next = reducePractice(state, bad, plan);
      assert.equal(isRejected(next), true, `${plan.id}: ${JSON.stringify(bad)}`);
      assert.equal(typeof next.reason, 'string');
    }
  }
});

test('every authored lesson frame is a step the practice accepts, in order, and the lesson ends with the task done', () => {
  const all = [...Object.values(j103), ...Object.values(j429), ...Object.values(plansOf('hyper-2000b')), ...Object.values(plansOf('alternator'))];
  all.forEach((plan) => {
    assert.equal(runFrames(plan).complete, true, plan.id);
    plan.frames.forEach((frame, index) => {
      assert.equal(frame.start, plan.frames.slice(0, index).reduce((sum, item) => sum + item.durationMs, 0));
      assert.equal(frame.end - frame.start, frame.durationMs);
    });
  });
});

test('every step has a button the learner can press instead of dragging: the next lesson action is always on offer', () => {
  const all = [...Object.values(j103), ...Object.values(j429), ...Object.values(plansOf('hyper-2000b')), ...Object.values(plansOf('megger'))];
  all.forEach((plan) => {
    plan.frames.forEach((frame) => {
      const offered = practiceActions(plan, frame.from);
      const match = offered.find((item) => JSON.stringify(item.action) === JSON.stringify(frame.action));
      assert.ok(match, `${plan.id}: no button for "${frame.title}" (${JSON.stringify(frame.action)})`);
      assert.ok(match.label.length > 0);
      // pressing that button does what the lesson showed
      assert.deepEqual(accept(plan, frame.from, match.action), frame.to);
    });
    assert.deepEqual(practiceActions(plan, plan.frames.at(-1).to), [], `${plan.id}: nothing to press when finished`);
  });
});

test('choice steps offer the wrong answers too, so a learner can try one and be told why it is wrong', () => {
  const plan = j103.filter;
  const atInspect = plan.frames.find((frame) => frame.action.type === 'inspect').from;
  const labels = practiceActions(plan, atInspect).map((item) => item.label);
  assert.equal(labels.length, 2);
  const wrong = practiceActions(plan, atInspect).find((item) => item.action.choice !== 'washable');
  refuse(plan, atInspect, wrong.action, /Do not water-wash paper media/);
  const terminals = j103.terminals;
  const atDecide = terminals.frames.at(-1).from;
  assert.equal(practiceActions(terminals, atDecide).length, 2);
});

test('the step list follows the learner: done, current, still to do, and the instruction matches the step', () => {
  const plan = j103.bag;
  let state = initialPractice(plan);
  let steps = practiceSteps(plan, state);
  assert.equal(steps.length, 9);
  assert.equal(steps[0].status, 'current');
  assert.ok(steps.slice(1).every((step) => step.status === 'todo'));
  assert.equal(practiceInstruction(plan, state).title, 'Switch off and unplug first.');
  state = accept(plan, state, { type: 'isolate' });
  steps = practiceSteps(plan, state);
  assert.equal(steps[0].status, 'done');
  assert.equal(steps[1].status, 'current');
  state = runFrames(plan);
  assert.ok(practiceSteps(plan, state).every((step) => step.status === 'done'));
  assert.equal(practiceInstruction(plan, state).title, 'Dust bag changed.');
  const inspection = plansOf('motor-1ph')['motor-1ph-1'];
  const steps2 = practiceSteps(inspection, initialPractice(inspection));
  assert.equal(steps2.length, 5);
  assert.equal(steps2[0].label, 'Isolate before observing');
});

test('task data that disagrees with its rule is refused when the plan is built', () => {
  const bad = load('junior-103').tasks.find((task) => task.id === 'bag');
  const wrongOrder = { ...bad, frames: [...bad.frames].reverse() };
  assert.throws(() => buildPlan(wrongOrder), (error) => error instanceof TaskPlanError && /not allowed by its rule/.test(error.message));
  assert.throws(() => buildPlan({ ...bad, frames: bad.frames.slice(0, 4) }), /do not finish the task/);
  assert.throws(() => buildPlan({ ...bad, steps: bad.steps.slice(1) }), /steps must be/);
  assert.throws(() => buildPlan({ ...bad, rule: 'no-such-rule' }), /no practice rule/);
  assert.throws(() => buildPlan({ ...bad, instructions: {} }), /instructions needs/);
  const inspection = load('motor-1ph').tasks[0];
  assert.throws(() => buildPlan({ ...inspection, report: { ...inspection.report, body: undefined }, checks: inspection.checks.slice(0, 2) }), /needs a "finding"/);
  assert.throws(() => buildPlan({ id: 'x', kind: 'odd' }), /needs an id and a kind/);
});

test('a plan that names a rule that does not exist fails loudly instead of being accepted', () => {
  const plan = { ...j103.filter, ruleId: 'no-such-rule' };
  assert.throws(() => initialPractice(plan), /No practice rule "no-such-rule"/);
  assert.throws(() => reducePractice({}, { type: 'isolate' }, plan), /No practice rule/);
  assert.throws(() => practiceSteps(plan, {}), /No practice rule/);
});
