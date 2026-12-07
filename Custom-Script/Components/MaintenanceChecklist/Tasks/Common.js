import { reject } from '../../Shared/Store.js';

// Helpers shared by the practice rules. A rule is pure: it takes a state and an action and returns the next state, or reject('why').
export { reject };

const REJECTION = reject('probe').constructor;
export const isRejected = (value) => value instanceof REJECTION;

export const CLIPS = Object.freeze(['left', 'right']);
export const isClip = (value) => CLIPS.includes(value);

/** The next state: a copy with `patch` applied and the feedback line for the learner. */
export const advance = (state, patch, note) => ({ ...state, ...patch, note });

export function sameAction(a, b) {
  const keysA = Object.keys(a ?? {});
  const keysB = Object.keys(b ?? {});
  return keysA.length === keysB.length && keysA.every((key) => a[key] === b[key]);
}

/** Where the learner is on the step list: the index of the current step, or the length when the task is finished. */
export const currentStepIndex = (plan, state) => (state.complete ? plan.steps.length : Math.max(0, plan.steps.findIndex((step) => step.id === state.phase)));

export function stepList(plan, state) {
  const current = currentStepIndex(plan, state);
  return plan.steps.map((step, index) => ({ id: step.id, label: step.label, status: index < current ? 'done' : index === current ? 'current' : 'todo' }));
}

export function instructionFor(plan, state) {
  const key = state.complete ? 'done' : state.phase;
  return plan.instructions[key] ?? { title: plan.title, body: plan.summary };
}

/**
 * The actions the learner can press now (the keyboard and touch alternative to dragging a part). On a choice step these are the
 * answer cards, including the wrong ones; on any other step they are the lesson actions of this step that the rule accepts.
 */
export function lessonActions(plan, state, rule, skip = () => false) {
  if (state.complete) {
    return [];
  }
  const choices = plan.choices[state.phase];
  if (choices?.length) {
    return choices.map((choice) => ({ id: choice.id, label: choice.label, hint: choice.hint, action: choice.action, kind: 'choice' }));
  }
  const found = [];
  plan.frames.filter((frame) => frame.from.phase === state.phase).forEach((frame) => {
    const duplicate = found.some((item) => sameAction(item.action, frame.action));
    if (!duplicate && !skip(state, frame.action) && !isRejected(rule.reduce(state, frame.action, plan))) {
      found.push({ id: frame.id, label: frame.title, action: frame.action, kind: 'step' });
    }
  });
  return found;
}
