import { clamp } from '../../../Utils/Validation.js';

/**
 * The pure rules of the 3D inspection stage: what the model lights and marks, where the camera looks and what the caption card says,
 * for a lesson frame or for a practice state. No DOM and no 3D here, so every rule is tested directly (and the same rule drives
 * all seven machines).
 *
 * A look is { mode: 'lesson' | 'practice', target: partId | null, concern: partId | null }. `target` is the part this moment is about
 * (null shows the whole machine); `concern` is the part that carries the amber marker.
 */
export const OVERVIEW = 'overview';
/** How long the camera takes to fly to a part at normal speed. It is divided by the lesson speed. */
export const FLY_SECONDS = 0.7;
/** A stage narrower than this (width / height) stands back so the whole machine still fits. */
export const WIDE_ASPECT = 1.25;
export const MAX_STAND_BACK = 1.8;
const DEFAULT_FOCUS_DISTANCE = 2.6;
const PER_RADIUS = 3.4;

const isPart = (part) => typeof part === 'string' && part !== '' && part !== OVERVIEW;
const checksOf = (plan) => plan.checks ?? [];

/** The look of lesson frame `index`: the part of the frame; the amber concern marker only on the last (finding) frame. */
export function lessonLook(frames, index) {
  const at = clamp(Number.isInteger(index) ? index : 0, 0, frames.length - 1);
  const part = isPart(frames[at].part) ? frames[at].part : null;
  return { mode: 'lesson', target: part, concern: at === frames.length - 1 ? part : null };
}

/**
 * The look of a practice state. Before isolation the whole machine is shown; then the part to observe next is lit; once every area is
 * recorded the concern carries the marker (the same moment the panel shows its finding) and stays lit until the report is made.
 */
export function practiceLook(plan, state) {
  const checks = checksOf(plan);
  const finished = checks.length > 0 && state.checked.length === checks.length;
  const concern = finished ? checks.at(-1).part : null;
  let target = null;
  if (!state.complete && state.isolated) {
    target = finished ? concern : checks[state.checked.length]?.part ?? null;
  }
  return { mode: 'practice', target, concern };
}

/** The caption card of a lesson frame: "Guided lesson 3 / 5", the frame title and its text. */
export function lessonCard(frames, index) {
  const at = clamp(Number.isInteger(index) ? index : 0, 0, frames.length - 1);
  return { step: `Guided lesson ${at + 1} / ${frames.length}`, title: frames[at].title, body: frames[at].body, tip: '' };
}

/** The caption card while the learner practises: where they are, what to do now and how to do it on the model. */
export function practiceCard(plan, state, instruction) {
  const total = checksOf(plan).length;
  let tip = '';
  if (!state.complete && !state.isolated) {
    tip = 'Press Enter, or use the button, to isolate.';
  } else if (!state.complete && state.checked.length < total) {
    tip = 'Tap the lit part, or press Enter, to record it.';
  }
  return {
    step: state.complete ? 'Practice complete' : `Your practice · ${state.checked.length} of ${total} observations`,
    title: instruction.title,
    body: instruction.body,
    tip,
  };
}

/**
 * The one action the stage button and the Enter key do now: isolate first, then record the lit part. After the last observation the
 * learner chooses the response in the panel (one of the choices is a wrong one), so the stage offers nothing.
 * @returns {{ action: object, label: string } | null}
 */
export function primaryAction(plan, state) {
  if (state.complete) {
    return null;
  }
  if (!state.isolated) {
    return { action: { type: 'isolate' }, label: plan.isolate.buttonLabel };
  }
  const next = checksOf(plan)[state.checked.length];
  return next ? { action: { type: 'check', id: next.part }, label: `Record: ${next.title}` } : null;
}

/** How much farther back the camera stands on a tall, narrow stage (1 on a wide one). */
export const standBack = (aspect) => (Number.isFinite(aspect) && aspect > 0 && aspect < WIDE_ASPECT ? Math.min(MAX_STAND_BACK, WIDE_ASPECT / aspect) : 1);

/** How far from a part the camera stops: the machine's own focus distance plus room for the size of the part, within its zoom limits. */
export function focusDistance(camera, radius) {
  const base = Number.isFinite(camera.focusDistance) ? camera.focusDistance : DEFAULT_FOCUS_DISTANCE;
  return clamp(base + (Number.isFinite(radius) && radius > 0 ? radius : 0) * PER_RADIUS, camera.minDistance, camera.maxDistance);
}

/** The speed-scaled fly time in seconds; 0 when the learner prefers reduced motion, so the camera jumps. */
export const flySeconds = (speed, reduced) => (reduced ? 0 : FLY_SECONDS / (Number.isFinite(speed) && speed > 0 ? speed : 1));
