import MachineInspection from '../Shared/MachineInspection.js';

const NOTE = 'Quick exercise on this page: isolate the virtual machine, then find each marked part in order. It is separate from the lesson and the checklist, so it does not count towards their tasks practised. A teaching exercise, not a maintenance certificate.';

/**
 * The short "Inspect" mode of the alternator page (see Shared/MachineInspection.js). Only the wording and the CSS prefix are the
 * alternator's own.
 *
 *   new AlternatorInspection({ $host, machine, tasks, lifecycle, onPart(partId|null), onEvent(event) })
 */
export default class AlternatorInspection extends MachineInspection {
  constructor(options) {
    super({ ...options, classPrefix: 'alt', note: NOTE });
  }
}
