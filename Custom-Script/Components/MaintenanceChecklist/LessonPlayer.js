import Store from '../Shared/Store.js';
import { MAX_TICK_MS, TEXT, TICK_MS } from './MaintenanceChecklistConfig.js';
import { createLessonReducer, initialLesson, lessonPosition } from './LessonState.js';

/** The real clock: wall-clock time and a repeating timer that the lifecycle clears. Tests pass their own clock instead. */
export function createClock(lifecycle) {
  return { now: () => performance.now(), every: (callback, ms) => lifecycle.interval(callback, ms) };
}

/**
 * Plays a lesson over its frames. State is LessonState's; the player adds the clock (play moves lesson time by the wall-clock time
 * that passed, times the speed) and tells the 3D stage / captions which frame is current.
 *
 * new LessonPlayer({ frames, lifecycle, clock?, onFrame?, onChange?, reducedMotion?, initial? })
 *   clock          { now(): ms, every(callback, ms): () => void }  (default: createClock(lifecycle))
 *   onFrame        (frame, index) called whenever the current frame changes
 *   onChange       (state, action) called after every change of the lesson state
 *   reducedMotion  true: play and resume are refused (the learner steps with Next and Previous), replay only goes back to the start
 *   initial        { index, watched } to continue a lesson
 * Every command returns { ok, state, reason? }.
 */
export default class LessonPlayer {
  #store;
  #frames;
  #clock;
  #stopTimer = null;
  #last = 0;
  #shown = -1;
  #reducedMotion;
  #onFrame;
  #onChange;

  constructor({ frames, lifecycle, clock, onFrame, onChange, reducedMotion = false, initial }) {
    this.#frames = frames;
    this.#clock = clock ?? createClock(lifecycle);
    this.#reducedMotion = reducedMotion;
    this.#onFrame = onFrame ?? (() => {});
    this.#onChange = onChange ?? (() => {});
    this.#store = new Store(createLessonReducer(frames), () => initialLesson(frames, initial));
    this.#shown = this.position.index;
    this.#store.subscribe((state, action) => this.#changed(state, action));
    lifecycle.add(() => this.destroy());
  }

  get state() {
    return this.#store.getState();
  }

  get position() {
    return lessonPosition(this.#frames, this.state);
  }

  get frame() {
    return this.position.frame;
  }

  get frames() {
    return this.#frames;
  }

  #dispatch(action) {
    return this.#store.dispatch(action);
  }

  #changed(state, action) {
    this.#syncTimer(state);
    const { index, frame } = lessonPosition(this.#frames, state);
    if (index !== this.#shown) {
      this.#shown = index;
      this.#onFrame(frame, index);
    }
    this.#onChange(state, action);
  }

  #syncTimer(state) {
    if (state.playing && !this.#stopTimer) {
      this.#last = this.#clock.now();
      this.#stopTimer = this.#clock.every(() => this.#tickFromClock(), TICK_MS);
    } else if (!state.playing && this.#stopTimer) {
      this.#stopTimer();
      this.#stopTimer = null;
    }
  }

  #tickFromClock() {
    const now = this.#clock.now();
    const delta = Math.min(MAX_TICK_MS, Math.max(0, now - this.#last));
    this.#last = now;
    this.#dispatch({ type: 'tick', delta });
  }

  #refuseMotion() {
    return this.#reducedMotion ? { ok: false, state: this.state, reason: TEXT.reducedMotion } : null;
  }

  play() {
    return this.#refuseMotion() ?? this.#dispatch({ type: 'play' });
  }

  resume() {
    return this.#refuseMotion() ?? this.#dispatch({ type: 'resume' });
  }

  pause() {
    return this.#dispatch({ type: 'pause' });
  }

  toggle() {
    return this.state.playing ? this.pause() : this.play();
  }

  replay() {
    return this.#reducedMotion ? this.seek(0) : this.#dispatch({ type: 'replay' });
  }

  previous() {
    return this.#dispatch({ type: 'previous' });
  }

  next() {
    return this.#dispatch({ type: 'next' });
  }

  seek(index) {
    return this.#dispatch({ type: 'seek', index });
  }

  setCaptions(value) {
    return this.#dispatch({ type: 'captions', value });
  }

  setSpeed(value) {
    return this.#dispatch({ type: 'speed', value });
  }

  /** Move lesson time by hand (tests and fake clocks). Does nothing while the lesson is paused. */
  tick(delta) {
    return this.#dispatch({ type: 'tick', delta });
  }

  destroy() {
    this.#stopTimer?.();
    this.#stopTimer = null;
    this.#store.destroy();
  }
}
