import ScrubberObservation from './ScrubberObservation.js';
import HardInspection from './HardInspection.js';

/** Only the observation rules (the Hard checklists and the scrubber lesson). A Hard machine page loads these, not the vacuum rules. */
export const HARD_RULES = Object.freeze({
  [ScrubberObservation.kind]: ScrubberObservation,
  [HardInspection.kind]: HardInspection,
});

export const hardRuleById = (id) => HARD_RULES[id] ?? null;
