import { advance, currentStepIndex, instructionFor, isClip, lessonActions, reject, stepList } from './Common.js';

// Change the dust bag, ported from the reference rules (maintenance-state.js). The bag in the scenario is already above the change
// trigger, so the learner is eager to start; the rule still makes isolation the first step and refuses every other action until then.
export const PHASES = Object.freeze(['isolate', 'release', 'open', 'remove', 'seal', 'dispose', 'fit', 'close', 'secure']);
const DEFAULT_SCENARIO = Object.freeze({ fillPercent: 80, triggerPercent: 70 });
const STEP_ACTIONS = Object.freeze(['isolate', 'open', 'remove', 'seal', 'dispose', 'fit', 'close']);

const scenarioOf = (plan) => ({ ...DEFAULT_SCENARIO, ...plan?.scenario });

function initial(plan) {
  const { fillPercent, triggerPercent } = scenarioOf(plan);
  return {
    kind: 'bag', phase: 'isolate', isolated: false, clips: { left: true, right: true }, headOpen: false, usedBag: 'fitted', newBag: 'shelf',
    fill: fillPercent, trigger: triggerPercent, due: fillPercent > triggerPercent, complete: false,
    note: fillPercent > triggerPercent ? `The training bag is ${fillPercent}% full, above this scenario's ${triggerPercent}% trigger. Isolate the machine first.` : '',
  };
}

function clipAction(state, action) {
  if (!isClip(action.clip)) {
    return reject('Unknown retaining clip');
  }
  if (!state.isolated) {
    return reject('Switch off and unplug before releasing the retaining clips.');
  }
  const release = action.type === 'unclip';
  if (release && state.phase === 'release') {
    if (!state.clips[action.clip]) {
      return reject('That clip is already released.');
    }
    const clips = { ...state.clips, [action.clip]: false };
    const both = !clips.left && !clips.right;
    return advance(state, { clips, phase: both ? 'open' : 'release' }, both ? 'Both clips released. Hold the handle and lift the head onto the head-rest area.' : 'One clip released. Release the other clip before lifting.');
  }
  if (!release && state.phase === 'secure') {
    if (state.clips[action.clip]) {
      return reject('That clip is already secured.');
    }
    const clips = { ...state.clips, [action.clip]: true };
    const done = clips.left && clips.right;
    return advance(state, { clips, phase: done ? 'done' : 'secure', complete: done }, done
      ? 'Practice complete: used bag contained and binned, clean bag fitted, head closed and both clips secured. Power stays isolated.'
      : 'One clip secured. Secure the other to finish.');
  }
  return reject(release ? 'Complete the current step before releasing clips.' : 'Fit the clean bag and return the head before securing the clips.');
}

function wrongStep(state, action) {
  if (!state.isolated) {
    return reject('Switch off and unplug the virtual machine before opening or changing the bag.');
  }
  if (action.type === 'fit' && state.usedBag !== 'disposed') {
    return reject('Remove, seal and dispose of the used bag before fitting the clean bag.');
  }
  if (action.type === 'dispose' && state.usedBag !== 'sealed') {
    return reject('Remove and seal the used bag before putting it in the bin.');
  }
  return reject('See the checklist for the next step.');
}

function reduce(state, action) {
  if (state.complete) {
    return reject('Bag replacement practice is complete. Reset to try again.');
  }
  if (action.type === 'unclip' || action.type === 'secure') {
    return clipAction(state, action);
  }
  if (!STEP_ACTIONS.includes(action.type)) {
    return reject('Unsupported bag action');
  }
  if (action.type !== state.phase) {
    return wrongStep(state, action);
  }
  switch (action.type) {
    case 'isolate':
      return advance(state, { isolated: true, phase: 'release' }, 'Virtual power isolated. Release the two retaining clips on the machine.');
    case 'open':
      return advance(state, { headOpen: true, phase: 'remove' }, state.due
        ? `Head open. The training bag is ${state.fill}% full, above this scenario's ${state.trigger}% trigger.`
        : `Head open. The training bag is ${state.fill}% full, not above this scenario's ${state.trigger}% trigger.`);
    case 'remove':
      return advance(state, { usedBag: 'removed', phase: 'seal' }, 'Used bag lifted out. Seal its opening to help contain dust.');
    case 'seal':
      return advance(state, { usedBag: 'sealed', phase: 'dispose' }, 'Used bag sealed. Carry it to the bin.');
    case 'dispose':
      if (action.item && action.item !== 'used') {
        return reject('The bin is for the sealed used bag. Keep the clean bag for the machine.');
      }
      return advance(state, { usedBag: 'disposed', phase: 'fit' }, 'Used bag is in the bin. Take the clean bag from the shelf and place it in the machine.');
    case 'fit':
      if (action.item && action.item !== 'new') {
        return reject('Fit the clean replacement bag, not the used bag.');
      }
      return advance(state, { newBag: 'fitted', fill: 0, due: false, phase: 'close' }, 'Clean bag fitted in the teaching model. Close and secure the head.');
    default:
      return advance(state, { headOpen: false, phase: 'secure' }, 'Head returned to the tank. Secure both retaining clips to finish the practice.');
  }
}

const rule = {
  kind: 'bag',
  phases: PHASES,
  initial,
  reduce,
  steps: stepList,
  stepIndex: currentStepIndex,
  instruction: instructionFor,
  actions: (plan, state) => lessonActions(plan, state, rule),
};

export default rule;
