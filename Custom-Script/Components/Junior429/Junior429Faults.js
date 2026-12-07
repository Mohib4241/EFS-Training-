import { FAULT_IDS } from './Junior429Config.js';

/**
 * The conditions the fault finder offers for one pickup mode, built from the machine data (machine.faults). A fault may name the
 * modes it belongs to (`modes`) and may reword itself for the wet setup (`wet`). Faults without `modes` belong to both.
 * Returns plain {id, label, parts, cause, check} entries, so the shared FaultFinder can show them unchanged.
 */
export function faultsForMode(faults, mode) {
  if (!Array.isArray(faults)) {
    throw new TypeError('faults must be a list');
  }
  return faults
    .filter((fault) => FAULT_IDS.includes(fault.id) && (!Array.isArray(fault.modes) || fault.modes.includes(mode)))
    .map((fault) => {
      const wet = mode === 'wet' && fault.wet ? fault.wet : {};
      return {
        id: fault.id,
        label: wet.label ?? fault.label,
        parts: [...(wet.parts ?? fault.parts)],
        cause: wet.cause ?? fault.cause,
        check: wet.check ?? fault.check,
      };
    });
}

/** The part ids a fault points at in this mode, or [] when there is no such fault. */
export function faultParts(faults, mode, faultId) {
  return faultsForMode(faults, mode).find((fault) => fault.id === faultId)?.parts ?? [];
}

/**
 * The parts list for a pickup mode. The data lists the wet setup; `dryParts` replaces the entries that read differently when dry
 * (the combination floor tool instead of the wide squeegee).
 */
export function partsForMode(machine, mode) {
  const swaps = mode === 'dry' ? machine.dryParts ?? [] : [];
  return machine.parts.map((part) => swaps.find((swap) => swap.id === part.id) ?? part);
}
