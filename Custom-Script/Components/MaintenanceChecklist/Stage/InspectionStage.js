import { clamp } from '../../../Utils/Validation.js';
import Lifecycle from '../../Shared/Lifecycle.js';
import { loadThree } from '../../Shared/ThreeLoader.js';
import { createRig } from '../../Shared/ThreeRig.js';
import { createOrbitCamera } from '../../Shared/OrbitCamera.js';
import { createPartPicker } from '../../Shared/PartPicker.js';
import { initialPractice, practiceInstruction, reducePractice } from '../HardPractice.js';
import { isRejected } from '../Tasks/Common.js';
import { buildInspectionDom, paintCard } from './InspectionDom.js';
import {
  flySeconds, focusDistance, lessonCard, lessonLook, practiceCard, practiceLook, primaryAction, standBack,
} from './InspectionLook.js';

/**
 * The 3D stage of the inspection tasks (the six Hard Services machines and the scrubber dryer). It shows the machine's OWN teaching
 * model and keeps the stage contract (StageContract.js): play() pause() seek(index) setPracticeEnabled(bool) onPracticeEvent(cb)
 * destroy(), and also setPracticeState(state), setSpeed(value) and setCaptions(bool).
 *
 * Lesson: for each frame the part the frame is about is lit, the camera flies to it, the amber concern marker shows on the finding
 * frame (the last one), "isolate" shows the whole machine, and a small caption card sits on the stage ("Guided lesson 3 / 5", the
 * title, the text). A part behind the shell makes the shell see-through. Practice: the same model, the lit part is the next one the
 * rules ask for; the learner taps it, or presses Enter or the button on the stage, to record it. Every action is checked with the
 * practice rules first, so a wrong tap is explained here and never reaches the practice state. The buttons beside the stage still work.
 *
 * What the 3D does: it draws only when something changes (the rig), stops when the stage is off screen or the tab is hidden, flies
 * the camera in 0.7 s divided by the lesson speed, and under reduced motion it jumps instead of flying and nothing pulses.
 * Everything started is on `lifecycle`; destroying it frees the renderer, the scene and every listener.
 *
 * createInspectionStage({ $host, task, frames, lifecycle, machine, loadScene }, deps?) -> Promise<Stage>
 *   machine     the machine DTO (Data/Machines/<id>.json)
 *   loadScene   () => Promise<{ default: model definition }>, from Config/MachineRegistry.js (see Models/InspectionModel.js)
 *   deps        tests only: { loadThree, createRenderer, env, createCanvas } replace the Three.js loader, the WebGL renderer, the browser
 *               services of the rig and the canvas maker of the scene
 * The stage also has snapshot() (what is on screen), pickPart(id) (what a tap on that part does), and rig, scene, model, orbit, picker.
 */
const ORBIT_LIMITS = ['minDistance', 'maxDistance', 'minElevation', 'maxElevation', 'keyStep', 'keyZoom'];

const orbitOptions = (camera) => ({
  pose: { ...camera.pose, target: [...camera.pose.target] },
  ...Object.fromEntries(ORBIT_LIMITS.filter((key) => Number.isFinite(camera[key])).map((key) => [key, camera[key]])),
  autoOrbit: false,
});

const inertStage = () => ({
  play() {}, pause() {}, seek() {}, setSpeed() {}, setCaptions() {}, setPracticeEnabled() {}, setPracticeState() {}, onPracticeEvent: () => () => {}, destroy() {}, snapshot: () => ({ destroyed: true }),
});

export async function createInspectionStage({
  $host, task, frames, lifecycle, machine, loadScene,
}, deps = {}) {
  if (!Array.isArray(frames) || frames.length === 0) {
    throw new RangeError('The 3D stage needs the lesson frames of the task');
  }
  if (typeof loadScene !== 'function') {
    throw new TypeError('The inspection stage needs the scene loader of the machine');
  }
  const own = new Lifecycle();
  lifecycle.add(() => own.destroy());
  const dom = buildInspectionDom($host, { task, machine });
  own.add(() => dom.$root.remove());
  const canvas = dom.$canvas.get(0);

  try {
    const THREE = await (deps.loadThree ?? loadThree)();
    const definition = (await loadScene())?.default;
    if (own.destroyed) {
      return inertStage();
    }
    if (typeof definition?.create !== 'function') {
      throw new TypeError('The machine has no 3D inspection model');
    }

    // ---- the 3D world: the studio, the machine's own scene, an orbit camera, a part picker -----------------------------
    const { camera } = definition;
    const rig = createRig(THREE, {
      canvas, lifecycle: own, createRenderer: deps.createRenderer, env: deps.env, ...(definition.bounds ? { bounds: definition.bounds } : {}),
    });
    const createCanvas = deps.createCanvas === undefined ? () => canvas.ownerDocument.createElement('canvas') : deps.createCanvas;
    const model = definition.create(THREE, { machine, createCanvas });
    own.add(() => model.dispose());
    rig.scene.add(model.scene.root);
    rig.trackFloor([...model.scene.parts.values()]);
    const orbit = createOrbitCamera(THREE, { rig, element: canvas, lifecycle: own, ...orbitOptions(camera) });
    const home = { target: [...camera.pose.target], distance: camera.pose.distance };
    let lastAspect = rig.camera.aspect; // the shape the first aim() used; a later change re-aims (see the frame loop)

    // ---- what is shown ---------------------------------------------------------------------------------------------------
    let mode = 'lesson';
    let frameIndex = 0;
    let playing = false;
    let speed = 1;
    let captions = true;
    let practice = initialPractice(task);
    let callback = null;
    const reduced = () => rig.reducedMotion;
    const hint = (text) => dom.$hint.text(text);

    /** Fly (or, with reduced motion or `instant`, jump) to the target of the current look, or back to the whole machine. */
    function aim(instant = false) {
      const { target } = model.look;
      const spot = target ? model.focusOf(target) : null;
      const back = standBack(rig.camera.aspect);
      const options = { duration: instant ? 0 : flySeconds(speed, reduced()) };
      if (spot) {
        orbit.flyTo(spot.point, focusDistance(camera, spot.radius) * back, options);
      } else {
        orbit.flyTo(home.target, home.distance * back, options);
      }
    }

    function paintChrome() {
      dom.$card.prop('hidden', mode === 'lesson' && !captions);
      const next = mode === 'practice' ? primaryAction(task, practice) : null;
      if (!next && canvas.ownerDocument.activeElement === dom.$act.get(0)) {
        canvas.focus({ preventScroll: true });
      }
      dom.$act.text(next?.label ?? '').prop('hidden', !next);
    }

    function present(look, card) {
      if (own.destroyed) {
        return;
      }
      model.show(look);
      aim();
      paintCard(dom, card);
      paintChrome();
      rig.invalidate();
    }

    const showLesson = () => present(lessonLook(frames, frameIndex), lessonCard(frames, frameIndex));
    const showPractice = () => present(practiceLook(task, practice), practiceCard(task, practice, practiceInstruction(task, practice)));

    // ---- practice: pick the lit part, or press the button or Enter ---------------------------------------------------------
    function perform(action) {
      const next = reducePractice(practice, action, task);
      if (isRejected(next)) {
        hint(next.reason);
        return { ok: false, reason: next.reason };
      }
      hint('');
      callback?.({ action });
      return { ok: true };
    }

    function actPrimary() {
      const next = mode === 'practice' ? primaryAction(task, practice) : null;
      if (!next) {
        hint(mode === 'practice' && !practice.complete ? 'Choose how to respond in the panel below.' : '');
        return { ok: false };
      }
      return perform(next.action);
    }

    /** What a tap on a part does: in practice it records that part (the rules refuse a wrong one with a reason); in the lesson it names it. */
    function pickPart(id) {
      if (typeof id !== 'string' || id === '') {
        return { ok: false };
      }
      if (mode === 'practice') {
        return perform({ type: 'check', id });
      }
      hint(machine?.parts?.find((part) => part.id === id)?.name ?? '');
      return { ok: true };
    }

    createPartPicker(THREE, {
      rig, element: canvas, lifecycle: own, pickables: () => model.scene.pickables, root: model.scene.root, onSelect: (id) => pickPart(id),
    });
    own.listen(canvas, 'keydown', (event) => {
      if (mode === 'practice' && !event.ctrlKey && !event.metaKey && !event.altKey && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        actPrimary();
      }
    });
    own.on(dom.$act, 'click', () => actPrimary());

    // ---- the frame loop (runs only while something moves) ------------------------------------------------------------------
    rig.onFrame((dt, time, { reduced: still }) => {
      const aspect = rig.camera.aspect;
      if (Math.abs(aspect - lastAspect) > 0.02) {
        lastAspect = aspect; // the stage changed shape (a phone turned, the panels opened): frame the same thing again
        aim(true);
      }
      return model.update(dt, { reduced: still, time });
    });

    // ---- the stage contract ----------------------------------------------------------------------------------------------
    const stage = {
      play() {
        if (!own.destroyed && !playing) {
          playing = true;
          dom.$root.attr('data-playing', 'true');
        }
      },
      pause() {
        if (playing) {
          playing = false;
          dom.$root.removeAttr('data-playing');
        }
      },
      seek(index) {
        if (!Number.isInteger(index)) {
          return;
        }
        frameIndex = clamp(index, 0, frames.length - 1);
        if (mode === 'lesson') {
          showLesson();
        }
      },
      setSpeed(value) {
        if (Number.isFinite(value) && value > 0) {
          speed = value;
        }
      },
      setCaptions(on) {
        captions = Boolean(on);
        paintChrome();
      },
      setPracticeEnabled(enabled) {
        const next = enabled ? 'practice' : 'lesson';
        if (next === mode || own.destroyed) {
          return;
        }
        mode = next;
        stage.pause();
        hint('');
        dom.$root.attr('data-mode', mode);
        if (enabled) {
          showPractice();
        } else {
          showLesson();
        }
      },
      setPracticeState(state) {
        if (state === practice) {
          return;
        }
        practice = state;
        if (mode === 'practice') {
          hint('');
          showPractice();
        }
      },
      onPracticeEvent(listener) {
        callback = listener;
        return () => {
          if (callback === listener) {
            callback = null;
          }
        };
      },
      destroy() {
        callback = null;
        own.destroy();
      },
      pickPart,
      /** What is on screen, for tests and debugging. */
      snapshot: () => ({
        mode,
        frameIndex,
        playing,
        speed,
        captions,
        reduced: reduced(),
        paused: rig.paused,
        look: { ...model.look },
        hint: dom.$hint.text(),
        card: {
          step: dom.$step.text(), title: dom.$title.text(), body: dom.$body.text(), tip: dom.$tip.text(), hidden: dom.$card.prop('hidden'),
        },
        action: dom.$act.prop('hidden') ? null : dom.$act.text(),
        pose: orbit.getPose(),
      }),
      rig,
      scene: model.scene,
      model,
      orbit,
    };
    showLesson();
    return stage;
  } catch (error) {
    own.destroy();
    throw error;
  }
}

export default function createStage(options) {
  return createInspectionStage(options);
}
