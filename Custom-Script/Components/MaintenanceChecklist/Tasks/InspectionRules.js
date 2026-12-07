import { advance, reject } from './Common.js';

// The observation exercise used by the Hard checklists and the scrubber lesson, ported from the reference (reduceInspection):
// isolate first, record the observations in the order shown, then respond to the concern the last one shows. The last area always
// shows a concern, so "no concern, return to use" is refused: the learner must remove it from use and report it.
export const stepIndexOf = (plan, state) => {
  if (state.complete) {
    return plan.steps.length;
  }
  return state.isolated ? 1 + state.checked.length : 0;
};

export function createInspectionRule(kind) {
  const initial = () => ({ kind, phase: 'isolate', isolated: false, checked: [], complete: false, note: '' });

  function reduce(state, action, plan) {
    if (state.complete) {
      return reject('The observation sequence is complete. Reset to try again.');
    }
    if (action.type === 'isolate') {
      if (state.isolated) {
        return reject('The virtual equipment is already isolated.');
      }
      return advance(state, { isolated: true, phase: 'observe' }, plan.isolate.note);
    }
    if (action.type === 'check') {
      if (!state.isolated) {
        return reject('Isolate the virtual equipment before recording observations.');
      }
      const expected = plan.checks[state.checked.length];
      if (!expected) {
        return reject('All areas reviewed. Choose the response to the observed concern.');
      }
      if (action.id !== expected.part) {
        return reject(`Do this first: ${expected.title}. Follow the highlighted checklist order.`);
      }
      const checked = [...state.checked, expected.part];
      return advance(state, { checked, phase: checked.length === plan.checks.length ? 'report' : 'observe' }, expected.finding ?? `${expected.title} recorded. ${expected.body}`);
    }
    if (action.type === 'report') {
      if (state.checked.length !== plan.checks.length) {
        return reject('Observe all highlighted areas first.');
      }
      if (action.choice !== 'report') {
        return reject('A visible concern was shown. Do not clear the equipment; remove it from use and report it for competent assessment.');
      }
      return advance(state, { phase: 'done', complete: true }, `${plan.report.doneTitle} ${plan.report.doneBody}`);
    }
    return reject('Unsupported inspection action');
  }

  function steps(plan, state) {
    const current = stepIndexOf(plan, state);
    return plan.steps.map((step, index) => ({ id: step.id, label: step.label, status: index < current ? 'done' : index === current ? 'current' : 'todo' }));
  }

  function instruction(plan, state) {
    if (state.complete) {
      return { title: plan.report.doneTitle, body: plan.report.doneBody };
    }
    if (!state.isolated) {
      return { title: plan.isolate.title, body: plan.isolate.body };
    }
    const next = plan.checks[state.checked.length];
    if (next) {
      return { title: next.title, body: next.body };
    }
    return { title: plan.report.title, body: plan.report.body };
  }

  /** Buttons for the learner: isolate, the observations in order (any of them can be pressed; a wrong one is refused), the report choices. */
  function actions(plan, state) {
    if (state.complete) {
      return [];
    }
    const list = [{ id: 'isolate', label: plan.isolate.buttonLabel, action: { type: 'isolate' }, kind: 'isolate', done: state.isolated }];
    plan.checks.forEach((check, index) => {
      list.push({
        id: `check-${check.part}`, label: check.title, action: { type: 'check', id: check.part }, kind: 'check', part: check.part,
        done: index < state.checked.length, current: state.isolated && index === state.checked.length,
      });
    });
    if (state.checked.length === plan.checks.length) {
      plan.report.options.forEach((option) => list.push({ id: `report-${option.id}`, label: option.label, hint: option.hint, action: option.action, kind: 'report' }));
    }
    return list;
  }

  return { kind, phases: null, initial, reduce, steps, stepIndex: stepIndexOf, instruction, actions };
}
