import { createPractice } from './PracticeCore.js';
import { ruleById } from './Tasks/index.js';

// One door to every practice rule (see PracticeCore.js). A rule is pure: reducePractice returns the next practice state, or reject('why')
// and the caller keeps the old state. All of the ordering lives in Tasks/*.js.
export const { ruleFor, initialPractice, reducePractice, practiceSteps, practiceStepIndex, practiceInstruction, practiceActions } = createPractice(ruleById);
