import test from 'node:test';
import assert from 'node:assert/strict';
import Lifecycle from '../../Custom-Script/Components/Shared/Lifecycle.js';
import LessonPlayer from '../../Custom-Script/Components/MaintenanceChecklist/LessonPlayer.js';
import { createLessonReducer, frameIndexAt, initialLesson, lessonPosition } from '../../Custom-Script/Components/MaintenanceChecklist/LessonState.js';
import Store from '../../Custom-Script/Components/Shared/Store.js';

// Three frames of 1 s, 2 s and 1 s.
const frames = [0, 1000, 3000].map((start, index) => {
  const durationMs = [1000, 2000, 1000][index];
  return { index, id: `f${index}`, title: `Frame ${index + 1}`, body: 'text', durationMs, start, end: start + durationMs };
});

/** A clock the test moves by hand. advance() fires the repeating timers in order, like real time passing. */
function fakeClock() {
  let time = 0;
  const timers = new Set();
  return {
    now: () => time,
    every(callback, ms) {
      const timer = { callback, ms, next: time + ms };
      timers.add(timer);
      return () => timers.delete(timer);
    },
    advance(ms) {
      const end = time + ms;
      for (;;) {
        const due = [...timers].filter((timer) => timer.next <= end).sort((a, b) => a.next - b.next)[0];
        if (!due) {
          break;
        }
        time = due.next;
        due.next += due.ms;
        due.callback();
      }
      time = end;
    },
    /** The browser was busy: the timer fires once, very late. */
    late(ms) {
      time += ms;
      [...timers].forEach((timer) => timer.callback());
    },
    timers: () => timers.size,
  };
}

function setup(options = {}) {
  const clock = fakeClock();
  const lifecycle = new Lifecycle();
  const shown = [];
  const player = new LessonPlayer({ frames, lifecycle, clock, onFrame: (_frame, index) => shown.push(index), ...options });
  return { clock, lifecycle, player, shown };
}

test('playing moves through the frames in order and the learner is told about each new frame', () => {
  const { clock, player, shown } = setup();
  assert.equal(player.state.playing, false);
  player.play();
  clock.advance(900);
  assert.equal(player.position.index, 0);
  clock.advance(300);
  assert.equal(player.position.index, 1);
  clock.advance(2000);
  assert.equal(player.position.index, 2);
  assert.deepEqual(shown, [1, 2]);
});

test('pause holds the picture, resume carries on from the same point, and no timer is left while paused', () => {
  const { clock, player } = setup();
  player.play();
  clock.advance(1500);
  player.pause();
  const held = player.state.elapsed;
  assert.equal(clock.timers(), 0);
  clock.advance(5000);
  assert.equal(player.state.elapsed, held);
  assert.equal(player.resume().ok, true);
  clock.advance(500);
  assert.ok(player.state.elapsed > held);
  assert.equal(player.state.elapsed - held, 500);
});

test('reaching the end marks the lesson watched, stops the clock, and Replay starts again without forgetting that it was watched', () => {
  const { clock, player } = setup();
  assert.equal(player.state.watched, false);
  player.play();
  clock.advance(10000);
  assert.equal(player.state.ended, true);
  assert.equal(player.state.playing, false);
  assert.equal(player.state.watched, true);
  assert.equal(player.position.index, 2);
  assert.equal(clock.timers(), 0);
  assert.equal(player.resume().ok, false, 'a finished lesson is replayed, not resumed');
  assert.equal(player.replay().ok, true);
  assert.equal(player.state.elapsed, 0);
  assert.equal(player.state.playing, true);
  assert.equal(player.state.watched, true);
  assert.equal(clock.timers(), 1);
});

test('previous and next step by whole frames, stay inside the lesson, and next from the last frame finishes it', () => {
  const { player } = setup();
  player.previous();
  assert.equal(player.position.index, 0, 'previous on the first frame stays on it');
  player.next();
  assert.equal(player.position.index, 1);
  assert.equal(player.state.elapsed, 1000);
  player.next();
  assert.equal(player.position.index, 2);
  assert.equal(player.state.watched, false, 'arriving at the last frame is not finishing it');
  player.previous();
  assert.equal(player.position.index, 1);
  player.next();
  player.next();
  assert.equal(player.state.ended, true);
  assert.equal(player.state.watched, true);
  player.next();
  assert.equal(player.state.ended, true, 'next at the end stays at the end');
  player.previous();
  assert.equal(player.state.ended, false);
  assert.equal(player.position.index, 1);
});

test('seek goes to any frame, clamps to the lesson, refuses what is not a number, and never counts as watching', () => {
  const { player } = setup();
  player.seek(2);
  assert.equal(player.position.index, 2);
  player.seek(-7);
  assert.equal(player.position.index, 0);
  player.seek(99);
  assert.equal(player.position.index, 2);
  assert.equal(player.state.watched, false);
  const before = player.state;
  for (const bad of [Number.NaN, '1', null, undefined, Number.POSITIVE_INFINITY]) {
    const result = player.seek(bad);
    assert.equal(result.ok, false, String(bad));
    assert.equal(player.state, before);
  }
});

test('speed and captions: only allowed speeds are accepted, a faster speed moves lesson time faster', () => {
  const { clock, player } = setup();
  assert.equal(player.setSpeed(3).ok, false);
  assert.equal(player.state.speed, 1);
  assert.equal(player.setSpeed(2).ok, true);
  player.play();
  clock.advance(500);
  assert.equal(player.state.elapsed, 1000);
  assert.equal(player.state.captions, true);
  player.setCaptions(false);
  assert.equal(player.state.captions, false);
  assert.equal(player.setCaptions('yes').ok, false);
  player.setCaptions(true);
  assert.equal(player.state.captions, true);
});

test('a slow screen cannot make the lesson jump: one clock tick moves lesson time by at most a quarter of a second', () => {
  const { clock, player } = setup();
  player.play();
  clock.late(20000);
  assert.equal(player.state.elapsed, 250);
  assert.equal(player.tick(-1).ok, false);
  assert.equal(player.tick(Number.NaN).ok, false);
  assert.equal(player.state.elapsed, 250);
});

test('with reduced motion the lesson never plays by itself: Play is refused with a reason, stepping still works and finishes the lesson', () => {
  const { clock, player } = setup({ reducedMotion: true });
  const result = player.play();
  assert.equal(result.ok, false);
  assert.match(result.reason, /Reduced motion/);
  assert.equal(player.state.playing, false);
  assert.equal(clock.timers(), 0);
  player.next();
  player.next();
  player.next();
  assert.equal(player.state.watched, true);
  player.replay();
  assert.equal(player.position.index, 0);
  assert.equal(player.state.playing, false);
});

test('a lesson can continue from saved progress, and destroying the player stops its clock', () => {
  const { clock, lifecycle, player } = setup({ initial: { index: 1, watched: true } });
  assert.equal(player.position.index, 1);
  assert.equal(player.state.watched, true);
  player.play();
  assert.equal(clock.timers(), 1);
  lifecycle.destroy();
  assert.equal(clock.timers(), 0);
  assert.equal(player.play().ok, false);
});

test('the lesson reducer is pure: a rejected action leaves the very same state, and position is computed from time alone', () => {
  const store = new Store(createLessonReducer(frames), () => initialLesson(frames));
  const before = store.getState();
  assert.equal(store.dispatch({ type: 'dance' }).ok, false);
  assert.equal(store.getState(), before);
  assert.equal(store.dispatch({ type: 'tick', delta: 2500 }).ok, true, 'a tick while paused changes nothing');
  assert.equal(store.getState(), before);
  assert.equal(frameIndexAt(frames, 999), 0);
  assert.equal(frameIndexAt(frames, 1000), 1);
  assert.equal(frameIndexAt(frames, 4000), 2);
  const position = lessonPosition(frames, { ...before, elapsed: 2000 });
  assert.equal(position.index, 1);
  assert.equal(position.frameProgress, 0.5);
  assert.equal(position.progress, 0.5);
});
