// Fixed settings and wording of the Maintenance Checklist screen. Task wording (steps, captions, choices) comes from the
// maintenance data (Data/Maintenance/<machine>.json); only the screen's own labels live here.
export const MODES = Object.freeze({ LESSON: 'lesson', PRACTICE: 'practice' });

export const TASK_KINDS = Object.freeze({ LESSON: 'lesson', INSPECTION: 'inspection' });

/** Which practice rule runs a task. A task names its rule in the data; these are the defaults when it does not. */
export const RULES = Object.freeze({
  FILTER: 'filter',
  WET_FILTER: 'wet-filter',
  BAG: 'bag',
  TERMINALS: 'terminals',
  SCRUBBER: 'scrubber-observation',
  HARD: 'hard-inspection',
});

export const SCRUBBER_MACHINE_ID = 'hyper-2000b';

/** Lesson speeds offered to the learner. */
export const LESSON_SPEEDS = Object.freeze([0.5, 1, 2]);
export const DEFAULT_SPEED = 1;
/** How long a lesson frame lasts when the data does not say. */
export const DEFAULT_FRAME_MS = 2800;
/**
 * A hand lesson frame lasts at least this long, so a hand has time to arrive, act and leave (the reference paced press and look
 * frames to 1750 ms). The plan applies it, so the lesson clock and the 3D stage always agree on how long a frame is.
 */
export const MIN_HAND_FRAME_MS = 1750;
/** The lesson clock ticks this often; one tick never advances more than MAX_TICK_MS of lesson time. */
export const TICK_MS = 100;
export const MAX_TICK_MS = 250;

/** Tasks that have the vacuum 3D stage (the lessons with hands). Inspection tasks have their own 3D stage, see below. */
export const STAGE_KINDS = Object.freeze([TASK_KINDS.LESSON]);

/** The vacuum 3D stage is a separate module, loaded only when a vacuum task is opened. */
export const loadVacuumStage = () => import('./Stage/VacuumStage.js');

/**
 * The inspection 3D stage is a separate module too. It is loaded only for an inspection task on a machine that declares a scene
 * (Config/MachineRegistry.js `scene`), and it brings the machine's own model with it.
 */
export const loadInspectionStage = () => import('./Stage/InspectionStage.js');

let webglProbe = null;

/** Forget the cached WebGL answer (tests). */
export function resetWebGLProbe() {
  webglProbe = null;
}

/**
 * True when the browser can give a WebGL2 context. Checked without creating a context where the API does not exist.
 * The answer is cached: the probe runs once per page load, and its context is released straight away so repeated task
 * switches do not use up the browser's limit of live WebGL contexts.
 */
export function supportsWebGL() {
  if (webglProbe !== null) {
    return webglProbe;
  }
  if (typeof window === 'undefined' || typeof window.WebGL2RenderingContext === 'undefined') {
    return false;
  }
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    webglProbe = Boolean(gl);
    gl?.getExtension?.('WEBGL_lose_context')?.loseContext();
  } catch {
    webglProbe = false;
  }
  return webglProbe;
}

export const TEXT = Object.freeze({
  tasksLabel: 'Maintenance tasks',
  lessonMode: 'Watch the lesson',
  practiceMode: 'Practise',
  lockedHint: 'Watch the lesson to the end to unlock practice.',
  unlockedHint: 'You watched the lesson. Practise it step by step.',
  lessonLocked: 'Watch the lesson to the end first.',
  play: 'Play',
  pause: 'Pause',
  resume: 'Resume',
  replay: 'Replay',
  previous: 'Previous step',
  next: 'Next step',
  captionsOn: 'Captions on',
  captionsOff: 'Captions off',
  speed: 'Speed',
  fullScreen: 'Full screen',
  exitFullScreen: 'Exit full screen',
  tryIt: 'Now you try',
  seek: 'Lesson step',
  reset: 'Reset practice',
  resetDone: 'Practice reset. Start with the first step.',
  reducedMotion: 'Reduced motion is on. Use Next step and Previous step to go through the lesson.',
  doneTitle: 'All done',
  doneBody: 'Reset to try again, or watch the lesson once more.',
  allDone: 'Every task on this checklist has been practised. This is not a maintenance record or certificate.',
  note: 'These are teaching models. They do not give manufacturer-validated procedures or limits.',
  stageText: 'Follow the written steps.',
  stageFallback: 'The 3D view is not available here. Follow the written steps.',
  progress: (done, total) => `${done} of ${total} tasks practised`,
  stepOf: (index, total) => `Step ${index} of ${total}`,
});
