import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';
import MachineComponent from '../Shared/MachineComponent.js';
import Store from '../Shared/Store.js';
import MachineShell from '../Shared/MachineShell.js';
import TeardownControls from '../Shared/TeardownControls.js';
import LayerDock from '../Shared/LayerDock.js';
import PartNotes from '../Shared/PartNotes.js';
import Tooltip from '../Shared/Tooltip.js';
import Modal from '../Shared/Modal.js';
import Guide from '../Shared/Guide.js';
import KeyboardShortcuts, { machineShortcuts } from '../Shared/KeyboardShortcuts.js';
import { layerList } from '../Shared/Layers.js';
import { createReducer, createInitialState, faultParts } from './MultimeterState.js';
import { connectionIssue } from './MultimeterModel.js';
import { LOOK, MOTION, STEP_PERCENT } from './MultimeterConfig.js';
import { createMultimeterStage } from './MultimeterStage.js';
import MultimeterPanels from './MultimeterPanels.js';
import MultimeterInspection from './MultimeterInspection.js';

const CAMERA_BUTTONS = Object.freeze([
  ['zoom-in', '+', 'Zoom in', 'Zoom in (plus key)'],
  ['zoom-out', '−', 'Zoom out', 'Zoom out (minus key)'],
  ['reset', 'Reset', 'Reset camera', 'Reset the camera (0 key)'],
  ['focus', 'Focus', 'Focus on the selected part', 'Fly the camera to the selected part'],
  ['keys', '?', 'Keyboard and touch help', 'Keyboard and touch help'],
]);

const HELP_ROWS = Object.freeze([
  ['Arrow Up / Arrow Down', 'Open or close the meter by 5 per cent'],
  ['Home / End', 'Assemble or fully explode'],
  ['R', 'Reset the whole page'],
  ['F', 'Open or close Parts & controls'],
  ['Escape', 'Clear the selected part, then close the panel'],
  ['In the 3D view', 'Arrow keys turn it, plus and minus zoom, 0 resets the camera'],
  ['Touch', 'Drag to turn, pinch to zoom, tap a part to select it'],
]);

/**
 * Digital multimeter lab. One authoritative state (MultimeterState.js) drives a procedural 3D teaching model (MultimeterScene.js
 * through MultimeterStage.js), the shared page parts (MachineShell, teardown slider, layer dock, parts list, fault finder,
 * experiment, quiz, guide, inspection) and the keyboard shortcuts. Everything started is on this.lifecycle.
 *
 * Options besides { machine, ctx }: createStage (async, replaces the 3D stage: tests, special hosts), stageOptions (extra options
 * for the stage, for example a fake renderer), maintenance (MaintenanceDto, otherwise ctx.data.getMaintenance), audioIndex,
 * guide (GuideDto) and narrator (Narrator overrides).
 */
export default class Multimeter extends MachineComponent {
  /** The page heading may take its own words from here (see EquipmentPage). */
  static look = LOOK;

  stage = null;
  shell = null;
  panels = null;
  guide = null;
  inspection = null;
  rendered = null;
  marked = '';
  unavailable = false;
  statusText = null;

  createStore() {
    return new Store(createReducer(this.machine), () => createInitialState(this.machine));
  }

  dispatch(action) {
    const result = this.store.dispatch(action);
    if (!result.ok) {
      this.shell.setStatus(result.reason);
    }
    return result;
  }

  buildDom() {
    const { machine, lifecycle } = this;
    this.shell = new MachineShell({
      $host: this.$host,
      lifecycle,
      machine,
      tiles: LOOK.tiles,
      caption: LOOK.caption,
      start: { label: 'Start measuring', activeLabel: 'Stop measuring', onToggle: (running) => this.#toggleRun(running) },
    });
    const { shell } = this;
    // "View inside", the experiment and the maintenance link are guide tiles over the stage; Inspect stays in the slim row.
    this.$viewInside = shell.tile('inside').$button.addClass('mm-inside').attr('aria-pressed', 'false');
    this.$inspect = el('button', { type: 'button', class: 'button button-ghost mm-inspect', 'aria-pressed': 'false' }, 'Inspect');
    shell.$operate.append(this.$inspect);

    this.$hover = el('div', { class: 'mm-hover', role: 'tooltip', hidden: true });
    this.$hover.append(el('strong', { class: 'mm-hover-name' }), el('span', { class: 'mm-hover-text' }));
    this.$flag = el('p', { class: 'mm-flag', hidden: true });
    this.$camera = el('div', { class: 'mm-camera', role: 'group', 'aria-label': 'Camera' });
    CAMERA_BUTTONS.forEach(([name, text, label]) => this.$camera.append(el('button', { type: 'button', class: 'mm-camera-button', 'data-camera': name, 'aria-label': label }, text)));
    shell.$stage.append(this.$hover, this.$flag, this.$camera);

    this.panels = new MultimeterPanels({ $host: shell.$panels, lifecycle, machine, handlers: this.#handlers() });
    this.teardown = new TeardownControls({ $host: shell.$teardown, lifecycle, onChange: (value) => this.dispatch({ type: 'opening', value }) });
    this.dock = new LayerDock({
      $host: shell.$dock, lifecycle, layers: layerList(machine.id, machine.parts), onChange: (hidden) => this.dispatch({ type: 'layers', hidden }),
    });
    this.notes = new PartNotes({ $host: shell.$stage, lifecycle, ms: MOTION.noteMs });
    this.tooltip = new Tooltip({ $container: shell.$stage, lifecycle });
    const tips = Object.fromEntries(CAMERA_BUTTONS.map(([name, , , tip]) => [name, tip]));
    this.$camera.find('button').each((_i, node) => {
      this.tooltip.attach($(node), tips[node.getAttribute('data-camera')]);
    });
  }

  #handlers() {
    return {
      onSelect: (id) => this.#choose(id, true),
      onHover: (id) => this.dispatch({ type: 'hover', id }),
      onView: (key, value) => this.dispatch({ type: 'view', key, value }),
      onConnect: (on) => {
        this.#assemble();
        this.dispatch({ type: 'connect', on });
      },
      onRun: (on) => {
        if (on) {
          this.#assemble();
          this.dispatch({ type: 'connect', on: true });
        }
        this.dispatch({ type: 'run', on });
      },
      onIsolate: () => this.dispatch({ type: 'isolate' }),
      onInput: (key, value) => this.dispatch({ type: 'input', key, value }),
      onInputsReset: (values) => Object.entries(values).forEach(([key, value]) => this.dispatch({ type: 'input', key, value })),
      onFault: (id) => this.dispatch({ type: 'fault', id }),
      onQuiz: (selected) => this.dispatch({ type: 'quiz/answer', selected }),
    };
  }

  async createScene() {
    const factory = this.options.createStage ?? createMultimeterStage;
    try {
      this.stage = await factory({
        $stage: this.shell.$stage,
        machine: this.machine,
        lifecycle: this.lifecycle,
        onSelect: (id) => this.#choose(id, false),
        onHover: (id, info) => this.#hover(id, info),
        ...(this.options.stageOptions ?? {}),
      });
    } catch (error) {
      console.warn('Multimeter 3D view unavailable', error);
      this.stage = null;
      this.unavailable = true;
      this.$camera.prop('hidden', true);
      this.shell.setStatus('The 3D view is not available on this device. The parts list and the experiment still work.');
    }
    await this.#mountInspection();
    await this.#mountGuide();
  }

  async #mountInspection() {
    let maintenance = this.options.maintenance ?? null;
    if (!maintenance && typeof this.ctx?.data?.getMaintenance === 'function') {
      try {
        maintenance = await this.ctx.data.getMaintenance(this.machine.id);
      } catch (error) {
        console.warn('Multimeter inspection data unavailable', error);
      }
    }
    this.inspection = new MultimeterInspection({
      $host: this.panels.$inspect,
      machine: this.machine,
      tasks: maintenance?.tasks ?? [],
      lifecycle: this.lifecycle,
      onPart: (part) => this.dispatch({ type: 'inspect/target', part }),
    });
  }

  async #mountGuide() {
    this.guide = new Guide({
      machine: this.machine,
      ctx: this.ctx,
      $host: this.shell.$guide,
      targets: {
        inside: () => this.$viewInside,
        startup: () => this.shell.tile('start').$item,
        maintenance: () => this.shell.tile('maintenance').$button,
        canvas: () => this.shell.$stage,
      },
      audioIndex: this.options.audioIndex ?? null,
      guide: this.options.guide ?? null,
      narrator: this.options.narrator ?? {},
      onFrame: (frame, phase) => this.#guideFrame(frame, phase),
      onTourStart: (kind) => {
        this.shell.closePanels();
        this.dispatch({ type: 'guide/start', kind });
        this.stage?.resetCamera();
      },
      onTourEnd: ({ interacted }) => this.dispatch({ type: 'guide/end', interacted: Boolean(interacted) }),
    });
    this.lifecycle.add(() => this.guide.destroy());
    try {
      await this.guide.mount();
    } catch (error) {
      console.warn('Multimeter guide unavailable', error);
    }
  }

  bindEvents() {
    const { lifecycle } = this;
    this.shortcuts = new KeyboardShortcuts({
      lifecycle,
      table: machineShortcuts({
        getOpening: () => this.store.getState().opening,
        setOpening: (value) => this.dispatch({ type: 'opening', value }),
        reset: () => this.reset(),
        toggleParts: () => this.shell.togglePanels(),
        escape: () => this.#escape(),
        step: STEP_PERCENT,
      }),
    });
    lifecycle.on(this.$camera, 'click', 'button', (event) => this.#camera($(event.currentTarget).attr('data-camera')));
    lifecycle.on(this.$viewInside, 'click', () => this.dispatch({ type: 'view', key: 'cutaway', value: !this.store.getState().cutaway }));
    lifecycle.on(this.$inspect, 'click', () => this.#toggleInspect());
  }

  render(state) {
    const prev = this.rendered;
    this.rendered = state;
    this.panels.sync(state, prev);
    this.teardown.setOpening(state.opening);
    this.dock.setHidden(state.hiddenLayers);
    this.shell.setRunning(state.running);
    this.$viewInside.attr('aria-pressed', String(state.cutaway)).text(state.cutaway ? 'View outside' : 'View inside');
    this.$inspect.attr('aria-pressed', String(state.inspect.on)).text(state.inspect.on ? 'End inspection' : 'Inspect');
    this.$camera.find('[data-camera="focus"]').prop('disabled', !state.selected);
    this.#paintStatus(state, prev);
    if (state.selected && state.selected !== prev?.selected) {
      const part = this.machine.parts.find((item) => item.id === state.selected);
      this.notes.pushNote(part.id, { title: part.name, eyebrow: part.group, text: part.body });
    }
    if (!state.selected && prev?.selected) {
      this.notes.clear();
    }
    this.#showStage(state, prev);
  }

  /** The flag says what is wrong with the set-up (wrong jack, resistance with the source on); the status line says what just happened. */
  #paintStatus(state, prev) {
    const issue = connectionIssue(state.inputs);
    this.$flag.text(issue ? `Check: ${issue}` : '').prop('hidden', !issue || state.inspect.on);
    const text = state.message || (issue ?? '');
    if (prev ? text !== this.statusText : !this.unavailable) {
      this.statusText = text;
      this.shell.setStatus(text);
    }
  }

  #showStage(state, prev) {
    if (!this.stage) {
      return;
    }
    this.stage.setState(state);
    const marked = [...faultParts(this.machine, state), ...(state.inspect.done && this.inspection?.concern ? [this.inspection.concern] : [])];
    if (marked.join() !== this.marked) {
      this.marked = marked.join();
      this.stage.highlight(marked);
      if (state.fault && state.fault !== prev?.fault) {
        this.stage.focusPart(marked[0]);
      }
    }
    const target = state.inspect.target;
    if (state.inspect.on && target && target !== 'overview' && target !== prev?.inspect.target) {
      this.stage.focusPart(target);
    }
  }

  /** A part was picked from the 3D view (fly false) or the parts list (fly true). */
  #choose(id, fly) {
    const result = this.dispatch({ type: 'select', id });
    if (!result.ok || !id) {
      return;
    }
    if (fly) {
      this.stage?.focusPart(id);
    }
    if (this.store.getState().inspect.on) {
      this.inspection?.observe(id);
    }
  }

  #hover(id, info) {
    this.dispatch({ type: 'hover', id });
    const part = id ? this.machine.parts.find((item) => item.id === id) : null;
    if (!part || !info?.point) {
      this.$hover.prop('hidden', true);
      return;
    }
    this.$hover.find('.mm-hover-name').text(part.name);
    this.$hover.find('.mm-hover-text').text(part.body);
    const stage = this.shell.$stage.get(0);
    const left = Math.max(8, Math.min(info.point.x + 14, (stage.clientWidth || 600) - 230));
    const top = Math.max(8, Math.min(info.point.y + 16, (stage.clientHeight || 400) - 90));
    this.$hover.css({ left: `${left}px`, top: `${top}px` }).prop('hidden', false);
  }

  #assemble() {
    if (this.store.getState().opening > 0) {
      this.dispatch({ type: 'opening', value: 0 });
    }
  }

  /** The big button: assemble, connect the leads and measure; or stop measuring. A refused start is explained and the button goes back. */
  #toggleRun(running) {
    if (!running) {
      this.dispatch({ type: 'run', on: false });
    } else {
      this.#assemble();
      if (this.dispatch({ type: 'connect', on: true }).ok) {
        this.dispatch({ type: 'run', on: true });
      }
    }
    this.shell.setRunning(this.store.getState().running);
  }

  #toggleInspect() {
    const state = this.store.getState();
    if (state.inspect.on) {
      this.inspection.stop();
      this.dispatch({ type: 'inspect/stop' });
      return;
    }
    if (!this.inspection?.available) {
      this.shell.setStatus('Inspection practice is not available right now.');
      return;
    }
    this.shell.openPanels();
    this.panels.openSection('inspect');
    this.dispatch({ type: 'inspect/start' });
    this.inspection.start();
  }

  #camera(name) {
    if (!this.stage) {
      return;
    }
    const actions = {
      'zoom-in': () => this.stage.zoomIn(),
      'zoom-out': () => this.stage.zoomOut(),
      reset: () => this.stage.resetCamera(),
      focus: () => this.store.getState().selected && this.stage.focusPart(this.store.getState().selected),
      keys: () => this.#help(),
    };
    actions[name]?.();
  }

  #help() {
    const $list = el('dl', { class: 'mm-help' });
    HELP_ROWS.forEach(([keys, what]) => $list.append(el('dt', {}, keys), el('dd', {}, what)));
    Modal.open({ title: 'Keyboard and touch', body: $list, lifecycle: this.lifecycle, actions: [{ label: 'Close', primary: true }] });
  }

  #escape() {
    if (this.store.getState().selected) {
      this.dispatch({ type: 'select', id: null });
      return true;
    }
    if (this.shell.isOpen()) {
      this.shell.closePanels();
      return true;
    }
    return false;
  }

  /** The Guide reached a step: do what the step teaches once its words are finished. */
  #guideFrame(frame, phase) {
    if (phase !== 'spoken') {
      return;
    }
    const actions = {
      inside: () => this.dispatch({ type: 'view', key: 'cutaway', value: true }),
      outside: () => this.dispatch({ type: 'view', key: 'cutaway', value: false }),
      connect: () => this.dispatch({ type: 'connect', on: true }),
      run: () => {
        this.dispatch({ type: 'run', on: true });
        this.dispatch({ type: 'view', key: 'cutaway', value: true });
      },
      see: () => this.dispatch({ type: 'view', key: 'cutaway', value: false }),
      isolate: () => this.dispatch({ type: 'isolate' }),
    };
    actions[frame.id]?.();
  }

  /** Back to the start: assembled, leads off, nothing selected, inputs at their start values, camera home. The quiz result is kept. */
  reset() {
    this.guide?.stopGuide();
    this.inspection?.stop();
    this.stage?.picker?.clearHover();
    this.$hover.prop('hidden', true);
    this.dispatch({ type: 'reset' });
    this.stage?.resetCamera();
    this.notes.clear();
  }
}
