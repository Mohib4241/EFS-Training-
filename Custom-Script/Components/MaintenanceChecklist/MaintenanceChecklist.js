import MachineComponent from '../Shared/MachineComponent.js';
import Store from '../Shared/Store.js';
import Lifecycle from '../Shared/Lifecycle.js';
import AppConfig from '../../Config/AppConfig.js';
import { $ } from '../../Utils/jq.js';
import { prefersReducedMotion } from '../../Utils/DOMUtils.js';
import { MODES, TASK_KINDS, TEXT } from './MaintenanceChecklistConfig.js';
import { createInitialState, createReducer, snapshot } from './MaintenanceChecklistState.js';
import { buildPlans } from './TaskPlan.js';
import LessonPlayer from './LessonPlayer.js';
import PracticePanel from './PracticePanel.js';
import InspectionPanel from '../Shared/InspectionPanel.js';
import { openStage, resolveStage } from './StageLoader.js';
import { buildLayout, paintHeader, paintLesson, paintModes, paintTabs, setLessonStatus } from './ChecklistView.js';

/**
 * The Maintenance Checklist screen of one machine: a tab for each task, then for the open task a lesson (frames played on a stage, with
 * captions) and a practice. Practice stays locked until the lesson was watched to the end; lesson progress and practice progress are
 * kept apart in the state (MaintenanceChecklistState.js).
 *
 *   new MaintenanceChecklist({ machine, maintenance, ctx, ...options })      mount($host)      destroy()
 * options (all optional):
 *   progress          what snapshot() returned earlier, to continue where the learner stopped
 *   onProgress        (snapshot) called after every change of progress
 *   onPart            (partId | null) the part an inspection task wants looked at now (machine pages light it on their 3D model)
 *   clock             { now(), every(callback, ms) } for the lesson player (tests inject a fake clock)
 *   loadStage         () => Promise<{default: createStage}> replaces the import of Stage/VacuumStage.js
 *   loadScene         () => Promise<{default: model}> the machine's own 3D model for its inspection tasks (Config/MachineRegistry.js
 *                     `scene`). Without it the inspection tasks are shown as written steps
 *   loadInspectionStage  () => Promise<{default: createStage}> replaces the import of Stage/InspectionStage.js
 *   supportsWebGL     () => boolean
 *   reducedMotion     boolean, default: the browser setting
 */
export default class MaintenanceChecklist extends MachineComponent {
  #plans = [];
  #root = null;
  #token = 0;
  #openId = null;
  #opening = Promise.resolve();
  #session = null;
  #player = null;
  #stage = null;
  #panel = null;
  #stageKind = null;
  #lastMode = null;
  #shownPractice = null;

  get plans() {
    return this.#plans;
  }

  get player() {
    return this.#player;
  }

  get stageKind() {
    return this.#stageKind;
  }

  /** Resolves when the open task has its player and stage (the 3D stage may take a moment to load). */
  whenReady() {
    return this.#opening;
  }

  snapshot() {
    return snapshot(this.store.getState());
  }

  createStore() {
    this.#plans = buildPlans(this.options.maintenance);
    let progress = this.options.progress ?? null;
    const initial = () => {
      const saved = progress;
      progress = null; // only the first state continues from saved progress; reset() starts clean
      return createInitialState(this.#plans, { machineId: this.options.maintenance.machineId, progress: saved });
    };
    return new Store(createReducer(this.#plans), initial);
  }

  buildDom() {
    this.#root = buildLayout(this.$host, this.#plans);
  }

  async createScene() {
    this.#opening = this.#openTask(this.store.getState().selected);
    await this.#opening;
  }

  bindEvents() {
    const $host = this.#root;
    this.lifecycle.on($host, 'click', '[data-task]', (event) => this.#dispatch({ type: 'task/select', id: $(event.currentTarget).attr('data-task') }));
    this.lifecycle.on($host, 'click', '[data-mode]', (event) => this.#dispatch({ type: 'mode/set', mode: $(event.currentTarget).attr('data-mode') }));
    this.lifecycle.on($host, 'click', '[data-lesson="toggle"]', () => this.#lesson((player) => (player.state.ended ? player.replay() : player.toggle())));
    this.lifecycle.on($host, 'click', '[data-lesson="replay"]', () => this.#lesson((player) => player.replay()));
    this.lifecycle.on($host, 'click', '[data-lesson="previous"]', () => this.#lesson((player) => player.previous()));
    this.lifecycle.on($host, 'click', '[data-lesson="next"]', () => this.#lesson((player) => player.next()));
    this.lifecycle.on($host, 'click', '[data-lesson="try"]', () => this.#dispatch({ type: 'mode/set', mode: MODES.PRACTICE }));
    this.lifecycle.on($host, 'click', '[data-lesson="full"]', (event) => this.#toggleFullScreen($(event.currentTarget)));
    this.lifecycle.on($host, 'input', '[data-lesson="seek"]', (event) => this.#lesson((player) => player.seek(Number(event.currentTarget.value))));
    this.lifecycle.on($host, 'change', '[data-lesson="captions"]', (event) => this.#lesson((player) => player.setCaptions(event.currentTarget.checked)));
    this.lifecycle.on($host, 'change', '[data-lesson="speed"]', (event) => this.#lesson((player) => player.setSpeed(Number(event.currentTarget.value))));
    this.lifecycle.add(this.store.subscribe((state) => this.options.onProgress?.(snapshot(state))));
  }

  // ---- state in, DOM out ----
  render(state) {
    if (!this.#root) {
      return;
    }
    const plan = this.#plans.find((item) => item.id === state.selected);
    paintTabs(this.#root, state);
    paintHeader(this.#root, plan);
    paintModes(this.#root, state);
    if (state.selected !== this.#openId && !this.lifecycle.destroyed) {
      this.#opening = this.#openTask(state.selected).catch((error) => console.error('Could not open the maintenance task', error));
    }
    this.#syncStage(state);
  }

  /** Show the stage over the whole screen, or give the screen back. Browsers that cannot do it leave the button without effect. */
  #toggleFullScreen($button) {
    const stage = this.#root.find('[data-role="stage"]').get(0);
    const doc = stage?.ownerDocument;
    if (!stage || !doc || typeof stage.requestFullscreen !== 'function') {
      return;
    }
    const leaving = doc.fullscreenElement === stage;
    const result = leaving ? doc.exitFullscreen?.() : stage.requestFullscreen();
    $button.text(leaving ? TEXT.fullScreen : TEXT.exitFullScreen);
    result?.catch?.(() => $button.text(TEXT.fullScreen));
  }

  #dispatch(action) {
    const result = this.store.dispatch(action);
    if (!result.ok) {
      setLessonStatus(this.#root, result.reason);
    }
    return result;
  }

  #lesson(command) {
    if (!this.#player) {
      return;
    }
    setLessonStatus(this.#root, '');
    const result = command(this.#player);
    if (!result.ok) {
      setLessonStatus(this.#root, result.reason);
    }
  }

  /** Keep the stage in step with the mode and the practice state. */
  #syncStage(state) {
    const stage = this.#stage;
    if (!stage || state.selected !== this.#openId) {
      return;
    }
    const practicing = state.mode === MODES.PRACTICE;
    if (practicing !== this.#lastMode) {
      this.#lastMode = practicing;
      if (practicing) {
        this.#player?.pause();
      }
      stage.setPracticeEnabled(practicing);
    }
    const practice = state.tasks[state.selected].practice;
    if (practice !== this.#shownPractice) {
      this.#shownPractice = practice;
      stage.setPracticeState?.(practice);
    }
  }

  // ---- one open task: its lesson player, stage and practice panel ----
  async #openTask(id) {
    const token = ++this.#token;
    this.#closeTask();
    this.#openId = id;
    const plan = this.#plans.find((item) => item.id === id);
    const session = new Lifecycle();
    this.#session = session;
    this.lifecycle.add(() => session.destroy());
    const $stage = this.#root.find('[data-role="stage"]').empty();
    this.#lastMode = null;
    this.#shownPractice = null;

    this.#player = new LessonPlayer({
      frames: plan.frames,
      lifecycle: session,
      clock: this.options.clock,
      reducedMotion: this.options.reducedMotion ?? prefersReducedMotion(AppConfig.reducedMotionQuery),
      initial: this.store.getState().tasks[id].lesson,
      onFrame: (frame, index) => {
        this.#stage?.seek(index);
        this.store.dispatch({ type: 'lesson/progress', task: id, index });
      },
      onChange: (lesson) => this.#lessonChanged(id, lesson),
    });
    this.#buildPractice(plan, session);
    paintLesson(this.#root, this.#player);

    const { loadScene } = this.options;
    const resolved = await resolveStage(plan, {
      loadVacuumStage: this.options.loadStage, loadInspectionStage: this.options.loadInspectionStage, loadScene, supportsWebGL: this.options.supportsWebGL,
    });
    if (token !== this.#token || this.lifecycle.destroyed) {
      return;
    }
    const stageOptions = { $host: $stage, task: plan, frames: plan.frames, lifecycle: session, ctx: this.ctx, machine: this.machine, loadScene };
    const opened = await openStage(plan, stageOptions, resolved);
    if (token !== this.#token || this.lifecycle.destroyed) {
      opened.stage.destroy();
      return;
    }
    this.#stage = opened.stage;
    this.#stageKind = opened.kind;
    this.#root.attr('data-stage', opened.kind);
    session.add(() => opened.stage.destroy());
    opened.stage.onPracticeEvent(({ action }) => this.#practiceFromStage(id, action));
    opened.stage.setSpeed?.(this.#player.state.speed);
    opened.stage.setCaptions?.(this.#player.state.captions);
    opened.stage.seek(this.#player.position.index);
    this.#syncStage(this.store.getState());
  }

  #closeTask() {
    this.#session?.destroy();
    this.#session = null;
    this.#player = null;
    this.#stage = null;
    this.#panel = null;
    this.#stageKind = null;
  }

  #lessonChanged(id, lesson) {
    if (lesson.watched && !this.store.getState().tasks[id].lesson.watched) {
      this.store.dispatch({ type: 'lesson/watched', task: id });
      setLessonStatus(this.#root, TEXT.unlockedHint);
    }
    if (this.#stage) {
      this.#stage.setSpeed?.(lesson.speed);
      this.#stage.setCaptions?.(lesson.captions);
      if (lesson.playing) {
        this.#stage.play();
      } else {
        this.#stage.pause();
      }
    }
    paintLesson(this.#root, this.#player);
  }

  #buildPractice(plan, session) {
    const id = plan.id;
    const store = this.store;
    let last = store.getState().tasks[id].practice;
    const controller = {
      getState: () => store.getState().tasks[id].practice,
      dispatch: (action) => store.dispatch({ type: 'practice/act', task: id, action }),
      reset: () => store.dispatch({ type: 'practice/reset', task: id }),
      subscribe: (callback) => store.subscribe((state) => {
        if (state.tasks[id].practice !== last) {
          last = state.tasks[id].practice;
          callback(last);
        }
      }),
    };
    const $host = this.#root.find('[data-role="practice"]');
    this.#panel = plan.kind === TASK_KINDS.INSPECTION
      ? new InspectionPanel({ $host, task: plan, lifecycle: session, controller, onPart: this.options.onPart })
      : new PracticePanel({ $host, plan, lifecycle: session, controller });
  }

  #practiceFromStage(id, action) {
    const result = this.store.dispatch({ type: 'practice/act', task: id, action });
    if (!result.ok) {
      this.#panel?.showRefusal(result.reason);
    }
  }

  onDestroy() {
    this.#token += 1;
    this.#closeTask();
    this.#root = null;
  }
}
