import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createDom } from './helpers/dom.mjs';
import Lifecycle from '../../Custom-Script/Components/Shared/Lifecycle.js';
import {
  createSpring, createLayerSprings, stepLayerSprings, waveFactor, STOPS, stageName, revealOpening, createGlide, pingPong, zigzagPose,
  springEase, createQuality,
} from '../../Custom-Script/Components/Shared/Springs.js';
import ResourceTracker from '../../Custom-Script/Components/Shared/ResourceTracker.js';
import { createRig, MAX_PIXEL_RATIO } from '../../Custom-Script/Components/Shared/ThreeRig.js';
import { createOrbitCamera } from '../../Custom-Script/Components/Shared/OrbitCamera.js';
import { createPartPicker } from '../../Custom-Script/Components/Shared/PartPicker.js';
import { finish, ghost, labelTexture, createRim } from '../../Custom-Script/Components/Shared/Materials.js';
import { loadThree, threeRequested } from '../../Custom-Script/Components/Shared/ThreeLoader.js';

let dom;
before(() => { dom = createDom('<!doctype html><body><canvas id="c"></canvas></body>'); });
after(() => dom.close());

// ---- springs and staged teardown ---------------------------------------------------------------------------------
const settleTime = (spring, target) => {
  for (let t = 0; t < 10; t += 1 / 60) {
    if (!spring.step(1 / 60, target)) {
      return t;
    }
  }
  return Infinity;
};

test('a spring eases toward its target, overshoots a little and then rests exactly on it', () => {
  const spring = createSpring({ stiffness: 90, damping: 0.5 });
  let peak = 0;
  let moving = true;
  for (let i = 0; i < 600 && moving; i += 1) {
    moving = spring.step(1 / 60, 1);
    peak = Math.max(peak, spring.value);
  }
  assert.equal(moving, false);
  assert.equal(spring.value, 1);
  assert.ok(peak > 1, 'it overshoots slightly');
});

test('a spring ignores broken numbers instead of jumping to NaN', () => {
  const spring = createSpring();
  spring.step(1 / 60, 1);
  const before = spring.value;
  spring.step(Number.NaN, 1);
  spring.step(1 / 60, Number.NaN);
  spring.step(1 / 60, Infinity);
  assert.equal(spring.value, before);
  assert.throws(() => createSpring({ stiffness: -1 }), TypeError);
});

test('heavier layers move later and settle later, so a teardown reads as weight', () => {
  const springs = createLayerSprings();
  springs.forEach((spring) => spring.step(0.15, 1));
  const values = springs.map((spring) => spring.value);
  assert.ok(values[0] > values[1] && values[1] > values[2] && values[2] > values[3], `got ${values}`);
  const times = createLayerSprings().map((spring) => settleTime(spring, 1));
  assert.ok(times[0] < times[1] && times[1] < times[2] && times[2] < times[3], `got ${times}`);
});

test('each layer separates in its own part of the slider: the shell first, the innermost parts last', () => {
  assert.equal(waveFactor(0, 0), 0);
  assert.equal(waveFactor(3, 0.5), 0);
  assert.equal(waveFactor(0, 0.35), 1);
  assert.equal(waveFactor(3, 1), 1);
  assert.ok(waveFactor(0, 0.2) > waveFactor(1, 0.2));
  assert.ok(waveFactor(1, 0.5) > waveFactor(2, 0.5));
  const springs = createLayerSprings();
  stepLayerSprings(springs, 0.2, 1, true);
  assert.ok(springs[0].value > 0 && springs[3].value === 0);
  assert.equal(stepLayerSprings(springs, 0.9, 1 / 60), true, 'the layers are still settling after the slider moves on');
});

test('the four teardown stops are named, and a part is clear of the shell once its layer is revealed', () => {
  assert.deepEqual(STOPS.map((stop) => stop.label), ['Assembled', 'Head open', 'Inside', 'Exploded']);
  STOPS.forEach((stop) => assert.equal(stageName(stop.value), stop.label));
  assert.equal(stageName(39), 'Head open');
  assert.equal(stageName(84), 'Inside');
  assert.equal(stageName(Number.NaN), 'Assembled');
  assert.deepEqual([0, 1, 2, 3].map(revealOpening), [0, 35, 70, 70]);
  assert.equal(waveFactor(0, revealOpening(1) / 100), 1, 'shell is fully open when tanks are revealed');
  assert.equal(waveFactor(1, revealOpening(2) / 100), 1, 'tanks are clear when deep parts are revealed');
  assert.ok(springEase(0.5) > 0.5 && springEase(1) === 1 && springEase(0) === 0);
});

test('glide hands out what it owes without losing any of it; ping-pong and zigzag stay on the path', () => {
  const glide = createGlide();
  glide.push(10, -4);
  glide.push(Number.NaN, 1);
  let x = 0;
  let y = 0;
  for (let i = 0; i < 400 && glide.pending; i += 1) {
    const [dx, dy] = glide.step(1 / 60);
    x += dx;
    y += dy;
  }
  assert.ok(Math.abs(x - 10) < 1e-9 && Math.abs(y + 4) < 1e-9);
  assert.equal(glide.step(1 / 60), null);
  assert.deepEqual([0, 0.5, 1, 1.5, 2, 2.5, -0.5].map(pingPong), [0, 0.5, 1, 0.5, 0, 0.5, 0.5]);
  assert.deepEqual(zigzagPose(0), { ...zigzagPose(0), x: -1, z: -1.3 });
  assert.equal(zigzagPose(5).x, 1);
});

test('the quality ladder drops shadows first, then pixels, and only after a sustained slow stretch', () => {
  const quality = createQuality({ slowMs: 28, window: 10 });
  const dropped = [];
  for (let i = 0; i < 100; i += 1) {
    const step = quality.sample(16);
    if (step) {
      dropped.push(step);
    }
  }
  assert.deepEqual(dropped, [], 'fast frames drop nothing');
  for (let i = 0; i < 100; i += 1) {
    const step = quality.sample(60);
    if (step) {
      dropped.push(step);
    }
  }
  assert.deepEqual(dropped, ['shadows', 'pixels']);
  assert.equal(quality.sample(Number.NaN), null);
});

// ---- resource tracker --------------------------------------------------------------------------------------------
test('the tracker frees every geometry, material and texture of a tracked object exactly once', () => {
  const tracker = new ResourceTracker();
  const texture = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const material = new THREE.MeshBasicMaterial({ map: texture });
  const geometry = new THREE.BoxGeometry();
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geometry, material), new THREE.Mesh(geometry, material));
  const parent = new THREE.Scene();
  parent.add(group);
  const calls = new Map();
  [geometry, material, texture].forEach((item) => {
    const original = item.dispose.bind(item);
    item.dispose = () => { calls.set(item, (calls.get(item) ?? 0) + 1); original(); };
  });
  tracker.track(group);
  tracker.track(material);
  assert.deepEqual(tracker.counts(), { geometries: 1, materials: 1, textures: 1, objects: 1, disposables: 0, disposed: 0 });
  tracker.disposeAll();
  tracker.disposeAll();
  assert.deepEqual([...calls.values()], [1, 1, 1]);
  assert.equal(group.parent, null, 'the object leaves the scene');
  assert.equal(tracker.counts().geometries + tracker.counts().materials + tracker.counts().textures + tracker.counts().objects, 0);
  assert.throws(() => tracker.track(42), TypeError);
  assert.throws(() => tracker.track({}), TypeError);
});

test('tracking after disposal frees at once, and release() frees one resource early', () => {
  const tracker = new ResourceTracker();
  const early = new THREE.BoxGeometry();
  tracker.track(early);
  let count = 0;
  const original = early.dispose.bind(early);
  early.dispose = () => { count += 1; original(); };
  tracker.release(early);
  tracker.disposeAll();
  assert.equal(count, 1);
  const late = new THREE.SphereGeometry();
  let lateCount = 0;
  late.dispose = () => { lateCount += 1; };
  tracker.track(late);
  assert.equal(lateCount, 1);
});

// ---- the rig -----------------------------------------------------------------------------------------------------
function fakeWorld({ pixelRatio = 3 } = {}) {
  const queue = [];
  let next = 1;
  const doc = Object.assign(new EventTarget(), { hidden: false });
  const media = Object.assign(new EventTarget(), { matches: false });
  const watchers = {};
  const renderer = {
    renders: 0, disposed: 0, ratios: [], sizes: [], shadowMap: { enabled: true },
    render() { this.renders += 1; },
    dispose() { this.disposed += 1; },
    setPixelRatio(value) { this.ratios.push(value); },
    setSize(w, h) { this.sizes.push([w, h]); },
  };
  const env = {
    document: doc,
    window: { devicePixelRatio: pixelRatio },
    raf: (cb) => { const id = next; next += 1; queue.push({ id, cb }); return id; },
    caf: (id) => { const i = queue.findIndex((item) => item.id === id); if (i >= 0) { queue.splice(i, 1); } },
    matchMedia: () => media,
    IntersectionObserver: class { constructor(cb) { this.cb = cb; watchers.io = this; } observe() {} disconnect() { this.gone = true; } },
    ResizeObserver: class { constructor(cb) { this.cb = cb; watchers.ro = this; } observe() {} disconnect() { this.gone = true; } },
  };
  const canvas = { clientWidth: 400, clientHeight: 300, ownerDocument: doc };
  let clock = 0;
  return {
    env, canvas, renderer, media, doc, watchers,
    queued: () => queue.length,
    /** Run the frame that is waiting, `ms` after the previous one. */
    frame(ms = 16) {
      clock += ms;
      const waiting = queue.splice(0);
      waiting.forEach((item) => item.cb(clock));
      return waiting.length;
    },
    createRenderer: () => renderer,
  };
}
function makeRig(world, extra = {}) {
  const lifecycle = new Lifecycle();
  const rig = createRig(THREE, { canvas: world.canvas, lifecycle, createRenderer: world.createRenderer, env: world.env, ...extra });
  return { rig, lifecycle };
}

test('the rig renders only when asked and stops its frame loop when nothing moves', () => {
  const world = fakeWorld();
  const { rig } = makeRig(world);
  assert.equal(world.queued(), 1, 'one first frame is waiting after setup');
  world.frame();
  assert.equal(world.renderer.renders, 1);
  assert.equal(world.queued(), 0, 'idle: no frame is scheduled');
  rig.invalidate();
  rig.invalidate();
  rig.invalidate();
  assert.equal(world.queued(), 1, 'many requests make one frame');
  world.frame();
  assert.equal(world.renderer.renders, 2);
  assert.equal(world.queued(), 0);
});

test('the loop keeps running only while an animation says it still moves', () => {
  const world = fakeWorld();
  const { rig } = makeRig(world);
  world.frame();
  let left = 3;
  const stop = rig.onFrame(() => { left -= 1; return left > 0; });
  rig.invalidate();
  let frames = 0;
  while (world.queued() && frames < 20) {
    world.frame();
    frames += 1;
  }
  assert.equal(frames, 3);
  assert.equal(world.queued(), 0);
  stop();
  rig.invalidate();
  world.frame();
  assert.equal(left, 0, 'an unsubscribed animation is not called again');
});

test('an off-screen canvas or a hidden tab renders nothing, and one frame is drawn when it returns', () => {
  const world = fakeWorld();
  const { rig } = makeRig(world);
  world.frame();
  const rendersBefore = world.renderer.renders;
  const pauses = [];
  rig.onPausedChange((paused) => pauses.push(paused));
  rig.onFrame(() => true);
  rig.invalidate();
  world.watchers.io.cb([{ isIntersecting: false }]);
  assert.equal(world.queued(), 0, 'the pending frame is cancelled');
  rig.invalidate();
  assert.equal(world.queued(), 0, 'nothing is scheduled while off-screen');
  assert.equal(rig.paused, true);
  world.watchers.io.cb([{ isIntersecting: true }]);
  assert.equal(world.queued(), 1);
  world.frame();
  assert.equal(world.renderer.renders, rendersBefore + 1);
  world.doc.hidden = true;
  world.doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(world.queued(), 0);
  world.doc.hidden = false;
  world.doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(world.queued(), 1);
  assert.deepEqual(pauses, [true, false, true, false]);
  rig.setActive(false);
  assert.equal(world.queued(), 0);
  rig.invalidate();
  assert.equal(world.queued(), 0);
  rig.setActive(true);
  assert.equal(world.queued(), 1);
});

test('pixel ratio is capped, the shadow map is one 1024 map, and tone mapping is ACES', () => {
  const world = fakeWorld({ pixelRatio: 3 });
  const { rig } = makeRig(world);
  assert.equal(rig.getQuality().pixelRatio, MAX_PIXEL_RATIO);
  assert.equal(world.renderer.ratios[0], 1.75);
  assert.equal(world.renderer.toneMapping, THREE.ACESFilmicToneMapping);
  assert.equal(rig.key.shadow.mapSize.x, 1024);
  assert.equal(rig.key.shadow.mapSize.y, 1024);
  assert.deepEqual(world.renderer.sizes[0], [400, 300]);
  assert.ok(Math.abs(rig.camera.aspect - 4 / 3) < 1e-9);
});

test('a resize updates the picture size and the camera shape, and rejects empty sizes', () => {
  const world = fakeWorld();
  const { rig } = makeRig(world);
  world.canvas.clientWidth = 200;
  world.canvas.clientHeight = 400;
  world.watchers.ro.cb();
  assert.equal(rig.camera.aspect, 0.5);
  assert.equal(rig.resize(0, 100), false);
  assert.equal(rig.resize(Number.NaN, 100), false);
  assert.deepEqual(rig.size, { width: 200, height: 400 });
});

test('slow frames lower the quality step by step: shadows first, then resolution', () => {
  const world = fakeWorld({ pixelRatio: 2 });
  const { rig } = makeRig(world, { quality: createQuality({ slowMs: 28, window: 10 }) });
  rig.onFrame(() => true);
  rig.invalidate();
  for (let i = 0; i < 12; i += 1) {
    world.frame(60);
  }
  assert.equal(rig.getQuality().shadows, false);
  assert.equal(rig.key.castShadow, false);
  for (let i = 0; i < 40; i += 1) {
    world.frame(60);
  }
  const quality = rig.getQuality();
  assert.deepEqual(quality.dropped, ['shadows', 'pixels']);
  assert.ok(quality.pixelRatio < 1.75 && quality.pixelRatio >= 1);
});

test('reduced motion is reported to the animations and changes make a fresh frame', () => {
  const world = fakeWorld();
  const { rig } = makeRig(world);
  world.frame();
  const seen = [];
  rig.onFrame((_dt, _time, info) => { seen.push(info.reduced); return false; });
  world.media.matches = true;
  world.media.dispatchEvent(new Event('change'));
  assert.equal(world.queued(), 1);
  world.frame();
  assert.equal(rig.reducedMotion, true);
  assert.deepEqual(seen, [true]);
  assert.equal(rig.getQuality().reducedMotion, true);
});

test('the floor follows the lowest part and the contact shadow fades as parts lift apart', () => {
  const world = fakeWorld();
  const { rig } = makeRig(world);
  const part = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  part.position.y = 2;
  part.userData.base = part.position.clone();
  rig.scene.add(part);
  rig.track(part);
  rig.trackFloor([part]);
  assert.ok(Math.abs(rig.floor.position.y - 1.5) < 1e-9);
  const resting = rig.floor.children[1].material.opacity;
  part.position.y = 3;
  rig.settleFloor();
  assert.ok(Math.abs(rig.floor.position.y - 2.5) < 1e-9);
  assert.ok(rig.floor.children[1].material.opacity < resting);
});

test('dispose frees every tracked resource exactly once, whether called directly or by the lifecycle', () => {
  const world = fakeWorld();
  const { rig, lifecycle } = makeRig(world);
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  const mesh = rig.track(new THREE.Mesh(geometry, material));
  rig.scene.add(mesh);
  const calls = { geometry: 0, material: 0 };
  const [origGeometry, origMaterial] = [geometry.dispose.bind(geometry), material.dispose.bind(material)];
  geometry.dispose = () => { calls.geometry += 1; origGeometry(); };
  material.dispose = () => { calls.material += 1; origMaterial(); };
  const live = Object.entries(rig.tracker.counts()).filter(([key]) => key !== 'disposed').reduce((sum, [, n]) => sum + n, 0);
  assert.ok(live >= 6, 'floor, shadow and the machine part are all tracked');
  rig.onFrame(() => true);
  rig.invalidate();
  rig.dispose();
  lifecycle.destroy();
  rig.dispose();
  assert.deepEqual(calls, { geometry: 1, material: 1 });
  assert.equal(world.renderer.disposed, 1);
  assert.equal(rig.tracker.counts().disposed, live);
  assert.equal(world.queued(), 0, 'no frame is left running');
  assert.equal(world.watchers.io.gone, true);
  assert.equal(world.watchers.ro.gone, true);
  assert.equal(lifecycle.listenerCount(), 0);
  rig.invalidate();
  assert.equal(world.queued(), 0);
  assert.equal(mesh.parent, null);
});

test('destroying the lifecycle alone is enough to release the whole rig', () => {
  const world = fakeWorld();
  const { rig, lifecycle } = makeRig(world);
  lifecycle.destroy();
  assert.equal(world.renderer.disposed, 1);
  assert.equal(rig.tracker.counts().geometries, 0);
});

test('a rig refuses to start without a canvas or a lifecycle', () => {
  assert.throws(() => createRig(THREE, { lifecycle: new Lifecycle() }), TypeError);
  assert.throws(() => createRig(THREE, { canvas: fakeWorld().canvas }), TypeError);
});

test('Three.js is loaded once and only on request', async () => {
  const first = await loadThree();
  const second = await loadThree();
  assert.equal(first, second);
  assert.equal(typeof first.WebGLRenderer, 'function');
  assert.equal(threeRequested(), true);
});

// ---- orbit camera -------------------------------------------------------------------------------------------------
function makeElement(width = 200, height = 200) {
  const element = dom.window.document.createElement('canvas');
  element.getBoundingClientRect = () => ({ left: 0, top: 0, width, height, right: width, bottom: height });
  dom.window.document.body.append(element);
  return element;
}
function pointerEvent(type, { id = 1, x = 0, y = 0, kind = 'mouse', buttons = 0, button = 0 } = {}) {
  const event = new dom.window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: Number.isFinite(x) ? x : 0, clientY: y, buttons, button });
  if (!Number.isFinite(x)) {
    Object.defineProperty(event, 'clientX', { value: x });
  }
  Object.defineProperty(event, 'pointerId', { value: id });
  Object.defineProperty(event, 'pointerType', { value: kind });
  return event;
}
const send = (element, type, options) => element.dispatchEvent(pointerEvent(type, options));
function fakeRig(extra = {}) {
  const callbacks = new Set();
  const rig = {
    camera: new THREE.PerspectiveCamera(50, 1, 0.1, 100),
    invalidations: 0,
    reducedMotion: false,
    invalidate() { rig.invalidations += 1; },
    onFrame(cb) { callbacks.add(cb); return () => callbacks.delete(cb); },
    runFrame(dt = 1 / 60) { return [...callbacks].map((cb) => cb(dt, 0, {})).some(Boolean); },
    ...extra,
  };
  return rig;
}

test('orbit: dragging turns the view, and distance and elevation stay inside their limits', () => {
  const lifecycle = new Lifecycle();
  const rig = fakeRig();
  const element = makeElement();
  const orbit = createOrbitCamera(THREE, { rig, element, lifecycle });
  const start = orbit.getPose();
  send(element, 'pointerdown', { x: 100, y: 100 });
  send(element, 'pointermove', { x: 150, y: 100 });
  send(element, 'pointerup', { x: 150, y: 100 });
  assert.ok(orbit.getPose().azimuth < start.azimuth, 'dragging right turns the view');
  orbit.rotateBy(0, 100);
  assert.ok(orbit.getPose().elevation <= 1.45);
  orbit.rotateBy(0, -100);
  assert.ok(orbit.getPose().elevation >= 0.03, 'the camera never goes below the floor');
  orbit.zoomBy(1e6);
  assert.equal(orbit.getPose().distance, 13);
  orbit.zoomBy(1e-6);
  assert.equal(orbit.getPose().distance, 3.3);
  const dist = rig.camera.position.distanceTo(new THREE.Vector3(...orbit.getPose().target));
  assert.ok(Math.abs(dist - 3.3) < 1e-9);
  lifecycle.destroy();
});

test('orbit: broken numbers are ignored and cannot wreck the camera', () => {
  const lifecycle = new Lifecycle();
  const rig = fakeRig();
  const element = makeElement();
  const orbit = createOrbitCamera(THREE, { rig, element, lifecycle });
  const before = JSON.stringify(orbit.getPose());
  orbit.rotateBy(Number.NaN, 1);
  orbit.rotateBy(1, Infinity);
  orbit.zoomBy(Number.NaN);
  orbit.zoomBy(-2);
  orbit.zoomBy(0);
  orbit.flyTo({ x: Number.NaN, y: 0, z: 0 }, 5);
  orbit.flyTo('here', 5);
  orbit.setPose({ azimuth: Number.NaN, elevation: 'high', distance: Infinity, target: [1, 2, Number.NaN] });
  assert.equal(JSON.stringify(orbit.getPose()), before);
  send(element, 'pointerdown', { x: 10, y: 10 });
  send(element, 'pointermove', { x: Number.NaN, y: 10 });
  assert.equal(JSON.stringify(orbit.getPose()), before);
  assert.ok(Number.isFinite(rig.camera.position.x));
  orbit.setPose({ distance: 5, target: [0, 1, 0] });
  assert.equal(orbit.getPose().distance, 5);
  assert.throws(() => createOrbitCamera(THREE, { rig, element, lifecycle, minDistance: 9, maxDistance: 2 }), RangeError);
  lifecycle.destroy();
});

test('orbit: the wheel zooms, a two-finger pinch zooms, and only Ctrl + wheel is captured so the page can scroll', () => {
  const lifecycle = new Lifecycle();
  const rig = fakeRig();
  const element = makeElement();
  const orbit = createOrbitCamera(THREE, { rig, element, lifecycle });
  const start = orbit.getPose().distance;
  const plain = new dom.window.WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true });
  element.dispatchEvent(plain);
  assert.equal(plain.defaultPrevented, false, 'a plain wheel scrolls the page');
  assert.equal(orbit.getPose().distance, start);
  const wheel = new dom.window.WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true, ctrlKey: true });
  element.dispatchEvent(wheel);
  assert.equal(wheel.defaultPrevented, true);
  assert.ok(orbit.getPose().distance > start);
  const afterWheel = orbit.getPose().distance;
  send(element, 'pointerdown', { id: 1, x: 80, y: 100, kind: 'touch' });
  send(element, 'pointerdown', { id: 2, x: 120, y: 100, kind: 'touch' });
  assert.equal(orbit.pointerCount, 2);
  send(element, 'pointermove', { id: 2, x: 180, y: 100, kind: 'touch' });
  assert.ok(orbit.getPose().distance < afterWheel, 'fingers moving apart bring the view closer');
  send(element, 'pointerup', { id: 1, kind: 'touch' });
  send(element, 'pointerup', { id: 2, kind: 'touch' });
  assert.equal(orbit.pointerCount, 0);
  lifecycle.destroy();
});

test('orbit: arrows rotate, plus and minus zoom, zero resets; other keys are left alone', () => {
  const lifecycle = new Lifecycle();
  const rig = fakeRig({ reducedMotion: true });
  const element = makeElement();
  const orbit = createOrbitCamera(THREE, { rig, element, lifecycle });
  const home = orbit.getPose();
  const key = (value, extra = {}) => {
    const event = new dom.window.KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true, ...extra });
    element.dispatchEvent(event);
    return event;
  };
  assert.equal(element.getAttribute('tabindex'), '0', 'the canvas can be focused');
  key('ArrowLeft');
  assert.ok(orbit.getPose().azimuth > home.azimuth);
  key('ArrowRight');
  key('ArrowRight');
  assert.ok(orbit.getPose().azimuth < home.azimuth);
  key('ArrowUp');
  assert.ok(orbit.getPose().elevation > home.elevation);
  key('+');
  assert.ok(orbit.getPose().distance < home.distance);
  key('-');
  key('-');
  assert.ok(orbit.getPose().distance > home.distance);
  assert.equal(key('Tab').defaultPrevented, false);
  assert.equal(key('+', { ctrlKey: true }).defaultPrevented, false);
  key('0');
  assert.deepEqual(orbit.getPose(), home, 'reset returns the first view (instantly under reduced motion)');
  lifecycle.destroy();
});

test('orbit: flying to a part glides there, and snaps at once under reduced motion', () => {
  const lifecycle = new Lifecycle();
  const rig = fakeRig();
  const element = makeElement();
  const orbit = createOrbitCamera(THREE, { rig, element, lifecycle });
  orbit.flyTo([1, 2, 3], 4);
  assert.equal(orbit.animating, true);
  assert.deepEqual(orbit.getPose().target, [0, 1.2, 0]);
  let frames = 0;
  while (rig.runFrame(1 / 30) && frames < 200) {
    frames += 1;
  }
  assert.ok(frames > 3 && frames < 200);
  assert.deepEqual(orbit.getPose().target, [1, 2, 3]);
  assert.equal(orbit.getPose().distance, 4);
  rig.reducedMotion = true;
  orbit.flyTo({ x: 0, y: 0, z: 0 }, 100);
  assert.equal(orbit.animating, false);
  assert.deepEqual(orbit.getPose().target, [0, 0, 0]);
  assert.equal(orbit.getPose().distance, 13);
  lifecycle.destroy();
});

test('orbit: auto orbit turns slowly, pauses while the learner touches it, and never runs under reduced motion', () => {
  const lifecycle = new Lifecycle();
  const rig = fakeRig();
  const element = makeElement();
  const orbit = createOrbitCamera(THREE, { rig, element, lifecycle, autoOrbit: true });
  const start = orbit.getPose().azimuth;
  assert.equal(rig.runFrame(0.5), true);
  assert.ok(orbit.getPose().azimuth > start);
  send(element, 'pointerdown', { x: 5, y: 5 });
  const held = orbit.getPose().azimuth;
  assert.equal(rig.runFrame(0.5), false);
  assert.equal(orbit.getPose().azimuth, held);
  send(element, 'pointerup', { x: 5, y: 5 });
  rig.reducedMotion = true;
  assert.equal(rig.runFrame(0.5), false, 'no frames are requested');
  assert.equal(orbit.getPose().azimuth, held);
  rig.reducedMotion = false;
  orbit.setAutoOrbit(false);
  assert.equal(rig.runFrame(0.5), false);
  lifecycle.destroy();
});

test('orbit: auto orbit renders nothing while the canvas is off-screen', () => {
  const world = fakeWorld();
  const { rig, lifecycle } = makeRig(world);
  const element = makeElement();
  const orbit = createOrbitCamera(THREE, { rig, element, lifecycle, autoOrbit: true });
  world.frame();
  world.frame();
  assert.ok(world.queued() >= 1, 'it keeps turning while visible');
  world.watchers.io.cb([{ isIntersecting: false }]);
  const held = orbit.getPose().azimuth;
  const rendersBefore = world.renderer.renders;
  for (let i = 0; i < 5; i += 1) {
    world.frame();
  }
  assert.equal(orbit.getPose().azimuth, held);
  assert.equal(world.renderer.renders, rendersBefore);
  lifecycle.destroy();
});

test('orbit: destroying leaves no listener and gives the canvas back as it was', () => {
  const lifecycle = new Lifecycle();
  const rig = fakeRig();
  const element = makeElement();
  const orbit = createOrbitCamera(THREE, { rig, element, lifecycle });
  lifecycle.destroy();
  const pose = orbit.getPose();
  send(element, 'pointerdown', { x: 5, y: 5 });
  send(element, 'pointermove', { x: 90, y: 5 });
  assert.deepEqual(orbit.getPose(), pose);
  assert.equal(element.hasAttribute('tabindex'), false);
  assert.equal(lifecycle.listenerCount(), 0);
});

// ---- part picker --------------------------------------------------------------------------------------------------
function makeStage() {
  const lifecycle = new Lifecycle();
  const rig = fakeRig();
  rig.camera.position.set(0, 0, 5);
  rig.camera.lookAt(0, 0, 0);
  const scene = new THREE.Scene();
  const make = (id, x, size) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), new THREE.MeshBasicMaterial());
    mesh.position.x = x;
    mesh.userData.part = id;
    scene.add(mesh);
    return mesh;
  };
  const motor = make('motor', 0, 2);
  const fan = make('fan', 1.6, 0.6);
  const element = makeElement();
  const events = [];
  const picker = createPartPicker(THREE, {
    rig, element, lifecycle, root: scene, pickables: scene.children,
    onHover: (id) => events.push(['hover', id]),
    onSelect: (id) => events.push(['select', id]),
  });
  return { lifecycle, rig, element, picker, events, motor, fan, scene };
}

test('picker: pointing at a part highlights it but does not select it; leaving clears it', () => {
  const { lifecycle, rig, element, picker, events } = makeStage();
  send(element, 'pointermove', { x: 100, y: 100 });
  rig.runFrame();
  assert.deepEqual(events, [['hover', 'motor']]);
  assert.equal(picker.hovered, 'motor');
  send(element, 'pointermove', { x: 169, y: 100 });
  rig.runFrame();
  assert.equal(picker.hovered, 'fan');
  send(element, 'pointermove', { x: 195, y: 195 });
  rig.runFrame();
  assert.equal(picker.hovered, null);
  send(element, 'pointermove', { x: 100, y: 100 });
  rig.runFrame();
  send(element, 'pointerleave', {});
  assert.equal(picker.hovered, null);
  assert.deepEqual(events.map((e) => e[0]), ['hover', 'hover', 'hover', 'hover', 'hover'], 'no selection happened');
  assert.equal(element.style.cursor, '');
  lifecycle.destroy();
});

test('picker: many pointer moves cost one ray and one frame', () => {
  const { lifecycle, rig, element, picker } = makeStage();
  const before = rig.invalidations;
  for (let x = 90; x < 110; x += 1) {
    send(element, 'pointermove', { x, y: 100 });
  }
  assert.equal(rig.invalidations - before, 1);
  rig.runFrame();
  assert.equal(picker.hovered, 'motor');
  lifecycle.destroy();
});

test('picker: a click selects the part under it, and clicking empty space selects nothing', () => {
  const { lifecycle, element, events } = makeStage();
  send(element, 'pointerdown', { x: 100, y: 100 });
  send(element, 'pointerup', { x: 100, y: 100 });
  assert.deepEqual(events.filter((e) => e[0] === 'select'), [['select', 'motor']]);
  send(element, 'pointerdown', { x: 195, y: 195 });
  send(element, 'pointerup', { x: 195, y: 195 });
  assert.equal(events.filter((e) => e[0] === 'select').length, 1);
  lifecycle.destroy();
});

test('picker: a drag that starts on a part, even a short one, never selects it', () => {
  const { lifecycle, element, events } = makeStage();
  send(element, 'pointerdown', { x: 100, y: 100 });
  send(element, 'pointermove', { x: 112, y: 100, buttons: 1 });
  send(element, 'pointermove', { x: 100, y: 100, buttons: 1 });
  send(element, 'pointerup', { x: 100, y: 100 });
  assert.deepEqual(events.filter((e) => e[0] === 'select'), []);
  send(element, 'pointerdown', { x: 100, y: 100 });
  send(element, 'pointermove', { x: 103, y: 101, buttons: 1 });
  send(element, 'pointerup', { x: 103, y: 101 });
  assert.equal(events.filter((e) => e[0] === 'select').length, 1, 'a tiny wobble is still a click');
  lifecycle.destroy();
});

test('picker: a pinch or any second finger never selects, but the next single tap does', () => {
  const { lifecycle, element, events } = makeStage();
  send(element, 'pointerdown', { id: 1, x: 100, y: 100, kind: 'touch' });
  send(element, 'pointerdown', { id: 2, x: 120, y: 100, kind: 'touch' });
  send(element, 'pointerup', { id: 2, x: 120, y: 100, kind: 'touch' });
  send(element, 'pointerup', { id: 1, x: 100, y: 100, kind: 'touch' });
  assert.deepEqual(events.filter((e) => e[0] === 'select'), []);
  send(element, 'pointerdown', { id: 3, x: 100, y: 100, kind: 'touch' });
  send(element, 'pointerup', { id: 3, x: 100, y: 100, kind: 'touch' });
  assert.deepEqual(events.filter((e) => e[0] === 'select'), [['select', 'motor']]);
  lifecycle.destroy();
});

test('picker: touch never hovers, and pressing or dragging clears hover', () => {
  const { lifecycle, rig, element, picker } = makeStage();
  send(element, 'pointermove', { id: 5, x: 100, y: 100, kind: 'touch' });
  rig.runFrame();
  assert.equal(picker.hovered, null);
  send(element, 'pointermove', { x: 100, y: 100 });
  rig.runFrame();
  assert.equal(picker.hovered, 'motor');
  send(element, 'pointerdown', { x: 100, y: 100 });
  assert.equal(picker.hovered, null, 'pressing starts an orbit, so hover goes');
  send(element, 'pointermove', { x: 195, y: 100, buttons: 1 });
  rig.runFrame();
  assert.equal(picker.hovered, null);
  send(element, 'pointerup', { x: 195, y: 100 });
  rig.runFrame();
  assert.equal(picker.hovered, null, 'after a drag, the pointer is over empty space');
  lifecycle.destroy();
});

test('picker: hover clears on Escape, on cancel, when the tab hides and when the view pauses', () => {
  const { lifecycle, rig, element, picker } = makeStage();
  const hoverMotor = () => { send(element, 'pointermove', { x: 100, y: 100 }); rig.runFrame(); assert.equal(picker.hovered, 'motor'); };
  hoverMotor();
  element.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(picker.hovered, null);
  hoverMotor();
  send(element, 'pointercancel', {});
  assert.equal(picker.hovered, null);
  hoverMotor();
  Object.defineProperty(dom.window.document, 'hidden', { value: true, configurable: true });
  dom.window.document.dispatchEvent(new dom.window.Event('visibilitychange'));
  Object.defineProperty(dom.window.document, 'hidden', { value: false, configurable: true });
  assert.equal(picker.hovered, null);
  lifecycle.destroy();
});

test('picker: hidden or see-through parts cannot be picked, and the part behind a ghosted shell can', () => {
  const { lifecycle, element, picker, motor, events } = makeStage();
  motor.visible = false;
  assert.equal(picker.pick({ x: 100, y: 100 }), null);
  motor.visible = true;
  motor.material.transparent = true;
  motor.material.opacity = 0.09;
  assert.equal(picker.pick({ x: 100, y: 100 }), null);
  motor.material.opacity = 1;
  assert.equal(picker.pick({ x: 100, y: 100 }).id, 'motor');
  assert.equal(picker.pick({ x: -5, y: 100 }), null, 'points outside the canvas hit nothing');
  send(element, 'pointerdown', { button: 2, x: 100, y: 100 });
  send(element, 'pointerup', { button: 2, x: 100, y: 100 });
  assert.deepEqual(events.filter((e) => e[0] === 'select'), [], 'only the main button selects');
  lifecycle.destroy();
});

test('picker: one raycaster is reused for every ray', () => {
  const created = [];
  const Original = THREE.Raycaster;
  const counting = new Proxy(THREE, {
    get: (target, key) => (key === 'Raycaster' ? class extends Original { constructor(...args) { super(...args); created.push(this); } } : target[key]),
  });
  const lifecycle = new Lifecycle();
  const rig = fakeRig();
  rig.camera.position.set(0, 0, 5);
  const element = makeElement();
  const scene = new THREE.Scene();
  const picker = createPartPicker(counting, { rig, element, lifecycle, pickables: scene.children });
  for (let i = 0; i < 5; i += 1) {
    picker.pick({ x: 100, y: 100 });
  }
  assert.equal(created.length, 1);
  lifecycle.destroy();
});

test('picker: destroying removes every listener', () => {
  const { lifecycle, rig, element, picker, events } = makeStage();
  lifecycle.destroy();
  send(element, 'pointermove', { x: 100, y: 100 });
  send(element, 'pointerdown', { x: 100, y: 100 });
  send(element, 'pointerup', { x: 100, y: 100 });
  rig.runFrame();
  assert.deepEqual(events, []);
  assert.equal(picker.hovered, null);
  assert.equal(lifecycle.listenerCount(), 0);
});

// ---- materials -----------------------------------------------------------------------------------------------------
test('materials: finishes keep their own character, ghosting is reversible and glass stays glass', () => {
  const body = finish(THREE, 'lacquer', '#4f7fa8');
  const glass = finish(THREE, 'glass', '#ff0000');
  const rubber = finish(THREE, 'rubber', '#ff0000');
  assert.equal(body.color.getHexString(), '4f7fa8');
  assert.notEqual(glass.color.getHexString(), 'ff0000');
  assert.notEqual(rubber.color.getHexString(), 'ff0000');
  assert.throws(() => finish(THREE, 'gold', '#fff'), /Unknown finish/);
  const group = new THREE.Group();
  const shell = new THREE.Mesh(new THREE.BoxGeometry(), body);
  const window$ = new THREE.Mesh(new THREE.BoxGeometry(), glass);
  group.add(shell, window$);
  ghost(group, true);
  assert.equal(body.opacity, 0.09);
  assert.ok(glass.opacity <= 0.09);
  assert.equal(shell.castShadow, false);
  ghost(group, false);
  assert.equal(body.opacity, 1);
  assert.equal(body.transparent, false);
  assert.equal(glass.opacity, 0.42);
  assert.equal(glass.transparent, true);
  assert.equal(shell.castShadow, true);
});

test('materials: the rim glow is one shared amount, and labels become textures that know their shape', () => {
  const rim = createRim(THREE);
  const a = finish(THREE, 'steel', '#999999', { rim });
  const b = finish(THREE, 'lacquer', '#999999', { rim });
  rim.set(0.7);
  rim.set(Number.NaN);
  assert.equal(rim.uniforms.uRimAmount.value, 0.7);
  assert.equal(typeof a.onBeforeCompile, 'function');
  assert.equal(b.customProgramCacheKey(), 'academy-rim');
  const drawn = [];
  const ctx = new Proxy({}, { get: (_t, key) => (key === 'fillText' ? (...args) => drawn.push(args) : () => {}), set: () => true });
  const texture = labelTexture(THREE, 'Motor', { width: 200, height: 50, createCanvas: () => ({ getContext: () => ctx }) });
  assert.equal(texture.userData.aspect, 4);
  assert.equal(drawn[0][0], 'Motor');
  assert.throws(() => labelTexture(THREE, 'x', { createCanvas: () => ({ getContext: () => null }) }), /Canvas 2D/);
});
