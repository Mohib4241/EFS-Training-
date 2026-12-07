import FilterWash from './FilterWash.js';
import WetFilter from './WetFilter.js';
import BagChange from './BagChange.js';
import Terminals from './Terminals.js';
import ScrubberObservation from './ScrubberObservation.js';
import HardInspection from './HardInspection.js';

/** Every practice rule, by the id a task names in its data (`task.rule`). */
export const TASK_RULES = Object.freeze({
  [FilterWash.kind]: FilterWash,
  [WetFilter.kind]: WetFilter,
  [BagChange.kind]: BagChange,
  [Terminals.kind]: Terminals,
  [ScrubberObservation.kind]: ScrubberObservation,
  [HardInspection.kind]: HardInspection,
});

export const ruleById = (id) => TASK_RULES[id] ?? null;
