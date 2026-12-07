import ResourceTracker from './ResourceTracker.js';
import { createQuality } from './Springs.js';

/**
 * The studio every machine scene shares: renderer, camera, soft lights, floor with a contact shadow, and a frame loop
 * that runs ONLY while something moves. Rendering is on demand: invalidate() asks for one frame; an onFrame callback that
 * returns true asks for the next one. Off-screen canvases and hidden tabs render nothing.
 */
export const MAX_PIXEL_RATIO = 1.75;
export const SHADOW_MAP_SIZE = 1024;
export const STUDIO = {
  background: '#eef2f1', density: 0.012, hemi: ['#ffffff', '#9fb0b9', 0.9], ambient: 0.22, key: ['#fff6ea', 2.4], fill: ['#cfe2ec', 0.6], shadow: 0.2,
};
const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';

const defaultCreateRenderer = ({ THREE, canvas }) => new THREE.WebGLRenderer({
  canvas, antialias: true, alpha: false, powerPreference: 'high-performance',
});

function resolveEnv(canvas, given = {}) {
  const doc = canvas.ownerDocument ?? globalThis.document ?? null;
  const win = doc?.defaultView ?? globalThis.window ?? null;
  const raf = win?.requestAnimationFrame ? win.requestAnimationFrame.bind(win) : globalThis.requestAnimationFrame;
  const caf = win?.cancelAnimationFrame ? win.cancelAnimationFrame.bind(win) : globalThis.cancelAnimationFrame;
  return {
    document: doc,
    window: win,
    raf,
    caf,
    matchMedia: win?.matchMedia ? win.matchMedia.bind(win) : null,
    IntersectionObserver: win?.IntersectionObserver ?? globalThis.IntersectionObserver ?? null,
    ResizeObserver: win?.ResizeObserver ?? globalThis.ResizeObserver ?? null,
    ...given,
  };
}

/** A soft round shadow made from raw pixels, so no canvas or image is needed. */
function blobTexture(THREE) {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const d = Math.hypot(x - 31.5, y - 31.5) / 32;
      data[(y * size + x) * 4 + 3] = d >= 1 ? 0 : Math.round(230 * (1 - d) ** 1.6);
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/**
 * createRig(THREE, { canvas, lifecycle, createRenderer?, env?, bounds?, quality?, tracker? })
 * createRenderer({ THREE, canvas }) lets tests run without WebGL. env overrides browser services (raf, caf, matchMedia,
 * IntersectionObserver, ResizeObserver, document, window) for tests.
 */
export function createRig(THREE, options = {}) {
  const { canvas, lifecycle, createRenderer = defaultCreateRenderer, bounds = { l: -7, r: 7, t: 7, b: -5 } } = options;
  if (!canvas) {
    throw new TypeError('createRig needs a canvas');
  }
  if (!lifecycle) {
    throw new TypeError('createRig needs a lifecycle');
  }
  const env = resolveEnv(canvas, options.env);
  const tracker = options.tracker ?? new ResourceTracker();
  const quality = options.quality ?? createQuality();
  const cleanups = [];
  const own = (cleanup) => {
    cleanups.push(cleanup);
    lifecycle.add(cleanup);
  };

  // ---- renderer: ACES tone mapping, one 1024 shadow map, pixel ratio capped ----
  const renderer = createRenderer({ THREE, canvas });
  let pixelRatio = Math.min(env.window?.devicePixelRatio || 1, MAX_PIXEL_RATIO);
  renderer.setPixelRatio(pixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  if (renderer.shadowMap) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
  }

  // ---- scene and lights (no environment image) ----
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(STUDIO.background);
  scene.fog = new THREE.FogExp2(STUDIO.background, STUDIO.density);
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
  camera.position.set(4, 3.2, 7);
  const hemi = new THREE.HemisphereLight(STUDIO.hemi[0], STUDIO.hemi[1], STUDIO.hemi[2]);
  const ambient = new THREE.AmbientLight('#ffffff', STUDIO.ambient);
  const key = new THREE.DirectionalLight(STUDIO.key[0], STUDIO.key[1]);
  const fill = new THREE.DirectionalLight(STUDIO.fill[0], STUDIO.fill[1]);
  key.position.set(-3, 7, 5);
  key.castShadow = true;
  key.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
  Object.assign(key.shadow.camera, { left: bounds.l, right: bounds.r, top: bounds.t, bottom: bounds.b });
  key.shadow.normalBias = 0.025;
  key.shadow.radius = 4;
  fill.position.set(4, 3, -4);
  scene.add(hemi, ambient, key, fill);
  tracker.track({ dispose: () => key.shadow.dispose() });

  // ---- floor: shadow catcher plus a contact shadow that follows the lowest part ----
  const floor = new THREE.Group();
  scene.add(floor);
  const catcher = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: STUDIO.shadow }));
  catcher.rotation.x = -Math.PI / 2;
  catcher.receiveShadow = true;
  const blobMaterial = new THREE.MeshBasicMaterial({
    map: blobTexture(THREE), transparent: true, depthWrite: false, opacity: 0.5, fog: false,
  });
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), blobMaterial);
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.004;
  blob.renderOrder = 1;
  floor.add(catcher, blob);
  tracker.track(floor);

  let followed = [];
  let footprint = 2;
  function trackFloor(groups) {
    followed = [];
    const box = new THREE.Box3();
    const size = new THREE.Vector3();
    scene.updateMatrixWorld(true);
    groups.forEach((group) => {
      box.setFromObject(group);
      if (!box.isEmpty()) {
        followed.push({ group, bottom: box.min.y - group.position.y });
      }
    });
    box.makeEmpty();
    groups.forEach((group) => box.expandByObject(group));
    box.getSize(size);
    footprint = Math.max(1.6, Math.max(size.x, size.z) * 0.62);
    settleFloor();
  }
  function settleFloor() {
    if (followed.length === 0) {
      return;
    }
    let lowest = Infinity;
    let rise = 0;
    followed.forEach((item) => {
      lowest = Math.min(lowest, item.group.position.y + item.bottom);
      rise += item.group.position.y - (item.group.userData.base?.y ?? item.group.position.y);
    });
    const lift = Math.max(0, rise / followed.length);
    floor.position.y = lowest;
    const scale = footprint * (1 + lift * 0.55);
    blob.scale.set(scale * 2, scale * 2, 1);
    blobMaterial.opacity = 0.62 / (1 + lift * 1.7);
  }

  // ---- state of the loop ----
  let active = true;
  let visible = true;
  let documentHidden = Boolean(env.document?.hidden);
  let disposed = false;
  let scheduled = false;
  let frameId = 0;
  let dirty = false;
  let lastTime = 0;
  let lastMoving = false;
  let size = { width: 0, height: 0 };
  let lastPaused = false;
  const callbacks = new Set();
  const pauseListeners = new Set();
  const media = env.matchMedia ? env.matchMedia(REDUCED_QUERY) : null;
  const isPaused = () => disposed || !active || !visible || documentHidden;

  function cancelFrame() {
    if (scheduled) {
      env.caf(frameId);
      scheduled = false;
    }
  }
  function schedule() {
    if (scheduled || isPaused()) {
      return;
    }
    scheduled = true;
    frameId = env.raf(tick);
  }
  function invalidate() {
    if (!disposed) {
      dirty = true;
      schedule();
    }
  }
  function syncPaused() {
    const paused = isPaused();
    if (paused) {
      cancelFrame();
    } else if (lastPaused) {
      lastTime = 0;
      invalidate();
    }
    if (paused !== lastPaused) {
      lastPaused = paused;
      pauseListeners.forEach((listener) => listener(paused));
    }
  }

  function applyQuality(step) {
    if (step === 'shadows') {
      if (renderer.shadowMap) {
        renderer.shadowMap.enabled = false;
      }
      key.castShadow = false;
      scene.traverse((node) => {
        [node.material].flat().filter(Boolean).forEach((material) => {
          material.needsUpdate = true;
        });
      });
    } else if (step === 'pixels') {
      pixelRatio = Math.max(1, pixelRatio * 0.75);
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(size.width, size.height, false);
    }
  }

  function tick(time) {
    scheduled = false;
    if (isPaused()) {
      return;
    }
    const interval = lastTime ? time - lastTime : 0;
    const dt = lastTime ? Math.min(interval / 1000, 0.05) : 1 / 60;
    dirty = false;
    let moving = false;
    [...callbacks].forEach((callback) => {
      if (callback(dt, time, { reduced: reducedMotion() }) === true) {
        moving = true;
      }
    });
    settleFloor();
    renderer.render(scene, camera);
    if (moving && lastMoving && interval > 0) {
      const step = quality.sample(interval);
      if (step) {
        applyQuality(step);
        dirty = true;
      }
    }
    lastMoving = moving;
    lastTime = time;
    if (moving || dirty) {
      schedule();
    } else {
      lastTime = 0;
    }
  }

  function reducedMotion() {
    return Boolean(media?.matches);
  }

  function resize(width = canvas.clientWidth, height = canvas.clientHeight) {
    if (disposed || !(width > 0) || !(height > 0) || !Number.isFinite(width) || !Number.isFinite(height)) {
      return false;
    }
    size = { width, height };
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    invalidate();
    return true;
  }

  // ---- watchers: off-screen, hidden tab, size, reduced motion ----
  if (env.IntersectionObserver) {
    const observer = new env.IntersectionObserver((entries) => {
      const latest = entries[entries.length - 1];
      if (latest) {
        visible = Boolean(latest.isIntersecting);
        syncPaused();
      }
    });
    observer.observe(canvas);
    own(() => observer.disconnect());
  }
  if (env.document) {
    cleanups.push(lifecycle.listen(env.document, 'visibilitychange', () => {
      documentHidden = Boolean(env.document.hidden);
      syncPaused();
    }));
  }
  if (env.ResizeObserver) {
    const observer = new env.ResizeObserver(() => resize());
    observer.observe(canvas);
    own(() => observer.disconnect());
  } else if (env.window) {
    cleanups.push(lifecycle.listen(env.window, 'resize', () => resize()));
  }
  if (media && typeof media.addEventListener === 'function') {
    cleanups.push(lifecycle.listen(media, 'change', () => invalidate()));
  }

  function dispose() {
    if (disposed) {
      return;
    }
    cancelFrame();
    disposed = true;
    callbacks.clear();
    pauseListeners.clear();
    cleanups.forEach((cleanup) => cleanup());
    tracker.disposeAll();
    renderer.dispose();
    renderer.forceContextLoss?.();
  }
  lifecycle.add(dispose);
  resize();
  invalidate();

  return {
    renderer, scene, camera, key, hemi, fill, floor, tracker,
    /** Track a geometry, material, texture or object so dispose() frees it. */
    track: (resource) => tracker.track(resource),
    invalidate,
    resize,
    /** Register cb(dt, time, { reduced }); return true from it while the scene still moves. Returns an unsubscribe function. */
    onFrame(callback) {
      callbacks.add(callback);
      return () => callbacks.delete(callback);
    },
    /** cb(paused) when the rig pauses or resumes (off-screen, hidden tab, setActive(false)). */
    onPausedChange(listener) {
      pauseListeners.add(listener);
      return () => pauseListeners.delete(listener);
    },
    setActive(value) {
      active = Boolean(value);
      syncPaused();
      if (active && !isPaused()) {
        invalidate();
      }
    },
    trackFloor,
    settleFloor,
    moveContact(x, z) {
      if (Number.isFinite(x) && Number.isFinite(z)) {
        blob.position.x = x;
        blob.position.z = z;
        invalidate();
      }
    },
    getQuality: () => ({
      pixelRatio, shadows: renderer.shadowMap ? renderer.shadowMap.enabled : true, dropped: [...quality.dropped], reducedMotion: reducedMotion(),
    }),
    get reducedMotion() {
      return reducedMotion();
    },
    get paused() {
      return isPaused();
    },
    get frameScheduled() {
      return scheduled;
    },
    get size() {
      return { ...size };
    },
    dispose,
  };
}
