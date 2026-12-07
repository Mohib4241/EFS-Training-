import { STAGE_KINDS, loadVacuumStage as defaultLoadVacuumStage, supportsWebGL as defaultSupportsWebGL } from './MaintenanceChecklistConfig.js';
import { assertStage } from './StageContract.js';
import { createStage as createTextStage } from './TextStage.js';

/**
 * Picks the stage for a task. A vacuum task gets the 3D stage (a dynamic import, so nothing 3D is downloaded for any other task);
 * the written TextStage is used when WebGL is not available, when the 3D module is missing or fails to load, and for the inspection
 * tasks. The result says which one was chosen and why, so the screen can tell the learner.
 *
 * @returns {Promise<{createStage: Function, kind: 'three'|'text', reason: string}>}
 */
export async function resolveStage(plan, { loadVacuumStage = defaultLoadVacuumStage, supportsWebGL = defaultSupportsWebGL, force = 'auto' } = {}) {
  // `fallback` is true only when 3D was wanted and could not be used; a task that is written steps by design does not say 3D is missing.
  const text = (reason, fallback = true) => ({ createStage: createTextStage, kind: 'text', reason, fallback });
  if (force === 'text') {
    return text('written steps');
  }
  if (!STAGE_KINDS.includes(plan.kind)) {
    return text('written steps', false);
  }
  if (!supportsWebGL()) {
    return text('WebGL is not available');
  }
  try {
    const module = await loadVacuumStage();
    if (typeof module?.default !== 'function') {
      return text('the 3D stage has no createStage');
    }
    return { createStage: module.default, kind: 'three', reason: '' };
  } catch (error) {
    return text(`the 3D stage could not be loaded (${error?.message ?? 'unknown error'})`);
  }
}

/** Create the stage and check it keeps the contract. A 3D stage that throws is replaced by the written one. */
export async function openStage(plan, options, resolved) {
  const attempt = async (choice) => assertStage(await choice.createStage({ ...options, fallback: choice.fallback === true }), choice.kind);
  try {
    return { stage: await attempt(resolved), kind: resolved.kind, reason: resolved.reason };
  } catch (error) {
    if (resolved.kind === 'text') {
      throw error;
    }
    options.$host.empty();
    const fallback = await resolveStage(plan, { force: 'text' });
    return { stage: await attempt(fallback), kind: 'text', reason: `the 3D stage failed (${error?.message ?? 'unknown error'})` };
  }
}
