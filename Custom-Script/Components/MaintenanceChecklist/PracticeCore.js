import { isNonEmptyString, isPlainObject } from '../../Utils/Validation.js';
import { reject } from '../Shared/Store.js';

// The practice functions over one set of rules: createPractice(ruleById). PracticeState.js binds every rule, HardPractice.js only the
// observation rules, so a Hard machine page does not download the vacuum rules. A rule is pure: reducePractice returns the next
// practice state, or reject('why') and the caller keeps the old state. All of the ordering lives in Tasks/*.js; this file only picks
// the rule a plan names and checks the action's shape.
export function createPractice(ruleById) {
  const ruleFor = (plan) => {
    const rule = ruleById(plan.ruleId);
    if (!rule) {
      throw new RangeError(`No practice rule "${plan.ruleId}"`);
    }
    return rule;
  };

  const initialPractice = (plan) => ruleFor(plan).initial(plan);

  function reducePractice(state, action, plan) {
    if (!isPlainObject(action) || !isNonEmptyString(action.type)) {
      return reject('A practice action needs a type.');
    }
    return ruleFor(plan).reduce(state, action, plan);
  }

  /** The step list for the checklist: [{id, label, status: 'done' | 'current' | 'todo'}]. */
  const practiceSteps = (plan, state) => ruleFor(plan).steps(plan, state);

  /** Index of the step the learner is on, or the number of steps when the task is finished. */
  const practiceStepIndex = (plan, state) => ruleFor(plan).stepIndex(plan, state);

  /** { title, body } for the current step. */
  const practiceInstruction = (plan, state) => ruleFor(plan).instruction(plan, state);

  /** Buttons that do the current step without dragging: [{id, label, hint?, action, kind, done?, current?}]. */
  const practiceActions = (plan, state) => ruleFor(plan).actions(plan, state);
  return { ruleFor, initialPractice, reducePractice, practiceSteps, practiceStepIndex, practiceInstruction, practiceActions };
}
