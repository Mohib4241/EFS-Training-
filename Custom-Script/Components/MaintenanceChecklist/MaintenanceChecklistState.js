import { isNonEmptyString, isPlainObject } from '../../Utils/Validation.js';
import { reject } from '../Shared/Store.js';
import { MODES, TEXT } from './MaintenanceChecklistConfig.js';
import { initialPractice, reducePractice } from './PracticeState.js';
import { isRejected } from './Tasks/Common.js';

/**
 * The one authoritative state of the Maintenance Checklist screen.
 *
 * State: { machineId, order: [taskId], selected, mode, tasks: { [taskId]: { lesson: { index, watched }, practice } } }
 *   lesson    how far the learner got through the lesson (frame index) and whether they watched it to the end
 *   practice  the practice rule's own state (see Tasks/*.js); never touched by the lesson, and the lesson never touched by practice
 *
 * Actions:  task/select {id}              mode/set {mode}
 *           lesson/progress {task, index} lesson/watched {task}
 *           practice/act {task, action}   practice/reset {task}
 * Practice is locked until the lesson of that task was watched to the end. Anything invalid is rejected and changes nothing.
 */
// A saved practice state is only used when it has the same fields as a fresh one for that task.
const sameShape = (a, b) => a.kind === b.kind && JSON.stringify(Object.keys(a).sort()) === JSON.stringify(Object.keys(b).sort());

export function createInitialState(plans, { machineId = '', progress = null } = {}) {
  const tasks = {};
  plans.forEach((plan) => {
    const saved = progress?.tasks?.[plan.id];
    const lastFrame = plan.frames.length - 1;
    const watched = saved?.lesson?.watched === true;
    const fresh = initialPractice(plan);
    const keepPractice = watched && isPlainObject(saved.practice) && sameShape(saved.practice, fresh);
    tasks[plan.id] = {
      lesson: { index: Number.isInteger(saved?.lesson?.index) ? Math.min(Math.max(0, saved.lesson.index), lastFrame) : 0, watched },
      practice: keepPractice ? { ...saved.practice } : fresh,
    };
  });
  const order = plans.map((plan) => plan.id);
  const selected = order.includes(progress?.selected) ? progress.selected : order[0];
  return { machineId, order, selected, mode: MODES.LESSON, tasks };
}

export function createReducer(plans) {
  const byId = new Map(plans.map((plan) => [plan.id, plan]));
  const known = (action) => (isNonEmptyString(action.task) && byId.has(action.task) ? byId.get(action.task) : null);
  const withTask = (state, id, patch) => ({ ...state, tasks: { ...state.tasks, [id]: { ...state.tasks[id], ...patch } } });

  return function reduceChecklist(state, action) {
    switch (action.type) {
      case 'task/select': {
        if (!isNonEmptyString(action.id) || !byId.has(action.id)) {
          return reject('That task is not on this checklist.');
        }
        const mode = state.mode === MODES.PRACTICE && state.tasks[action.id].lesson.watched ? MODES.PRACTICE : MODES.LESSON;
        return action.id === state.selected && mode === state.mode ? state : { ...state, selected: action.id, mode };
      }
      case 'mode/set':
        if (!Object.values(MODES).includes(action.mode)) {
          return reject('The mode is lesson or practice.');
        }
        if (action.mode === MODES.PRACTICE && !state.tasks[state.selected].lesson.watched) {
          return reject(TEXT.lessonLocked);
        }
        return action.mode === state.mode ? state : { ...state, mode: action.mode };
      case 'lesson/progress': {
        const plan = known(action);
        if (!plan) {
          return reject('That task is not on this checklist.');
        }
        if (!Number.isInteger(action.index) || action.index < 0 || action.index >= plan.frames.length) {
          return reject('That lesson step does not exist.');
        }
        const lesson = state.tasks[action.task].lesson;
        return lesson.index === action.index ? state : withTask(state, action.task, { lesson: { ...lesson, index: action.index } });
      }
      case 'lesson/watched': {
        const plan = known(action);
        if (!plan) {
          return reject('That task is not on this checklist.');
        }
        const lesson = state.tasks[action.task].lesson;
        return lesson.watched ? state : withTask(state, action.task, { lesson: { index: plan.frames.length - 1, watched: true } });
      }
      case 'practice/act': {
        const plan = known(action);
        if (!plan) {
          return reject('That task is not on this checklist.');
        }
        if (!state.tasks[action.task].lesson.watched) {
          return reject(TEXT.lessonLocked);
        }
        const next = reducePractice(state.tasks[action.task].practice, action.action, plan);
        return isRejected(next) ? next : withTask(state, action.task, { practice: next });
      }
      case 'practice/reset': {
        const plan = known(action);
        if (!plan) {
          return reject('That task is not on this checklist.');
        }
        return withTask(state, action.task, { practice: { ...initialPractice(plan), note: TEXT.resetDone } });
      }
      default:
        return reject(isPlainObject(action) ? `Unknown action "${action.type}".` : 'An action needs a type.');
    }
  };
}

// ---- reading the state (pure, used by the screen and by tests) ----
export const isLocked = (state, taskId) => !state.tasks[taskId].lesson.watched;
export const isPracticed = (state, taskId) => state.tasks[taskId].practice.complete === true;
export const practicedCount = (state) => state.order.filter((id) => isPracticed(state, id)).length;
export const allPracticed = (state) => state.order.length > 0 && practicedCount(state) === state.order.length;

/** What can be saved and given back as `progress` when the screen is opened again. */
export const snapshot = (state) => ({
  selected: state.selected,
  tasks: Object.fromEntries(state.order.map((id) => [id, { lesson: { ...state.tasks[id].lesson }, practice: { ...state.tasks[id].practice } }])),
});
