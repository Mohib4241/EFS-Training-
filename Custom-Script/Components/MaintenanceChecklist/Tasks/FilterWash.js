import { advance, currentStepIndex, instructionFor, isClip, lessonActions, reject, stepList } from './Common.js';

// Weekly filter wash, ported from the reference rules (filter-care.js): isolate, release both clips, park the head, lift the filter
// to the tray, confirm it is washable, tap on, rinse, tap off, drying rack, air-drying preview, confirm dry, refit, head back, clips.
export const PHASES = Object.freeze(['isolate', 'release', 'open', 'remove', 'inspect', 'wash', 'drain', 'dry', 'check-dry', 'fit', 'close', 'secure']);

const EXPECTED = Object.freeze({
  isolate: 'isolate', unclip: 'release', open: 'open', remove: 'remove', inspect: 'inspect', wash: 'wash', rack: 'drain',
  dry: 'dry', 'confirm-dry': 'check-dry', fit: 'fit', close: 'close', secure: 'secure',
});

export function createFilterRule(kind) {
  const initial = () => ({
    kind, phase: 'isolate', isolated: false, clips: { left: true, right: true }, headOpen: false, filter: 'tank', washableConfirmed: false,
    waterOn: false, rinsed: false, wet: false, dryingPreview: false, dryConfirmed: false, complete: false, note: '',
  });

  function clipAction(state, action) {
    if (!isClip(action.clip)) {
      return reject('Unknown retaining clip');
    }
    if (!state.isolated || (action.type === 'secure' && (state.headOpen || state.wet || state.filter !== 'tank'))) {
      return reject('Complete refitting and closing with a dry filter before securing the clips.');
    }
    const locked = action.type === 'secure';
    if (state.clips[action.clip] === locked) {
      return reject(locked ? 'That clip is already locked.' : 'That clip is already released.');
    }
    const clips = { ...state.clips, [action.clip]: locked };
    if (!locked) {
      const both = !clips.left && !clips.right;
      return advance(state, { clips, phase: both ? 'open' : state.phase }, both ? 'Both clips released. Lift the head to its rest.' : 'Complete both retaining clips.');
    }
    if (clips.left && clips.right) {
      return advance(state, { clips, phase: 'done', complete: true }, 'Weekly filter care practised: the same removable washable filter was rinsed, air-drying checked, refitted and secured. Power stays isolated.');
    }
    return advance(state, { clips }, 'Complete both retaining clips.');
  }

  function reduce(state, action) {
    if (state.complete) {
      return reject('Weekly filter-care sequence practised. The machine remains isolated. Reset to try again.');
    }
    if (action.type === 'tap') {
      if (!['wash', 'drain'].includes(state.phase)) {
        return reject('See the checklist: remove and inspect the filter before using water.');
      }
      if (state.phase === 'drain' && !state.waterOn) {
        return reject('Water is already off. Move the rinsed filter to the drying rack.');
      }
      const waterOn = !state.waterOn;
      return advance(state, { waterOn }, waterOn ? 'Clean water on. Hold the approved washable filter and move it under the stream.' : 'Water off. Move the rinsed filter to the drying rack.');
    }
    if (!Object.hasOwn(EXPECTED, action.type)) {
      return reject('Unsupported filter-care action');
    }
    if (state.phase !== EXPECTED[action.type]) {
      return reject('See the checklist for the next step.');
    }
    switch (action.type) {
      case 'isolate':
        return advance(state, { isolated: true, phase: 'release' }, 'Power isolated. Release both retaining clips. Keep water away from the motor head.');
      case 'unclip':
      case 'secure':
        return clipAction(state, action);
      case 'open':
        return advance(state, { headOpen: true, phase: 'remove' }, 'Head parked. Hold the filter rim and lift the filter to its inspection tray.');
      case 'remove':
        return advance(state, { filter: 'tray', phase: 'inspect' }, 'The reusable filter is on the tray. This task does not remove or replace a dust bag.');
      case 'inspect':
        if (action.choice !== 'washable') {
          return reject('Do not water-wash paper media or an unconfirmed filter. Check the exact fitted filter and approved care method first.');
        }
        return advance(state, { washableConfirmed: true, phase: 'wash' }, 'Washable media confirmed for this site-training scenario. Turn on clean water, then move only the removable filter under the stream.');
      case 'wash':
        if (!state.washableConfirmed || !state.waterOn) {
          return reject('See the checklist: confirm washable media and turn on clean water before rinsing.');
        }
        return advance(state, { filter: 'sink', rinsed: true, wet: true, phase: 'drain' }, 'Filter rinsed in the illustration. Turn off the tap before moving it to the drying rack. The motor head stays dry.');
      case 'rack':
        if (state.waterOn) {
          return reject('See the checklist: turn the tap off before moving the filter to the rack.');
        }
        return advance(state, { filter: 'rack', phase: 'dry' }, 'Filter on the air-drying rack. Drying time depends on the real filter and conditions; this animation does not predict it.');
      case 'dry':
        return advance(state, { dryingPreview: true, phase: 'check-dry' }, 'Air-drying preview shown. Before real refitting, the approved filter must be completely dry. Check that condition now in the training scenario.');
      case 'confirm-dry':
        if (action.choice !== 'dry') {
          return reject('Do not refit a wet filter. Allow it to air dry fully and check its condition before fitting.');
        }
        return advance(state, { wet: false, dryConfirmed: true, phase: 'fit' }, 'Completely dry condition confirmed in this virtual exercise. Hold this same clean filter and refit it in the tank.');
      case 'fit':
        if (state.wet || !state.dryConfirmed || state.filter !== 'rack' || state.waterOn) {
          return reject('Refitting is blocked until the rinsed filter is completely dry and the tap is off.');
        }
        return advance(state, { filter: 'tank', phase: 'close' }, 'The same clean, dry filter is seated again. Check the rim seal, then return the head.');
      default:
        return advance(state, { headOpen: false, phase: 'secure' }, 'Head seated. Secure both clips. Use the correct approved setup for the intended wet or dry mode.');
    }
  }

  const rule = {
    kind,
    phases: PHASES,
    initial,
    reduce,
    steps: stepList,
    stepIndex: currentStepIndex,
    instruction: instructionFor,
    actions: (plan, state) => lessonActions(plan, state, rule, (current, action) => action.type === 'tap' && current.phase === 'wash' && current.waterOn),
  };
  return rule;
}

export default createFilterRule('filter');
