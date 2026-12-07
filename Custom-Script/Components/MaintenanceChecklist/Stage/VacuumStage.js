import { $ } from '../../../Utils/jq.js';
import { el } from '../../../Utils/DOMUtils.js';
import Lifecycle from '../../Shared/Lifecycle.js';
import { loadThree } from '../../Shared/ThreeLoader.js';
import { createRig } from '../../Shared/ThreeRig.js';
import { initialPractice, practiceActions, practiceStepIndex, reducePractice } from '../PracticeState.js';
import { isRejected } from '../Tasks/Common.js';
import { buildDemo, sampleDemo, scripts, staticTime } from './DemoSampler.js';
import { cameraPose, fitFocus, glideFocus, isPhone, resolveFocus } from './StageLayout.js';
import { createStageHands } from './StageHands.js';
import { createPracticeInteraction } from './PracticeInteraction.js';
import { buildStageDom, paintStepTiles } from './StageDom.js';
import { createWorld } from './StagePicking.js';
import VacuumScene, { buildRoom } from './StageScene.js';

/**
 * The 3D lesson stage of the vacuum maintenance tasks. It keeps the stage contract (StageContract.js):
 *   play() pause() seek(index) setPracticeEnabled(bool) onPracticeEvent(cb) destroy()  and  setPracticeState(state)
 *
 * Lesson: two animated hands show each frame of the task over the machine; the picture is a pure function of the frame and the time
 * since the frame started (DemoSampler.js), and it runs only while the lesson plays. Reduced motion: no motion, each frame is shown as one
 * still picture of its action. Practice: the learner drags the plug and the head, presses the clips (mouse, touch or pen), or uses the
 * buttons and keys under the model; every action is checked with the practice reducers first and a wrong one is refused with the reason.
 * The camera frames each step; on a narrow stage the machine stays in view and the steps are small numbered tiles in one row.
 *
 * The scene of each task is a TaskScene (TaskScene.js). Register one with registerTaskScene(taskId, load); a task with none uses the
 * shared VacuumScene, so the stage always works.
 */
const SCENES = new Map();
SCENES.set('bag', () => import('./Tasks/BagTask.js'));

/** load: () => Promise<{ default: class extends TaskScene }>. Registering the same task again replaces it. */
export function registerTaskScene(taskId, load) {
  if (typeof taskId !== 'string' || taskId === '' || typeof load !== 'function') {
    throw new TypeError('registerTaskScene(taskId, load) needs a task id and a loader function');
  }
  SCENES.set(taskId, load);
}

registerTaskScene('filter', () => import('./Tasks/FilterTask.js'));
registerTaskScene('wet-filter', () => import('./Tasks/WetFilterTask.js'));
registerTaskScene('terminals', () => import('./Tasks/TerminalsTask.js'));

async function sceneFor(task) {
  const load = SCENES.get(task.id);
  const module = load ? await load() : null;
  return module?.default ?? VacuumScene;
}

const MAX_FRAME_S = 0.25;
const SHADOW_BOUNDS = { l: -1.5, r: 1.5, t: 1.5, b: -1.5 };

const inertStage = () => ({
  play() {}, pause() {}, seek() {}, setSpeed() {}, setPracticeEnabled() {}, setPracticeState() {}, onPracticeEvent: () => () => {}, destroy() {}, snapshot: () => ({ destroyed: true }),
});

/**
 * createVacuumStage({ $host, task, frames, lifecycle, ctx }, deps?) -> Promise<Stage>
 * deps (tests): { loadThree, createRenderer, env } replace the Three.js loader, the WebGL renderer and the browser services of the rig.
 * The stage also has snapshot() (what is on screen: mode, frame, playing, layout, hands, held part), `rig` and `scene`, for tests and debugging.
 */
export async function createVacuumStage({ $host, task, frames, lifecycle }, deps = {}) {
  if (!Array.isArray(frames) || frames.length === 0) {
    throw new RangeError('The 3D stage needs the lesson frames of the task');
  }
  const own = new Lifecycle();
  lifecycle.add(() => own.destroy());

  // ---- markup ---------------------------------------------------------------------------------------------------------
  const { $root, $view, $canvas, $tiles, $hint, $actions } = buildStageDom($host, task);
  own.add(() => $root.remove());
  const canvas = $canvas.get(0);

  try {
    const THREE = await (deps.loadThree ?? loadThree)();
    const SceneClass = await sceneFor(task);
    if (own.destroyed) {
      return inertStage();
    }

    // ---- the 3D world -------------------------------------------------------------------------------------------------
    const rig = createRig(THREE, { canvas, lifecycle: own, createRenderer: deps.createRenderer, env: deps.env, bounds: SHADOW_BOUNDS });
    buildRoom(THREE, rig);
    const scene = new SceneClass({ task });
    scene.mount(THREE, rig.scene, rig.tracker);
    own.add(() => scene.dispose());
    const hands = createStageHands(THREE, { parent: rig.scene, tracker: rig.tracker });
    const helpers = { scripts, anchorAt: (part, place) => scene.anchorAt(part, place), places: (state) => scene.placesFor(state) };
    const demo = buildDemo(frames, { script: (frame) => scene.script(frame, helpers) });
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();

    // ---- what is shown --------------------------------------------------------------------------------------------------
    let mode = 'lesson';
    let frameIndex = 0;
    let playing = false;
    let elapsed = 0; // milliseconds since the current frame started (lesson)
    let speed = 1; // lesson speed: the picture runs at this multiple of real time, like the lesson clock
    let practiceState = initialPractice(task);
    let lastState = null;
    let heldPart = null;
    let phone = false;
    let aspect = 0;
    let goal = fitFocus('wide');
    let now = goal;
    let lastStamp = 0;
    let callback = null;
    let refocus = false;
    const reduced = () => rig.reducedMotion;

    const setFocus = (focus, instant) => {
      goal = fitFocus(focus, { phone });
      if (instant || reduced()) {
        now = resolveFocus(goal);
      }
      rig.invalidate();
    };
    function applyCamera() {
      const pose = cameraPose(now, rig.camera.aspect);
      rig.camera.position.set(...pose.eye);
      rig.camera.lookAt(...pose.look);
      rig.camera.updateMatrixWorld(true);
      aspect = rig.camera.aspect;
    }

    const paintTiles = (current) => paintStepTiles($tiles, task.steps, current, phone);

    function drawLesson() {
      const step = demo.steps[frameIndex];
      const sample = sampleDemo(demo, step.start + Math.min(elapsed, step.duration * 0.999999));
      if (sample.state !== lastState) {
        lastState = sample.state;
        scene.applyStep(sample.state, { instant: reduced() });
      }
      hands.apply(sample.hands);
      if (heldPart && heldPart !== sample.held?.part) {
        scene.hold(heldPart, null);
      }
      heldPart = sample.held?.part ?? null;
      if (sample.held) {
        scene.hold(sample.held.part, sample.held.anchor);
      }
      scene.showEffect(sample.effect);
    }

    function showLesson() {
      scene.setHighlight(null, null);
      lastState = null;
      const frame = frames[frameIndex];
      elapsed = reduced() ? staticTime(demo, frameIndex) - demo.steps[frameIndex].start : 0;
      setFocus(scene.focusFor(frame.from), false);
      paintTiles(frame.step ?? 0);
      drawLesson();
      rig.invalidate();
    }

    function renderActions() {
      $actions.empty().prop('hidden', mode !== 'practice');
      if (mode !== 'practice') {
        return;
      }
      practiceActions(task, practiceState).forEach((item, i) => {
        $actions.append(el('button', { type: 'button', class: 'button button-ghost mc-3d-action', 'data-index': i, 'data-done': item.done ? 'true' : null }, `${i + 1}. ${item.label}`));
      });
      if (refocus) {
        refocus = false;
        ($actions.find('button').get(0) ?? canvas).focus();
      }
    }

    function showPractice() {
      hands.hide();
      lastState = null;
      scene.applyStep(practiceState, { instant: reduced() });
      scene.setHighlight(scene.targetPart(practiceState), scene.targetZone(practiceState));
      setFocus(scene.focusFor(practiceState), false);
      paintTiles(practiceStepIndex(task, practiceState));
      renderActions();
      $hint.text('');
      rig.invalidate();
    }

    // ---- the practice interaction ---------------------------------------------------------------------------------------
    const world = createWorld(THREE, { canvas, rig, scene, raycaster, ndc });
    const interaction = createPracticeInteraction({
      scene,
      world,
      getState: () => practiceState,
      getActions: () => practiceActions(task, practiceState),
      validate: (action) => {
        const next = reducePractice(practiceState, action, task);
        return isRejected(next) ? { ok: false, reason: next.reason } : { ok: true };
      },
      emit: (action) => {
        refocus = true;
        callback?.({ action });
      },
      hint: (text) => $hint.text(text),
    });
    own.add(() => interaction.cancel());

    const local = (event) => {
      const rect = canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    own.listen(canvas, 'pointerdown', (event) => {
      if (mode !== 'practice' || event.isPrimary === false || (event.pointerType === 'mouse' && event.button !== 0)) {
        return;
      }
      if (interaction.pointerDown(event.pointerId, local(event))) {
        canvas.setPointerCapture?.(event.pointerId);
        event.preventDefault();
        rig.invalidate();
      }
    });
    own.listen(canvas, 'pointermove', (event) => {
      if (mode === 'practice' && interaction.pointerMove(event.pointerId, local(event))) {
        rig.invalidate();
      }
    });
    const finish = (event) => {
      if (mode !== 'practice') {
        return;
      }
      canvas.releasePointerCapture?.(event.pointerId);
      interaction.pointerUp(event.pointerId, local(event));
      rig.invalidate();
    };
    own.listen(canvas, 'pointerup', finish);
    own.listen(canvas, 'pointercancel', (event) => {
      interaction.pointerCancel(event.pointerId);
      rig.invalidate();
    });
    own.listen(canvas, 'keydown', (event) => {
      if (mode !== 'practice' || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      if (event.key === 'Escape') {
        interaction.cancel();
        rig.invalidate();
        return;
      }
      if (interaction.keyboard(event.key).kind !== 'none') {
        event.preventDefault();
      }
    });
    own.on($actions, 'click', 'button', (event) => {
      const item = practiceActions(task, practiceState)[Number($(event.currentTarget).attr('data-index'))];
      if (item) {
        interaction.act(item.action);
      }
    });

    // ---- the frame loop (runs only while something moves) ---------------------------------------------------------------
    rig.onFrame((dt, time, { reduced: still }) => {
      const wall = lastStamp ? Math.min(MAX_FRAME_S, (time - lastStamp) / 1000) : 1 / 60;
      lastStamp = time;
      const narrow = isPhone($view.width());
      if (narrow !== phone) {
        phone = narrow;
        $root.attr('data-layout', phone ? 'phone' : 'wide');
        paintTiles(mode === 'practice' ? practiceStepIndex(task, practiceState) : frames[frameIndex].step ?? 0);
        setFocus(mode === 'practice' ? scene.focusFor(practiceState) : scene.focusFor(frames[frameIndex].from), true);
      }
      let moving = false;
      const step = demo.steps[frameIndex];
      if (mode === 'lesson' && playing && !still && elapsed < step.duration) {
        elapsed = Math.min(step.duration, elapsed + wall * 1000 * speed);
        drawLesson();
        moving = elapsed < step.duration;
      }
      const glide = glideFocus(now, goal, dt, still);
      now = glide.focus;
      if (glide.moving || aspect !== rig.camera.aspect) {
        applyCamera();
      }
      moving = scene.update(dt, time, still) || glide.moving || moving;
      if (!moving) {
        lastStamp = 0;
      }
      return moving;
    });

    // ---- the stage contract ---------------------------------------------------------------------------------------------
    const stage = {
      play() {
        if (mode !== 'lesson' || reduced()) {
          return;
        }
        const step = demo.steps[frameIndex];
        if (elapsed >= step.duration) {
          elapsed = 0;
        }
        playing = true;
        $root.attr('data-playing', 'true');
        rig.invalidate();
      },
      pause() {
        playing = false;
        $root.removeAttr('data-playing');
      },
      seek(index) {
        if (!Number.isInteger(index)) {
          return;
        }
        frameIndex = Math.min(frames.length - 1, Math.max(0, index));
        if (mode === 'lesson') {
          showLesson();
        }
      },
      setSpeed(value) {
        if (Number.isFinite(value) && value > 0) {
          speed = value;
        }
      },
      setPracticeEnabled(enabled) {
        const next = enabled ? 'practice' : 'lesson';
        if (next === mode) {
          return;
        }
        interaction.cancel();
        mode = next;
        playing = false;
        $root.attr('data-mode', mode).removeAttr('data-playing');
        $hint.text('');
        if (enabled) {
          showPractice();
        } else {
          renderActions();
          showLesson();
        }
      },
      setPracticeState(state) {
        practiceState = state;
        if (mode === 'practice') {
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
        own.destroy();
      },
      /** What is on screen, for tests and debugging. */
      snapshot: () => ({
        mode, frameIndex, playing, elapsed, layout: phone ? 'phone' : 'wide', reduced: reduced(), hands: hands.visible, held: heldPart, speed,
        focus: { c: [...goal.c], w: goal.w, h: goal.h }, highlight: scene.highlight, hint: $hint.text(),
      }),
      rig,
      scene,
    };
    showLesson();
    now = resolveFocus(goal);
    applyCamera();
    return stage;
  } catch (error) {
    own.destroy();
    throw error;
  }
}

export default function createStage(options) {
  return createVacuumStage(options);
}
