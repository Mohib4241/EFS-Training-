import { isFiniteNumber, isPlainObject, clamp } from '../../Utils/Validation.js';
import { reject } from '../Shared/Store.js';
import { DEFAULT_SPEED, LESSON_SPEEDS } from './MaintenanceChecklistConfig.js';

/**
 * The lesson timeline as a state machine. Lesson time (`elapsed`, in milliseconds) runs over the frames of the plan; the current frame
 * is a pure function of the time, so any step can be reached from any other, forward or backward, and replays the same way.
 *
 * State: { elapsed, playing, speed, captions, ended, watched }
 *   ended    the timeline is at its very end
 *   watched  the learner reached the end at least once (stays true; it is what unlocks practice)
 * Actions: play, pause, resume, replay, previous, next, seek {index}, tick {delta}, captions {value?}, speed {value}
 */
export const totalOf = (frames) => frames.at(-1).end;

/** Index of the frame a time falls in; the last frame at and after the end. */
export function frameIndexAt(frames, elapsed) {
  const index = frames.findIndex((frame) => elapsed < frame.end);
  return index < 0 ? frames.length - 1 : index;
}

export function initialLesson(frames, { index = 0, watched = false } = {}) {
  const at = clamp(Number.isInteger(index) ? index : 0, 0, frames.length - 1);
  return { elapsed: frames[at].start, playing: false, speed: DEFAULT_SPEED, captions: true, ended: false, watched: Boolean(watched) };
}

/** Where the lesson is: { index, frame, total, count, progress (0..1 through the whole lesson), frameProgress (0..1 through this frame) } */
export function lessonPosition(frames, state) {
  const index = frameIndexAt(frames, state.elapsed);
  const frame = frames[index];
  const total = totalOf(frames);
  return {
    index, frame, total, count: frames.length, progress: total === 0 ? 0 : clamp(state.elapsed / total, 0, 1),
    frameProgress: clamp((state.elapsed - frame.start) / frame.durationMs, 0, 1),
  };
}

const atEnd = (state, frames) => ({ ...state, elapsed: totalOf(frames), playing: false, ended: true, watched: true });

/** @returns {(state: object, action: object) => object|import('../Shared/Store.js').Rejection} */
export function createLessonReducer(frames) {
  const total = totalOf(frames);
  const jump = (state, index, patch = {}) => ({ ...state, elapsed: frames[index].start, ended: false, ...patch });

  return function reduceLesson(state, action) {
    switch (action.type) {
      case 'play':
        if (state.ended) {
          return jump(state, 0, { playing: true });
        }
        return state.playing ? state : { ...state, playing: true };
      case 'resume':
        if (state.ended) {
          return reject('The lesson has ended. Use Replay to watch it again.');
        }
        return state.playing ? state : { ...state, playing: true };
      case 'pause':
        return state.playing ? { ...state, playing: false } : state;
      case 'replay':
        return jump(state, 0, { playing: true });
      case 'previous':
        return jump(state, Math.max(0, frameIndexAt(frames, state.elapsed) - 1), { playing: false });
      case 'next': {
        const index = frameIndexAt(frames, state.elapsed);
        return index >= frames.length - 1 ? atEnd(state, frames) : jump(state, index + 1, { playing: false });
      }
      case 'seek':
        if (!isFiniteNumber(action.index)) {
          return reject('A lesson step must be a number.');
        }
        return jump(state, clamp(Math.round(action.index), 0, frames.length - 1));
      case 'tick': {
        if (!isFiniteNumber(action.delta) || action.delta < 0) {
          return reject('A lesson tick must be zero or more milliseconds.');
        }
        if (!state.playing) {
          return state;
        }
        const elapsed = Math.min(total, state.elapsed + action.delta * state.speed);
        return elapsed >= total ? atEnd(state, frames) : { ...state, elapsed };
      }
      case 'captions':
        if (action.value !== undefined && typeof action.value !== 'boolean') {
          return reject('Captions are on or off.');
        }
        return { ...state, captions: action.value ?? !state.captions };
      case 'speed':
        return LESSON_SPEEDS.includes(action.value) ? { ...state, speed: action.value } : reject(`Speed must be one of ${LESSON_SPEEDS.join(', ')}.`);
      default:
        return reject(isPlainObject(action) ? `Unknown lesson action "${action.type}".` : 'A lesson action needs a type.');
    }
  };
}
