import { advance, currentStepIndex, instructionFor, lessonActions, reject, stepList } from './Common.js';

// Connector inspection, ported from the reference rules (maintenance-state.js). External visual checks only. The plug shows a heat
// mark, so the only correct outcome is to remove it from use and report it: "no visible concern" is always refused.
export const PHASES = Object.freeze(['isolate', 'inspect', 'decide']);
const DEFAULT_AREAS = Object.freeze([{ id: 'pins', label: 'Pins and casing' }, { id: 'cable', label: 'Cable entry' }, { id: 'heat', label: 'Heat mark' }]);
const FINDINGS = Object.freeze({
  pins: 'Pins and casing: look for visible damage or distortion. This view cannot establish terminal tightness or electrical safety.',
  cable: 'Cable entry: the outer sheath should be secure with no internal conductors exposed. Internal terminal checks require an authorised competent person.',
  heat: 'Heat marks: the dark staining shown is a warning sign. Remove the equipment from use and report it for competent assessment.',
});

const areasOf = (plan) => plan?.areas ?? DEFAULT_AREAS;

const initial = () => ({ kind: 'terminals', phase: 'isolate', isolated: false, checks: [], activeCheck: null, complete: false, note: '' });

function reduce(state, action, plan) {
  if (state.complete) {
    return reject('Fault recognition practice is complete. Reset to try again.');
  }
  if (action.type === 'isolate') {
    if (state.isolated) {
      return reject('The virtual equipment is already switched off and unplugged.');
    }
    return advance(state, { isolated: true, phase: 'inspect' }, 'Virtual machine switched off and unplugged. Inspect the three marked external connector areas.');
  }
  if (!['inspect', 'decide'].includes(action.type)) {
    return reject('Unsupported inspection action');
  }
  if (!state.isolated) {
    return reject('Switch off and unplug the virtual equipment before inspecting it.');
  }
  if (action.type === 'inspect') {
    const areas = areasOf(plan).map((area) => area.id);
    if (!areas.includes(action.area)) {
      return reject('Unknown inspection area');
    }
    const checks = state.checks.includes(action.area) ? state.checks : [...state.checks, action.area];
    return advance(state, { checks, activeCheck: action.area, phase: checks.length === areas.length ? 'decide' : 'inspect' }, FINDINGS[action.area] ?? `${action.area} inspected.`);
  }
  if (state.checks.length < areasOf(plan).length) {
    return reject('Inspect all three highlighted areas before choosing the outcome.');
  }
  if (action.choice !== 'report') {
    return reject('A heat mark is shown. Do not treat this as a clear inspection: remove the equipment from use and report the concern.');
  }
  return advance(state, { phase: 'done', complete: true }, 'Correct response: keep the equipment out of use and report the visible heat damage. No repair or safety certification is performed here.');
}

const rule = {
  kind: 'terminals',
  phases: PHASES,
  initial,
  reduce,
  steps: stepList,
  stepIndex: currentStepIndex,
  instruction: instructionFor,
  actions(plan, state) {
    if (state.phase === 'inspect') {
      return areasOf(plan).map((area, index) => ({
        id: area.id, label: `${index + 1} · ${area.label}`, action: { type: 'inspect', area: area.id }, kind: 'step', done: state.checks.includes(area.id),
      }));
    }
    return lessonActions(plan, state, rule);
  },
};

export default rule;
