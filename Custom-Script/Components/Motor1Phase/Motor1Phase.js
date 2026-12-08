import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';
import MachineComponent from '../Shared/MachineComponent.js';
import Store from '../Shared/Store.js';
import MachineShell from '../Shared/MachineShell.js';
import TeardownControls from '../Shared/TeardownControls.js';
import LayerDock from '../Shared/LayerDock.js';
import PartPanel from '../Shared/PartPanel.js';
import PartNotes, { brief } from '../Shared/PartNotes.js';
import FaultFinder from '../Shared/FaultFinder.js';
import KeyboardShortcuts, { machineShortcuts } from '../Shared/KeyboardShortcuts.js';
import ExperimentPanel from '../Shared/ExperimentPanel.js';
import ExperimentChart from '../Shared/ExperimentChart.js';
import QuizPanel from '../Shared/QuizPanel.js';
import Guide from '../Shared/Guide.js';
import { layerList } from '../Shared/Layers.js';
import { revealOpening } from '../Shared/Springs.js';
import InspectionPanel from '../Shared/InspectionPanel.js';
import * as CONFIG from './Motor1PhaseConfig.js';
import { calculateMotor, chartFor, createInitialMotor1Phase, createMotor1PhaseReducer, faultOf, highlightsFor, isInside, layerOfPart } from './Motor1PhaseState.js';
import { runGuideStep } from './Motor1PhaseGuide.js';
import { buildOverlay } from './Motor1PhaseOverlay.js';
import { buildPanels, VIEW_TOGGLES } from './Motor1PhasePanels.js';
import { createMotorStage } from './Motor1PhaseStage.js';

const rpm = (value) => Math.round(value).toLocaleString('en-GB');
const OPENING_KEYS = ['ArrowUp', 'ArrowDown', 'Home', 'End'];

/**
 * The single-phase induction motor lab: a 3D teaching model that opens out part by part, a start-the-motor sequence, a
 * calculation of field and rotor speed, a fault finder, a short inspection and a quiz. The page opens folded and simple;
 * "Parts & controls" (or the F key) opens the rest. All state is in one Store (Motor1PhaseState.js).
 *
 * new Motor1Phase({ machine, ctx, createStage? })   createStage(options) -> stage lets a test give a fake 3D stage.
 */
export default class Motor1Phase extends MachineComponent {
  /** The page heading may take its own words from here (see EquipmentPage). */
  static look = CONFIG.LOOK;

  constructor(options) {
    super(options);
    this.stage = null;
    this.guide = null;
    this.inspection = null;
    this.tasks = [];
    this.hovered = null;
    this.panelPart = null;
    this.panelConcern = null;
    this.shown = { selected: null, fault: null, inputs: null };
  }

  createStore() {
    return new Store(createMotor1PhaseReducer(this.machine), () => createInitialMotor1Phase(this.machine));
  }

  buildDom() {
    const { lifecycle, machine } = this;
    this.shell = new MachineShell({
      $host: this.$host,
      lifecycle,
      machine,
      tiles: CONFIG.LOOK.tiles,
      caption: CONFIG.LOOK.caption,
      start: { label: 'Start the machine', activeLabel: 'Stop the machine', onToggle: (running) => this.#start(running) },
    });
    const { shell } = this;
    this.$connect = el('button', { type: 'button', class: 'button button-ghost machine-connect', 'aria-pressed': 'false', title: 'Connect the virtual supply. The motor stays off until you start it.' }, 'Connect supply');
    // "View inside", the experiment and the maintenance link are guide tiles over the stage; Connect supply and Inspect stay in the slim row.
    this.$inside = shell.tile('inside').$button.attr({ 'aria-pressed': 'false', title: 'Open the model out so every part can be seen.' });
    this.$inspect = el('button', { type: 'button', class: 'button button-ghost machine-inspect', 'aria-pressed': 'false', title: 'Look at the motor the way you would on a walk-round.' }, 'Inspect');
    shell.$operate.prepend(this.$connect);
    shell.$operate.append(this.$inspect);

    this.overlay = buildOverlay({
      $stage: shell.$stage,
      lifecycle,
      machine,
      actions: {
        'turn-left': () => this.stage?.rotate(1),
        'turn-right': () => this.stage?.rotate(-1),
        'zoom-in': () => this.stage?.zoomIn(),
        'zoom-out': () => this.stage?.zoomOut(),
        'reset-view': () => this.stage?.resetCamera(),
      },
    });
    this.hosts = buildPanels({ $panels: shell.$panels, machine });
    this.notes = new PartNotes({ $host: shell.$stage, lifecycle });
    this.teardown = new TeardownControls({ $host: shell.$teardown, lifecycle, value: 0, onChange: (value) => this.#do({ type: 'opening/set', value }) });
    this.dock = new LayerDock({
      $host: shell.$dock, lifecycle, layers: layerList(machine.id, machine.parts), hidden: [], onChange: (hidden) => this.#do({ type: 'layers/set', hidden }),
    });
    this.partPanel = new PartPanel({
      $host: this.hosts.parts, lifecycle, machine, onSelect: (id) => this.#choose(id), onHover: (id) => this.#hover(id),
    });
    this.faultFinder = new FaultFinder({ $host: this.hosts.fault, lifecycle, faults: machine.faults, onChange: (id) => this.#do({ type: 'fault/set', id }) });
    this.experiment = new ExperimentPanel({
      $host: this.hosts.experiment,
      lifecycle,
      inputs: machine.inputs,
      equations: machine.equations,
      variables: machine.variables,
      assumptions: machine.assumptions,
      onChange: (key, value) => this.#do({ type: 'input/set', key, value }),
      onReset: () => this.#do({ type: 'inputs/reset' }),
    }).mount();
    this.hosts.experiment.append(this.hosts.cause, this.hosts.chart);
    this.chart = new ExperimentChart({ $host: this.hosts.chart, lifecycle });
    this.quiz = machine.quiz
      ? new QuizPanel({
        $host: this.hosts.quiz, lifecycle, quiz: machine.quiz, onAnswered: (result) => this.#do({ type: 'quiz/answered', ...result }),
      }).mount()
      : null;
    this.keys = machineShortcuts({
      getOpening: () => this.store.getState().opening,
      setOpening: (value) => this.#do({ type: 'opening/set', value }),
      reset: () => this.#reset(),
      toggleParts: () => shell.togglePanels(),
      escape: () => this.#escape(),
      step: CONFIG.OPENING_STEP,
    });
  }

  async createScene() {
    const create = this.options.createStage ?? createMotorStage;
    try {
      this.stage = await create({
        canvas: this.overlay.$canvas.get(0),
        lifecycle: this.lifecycle,
        machine: this.machine,
        config: CONFIG,
        onHover: (id) => this.#hover(id),
        onSelect: (id) => this.#pick(id),
      });
      const release = this.stage.onFrame?.(() => this.overlay.updateLabels((id) => this.#labelSpot(id)));
      if (release) {
        this.lifecycle.add(release);
      }
    } catch (error) {
      console.warn('The 3D view is not available', error);
      this.stage = null;
      this.overlay.showFallback();
    }
    await Promise.all([this.#loadInspection(), this.#loadGuide()]);
  }

  /** Where a name label goes. Parts still inside a closed shell get no label (you could not see them). */
  #labelSpot(id) {
    const state = this.store.getState();
    const spot = this.stage.project(id);
    const covered = isInside(id) && !state.xray && state.opening < revealOpening(layerOfPart(id));
    return covered ? { ...spot, visible: false } : spot;
  }

  async #loadInspection() {
    try {
      const maintenance = await this.ctx?.data?.getMaintenance?.(this.machine.id);
      this.tasks = (maintenance?.tasks ?? []).filter((task) => task.kind === 'inspection');
    } catch (error) {
      console.warn('Inspection tasks are not available', error);
      this.tasks = [];
    }
    if (this.tasks.length === 0) {
      this.$inspect.prop('hidden', true);
      this.hosts.inspectSection.prop('hidden', true);
      return;
    }
    if (this.tasks.length > 1) {
      const $select = el('select', { class: 'motor-checklist-select', 'aria-label': 'Choose a checklist' });
      this.tasks.forEach((task, index) => $select.append(el('option', { value: String(index) }, task.title)));
      this.hosts.checklists.append($select);
      this.lifecycle.on($select, 'change', () => this.#buildInspection(Number($select.val())));
    }
    this.#buildInspection(0);
    this.lifecycle.add(() => this.inspection?.destroy());
  }

  #buildInspection(index) {
    this.inspection?.destroy();
    this.panelConcern = null;
    this.hosts.inspectPanel.empty();
    this.inspection = new InspectionPanel({
      $host: this.hosts.inspectPanel,
      task: this.tasks[index],
      machineId: this.machine.id,
      onPart: (part) => this.#inspectPart(part),
      onEvent: (event) => this.#inspectEvent(event),
    });
  }

  #inspectPart(part) {
    this.panelPart = part;
    this.store?.dispatch({ type: 'inspect/progress', part, concern: this.panelConcern });
  }

  #inspectEvent({ state }) {
    const plan = this.inspection.getPlan();
    this.panelConcern = state.checked.length === plan.checks.length ? plan.checks.at(-1).part : null;
    this.store.dispatch({ type: 'inspect/progress', part: this.panelPart, concern: this.panelConcern });
  }

  async #loadGuide() {
    try {
      this.guide = new Guide({
        machine: this.machine,
        ctx: this.ctx,
        $host: this.shell.$guide,
        targets: {
          canvas: () => this.shell.$stage,
          inside: () => this.$inside,
          startup: () => this.shell.tile('start').$item,
          maintenance: () => this.shell.tile('maintenance').$button,
        },
        onFrame: (frame, phase) => (phase === 'spoken' ? runGuideStep(frame, this.machine, (action) => this.#do(action)) : undefined),
        onTourStart: (kind) => {
          this.#do({ type: 'guide/start', kind });
          this.stage?.resetCamera();
        },
        onTourEnd: ({ interacted }) => {
          this.#do({ type: 'guide/end', restore: !interacted });
          this.stage?.resetCamera();
        },
      });
      this.lifecycle.add(() => this.guide?.destroy());
      await this.guide.mount();
    } catch (error) {
      console.warn('The guide is not available', error);
    }
  }

  bindEvents() {
    const { lifecycle, shell, hosts } = this;
    lifecycle.on(this.$connect, 'click', () => this.#do({ type: 'power/connect', on: !this.store.getState().connected }));
    lifecycle.on(this.$inside, 'click', () => this.#do({ type: 'opening/set', value: this.store.getState().opening > 0 ? 0 : 100 }));
    lifecycle.on(this.$inspect, 'click', () => this.#toggleInspect());
    lifecycle.on(hosts.inspectToggle, 'click', () => this.#toggleInspect());
    lifecycle.on(hosts.toggles, 'click', '[data-view-toggle]', (event) => {
      const key = $(event.currentTarget).attr('data-view-toggle');
      this.#do({ type: 'view/set', key, on: !this.store.getState()[key] });
    });
    lifecycle.on(hosts.reset, 'click', () => this.#reset());
    this.shortcuts = new KeyboardShortcuts({ lifecycle, table: this.keys });
    // On the canvas, Up and Down open and close the model (not tilt the camera), and 0 resets the view.
    lifecycle.listen(this.overlay.$canvas.get(0), 'keydown', (event) => this.#canvasKey(event), { capture: true });
    shell.$partsButton.attr('data-guide-target', 'parts');
  }

  #canvasKey(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (OPENING_KEYS.includes(event.key)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.keys[event.key](event);
    } else if (event.key === '0') {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.stage?.resetCamera();
    }
  }

  // ---- doing things ----

  /** The only way the page changes state. A refusal is shown as the status line and the controls go back to the state. */
  #do(action) {
    const result = this.store.dispatch(action);
    if (!result.ok) {
      this.render(this.store.getState());
      this.shell.setStatus(result.reason);
    }
    return result;
  }

  #start(running) {
    if (running && !this.store.getState().connected && !this.#do({ type: 'power/connect', on: true }).ok) {
      this.shell.setRunning(false);
      return;
    }
    this.#do({ type: 'power/run', on: running });
    this.shell.setRunning(this.store.getState().running);
  }

  #choose(id) {
    this.#do({ type: 'part/select', id: id === 'overview' ? null : id });
    if (id && id !== 'overview' && this.store.getState().mode === 'inspect') {
      this.#observe(id);
    }
  }

  /** A click on the 3D model: choose the part, say its name, and count it as an observation while inspecting. */
  #pick(id) {
    if (this.#do({ type: 'part/select', id }).ok) {
      this.guide?.speakPart(id);
      if (this.store.getState().mode === 'inspect') {
        this.#observe(id);
      }
    }
  }

  #observe(id) {
    const result = this.inspection?.observe(id);
    if (result && !result.ok) {
      this.inspection.showRefusal(result.reason);
    }
  }

  #hover(id) {
    this.hovered = id;
    this.overlay.setHover(this.machine.parts.find((part) => part.id === id) ?? null);
    this.partPanel.setHovered(id);
    this.#paintHighlights(this.store.getState());
  }

  #toggleInspect() {
    const state = this.store.getState();
    if (state.mode === 'inspect') {
      this.#do({ type: 'mode/set', mode: 'explore' });
      this.inspection?.reset();
      return;
    }
    if (this.#do({ type: 'mode/set', mode: 'inspect' }).ok) {
      this.shell.openPanels();
      this.hosts.inspectSection.prop('open', true);
      this.store.dispatch({ type: 'inspect/progress', part: this.panelPart, concern: this.panelConcern });
    }
  }

  #escape() {
    const state = this.store.getState();
    if (state.selected) {
      this.#do({ type: 'part/select', id: null });
      return true;
    }
    if (this.shell.isOpen()) {
      this.shell.closePanels();
      return true;
    }
    return false;
  }

  #reset() {
    this.guide?.stopGuide();
    this.hovered = null;
    this.overlay.setHover(null);
    this.#do({ type: 'reset' });
    this.inspection?.reset();
    this.quiz?.reset();
    this.notes.clear();
    this.stage?.resetCamera();
  }

  // ---- painting ----

  #paintHighlights(state) {
    this.stage?.highlight({ ...highlightsFor(this.machine, state), hover: this.hovered ? [this.hovered] : [] });
  }

  render(state) {
    const { shell, hosts, machine } = this;
    const inspecting = state.mode === 'inspect';
    shell.setStatus(state.note);
    shell.setRunning(state.running);
    this.$connect.attr('aria-pressed', String(state.connected)).text(state.connected ? 'Disconnect supply' : 'Connect supply');
    this.$inside.attr('aria-pressed', String(state.opening > 0)).text(state.opening > 0 ? 'View outside' : 'View inside');
    this.$inspect.attr('aria-pressed', String(inspecting)).text(inspecting ? 'Stop inspecting' : 'Inspect');
    hosts.inspectToggle.attr('aria-pressed', String(inspecting)).text(inspecting ? 'Stop inspecting' : 'Start inspecting');
    hosts.checklists.prop('hidden', !inspecting || this.tasks.length < 2);
    hosts.inspectPanel.prop('hidden', !inspecting);
    VIEW_TOGGLES.forEach(({ key }) => hosts.toggles.find(`[data-view-toggle="${key}"]`).attr('aria-pressed', String(state[key])));
    this.overlay.setLabels(state.labels);

    this.teardown.setOpening(state.opening);
    this.dock.setHidden(state.hiddenLayers);
    this.partPanel.setSelected(state.selected);
    const fault = faultOf(machine, state);
    this.partPanel.setRelated(fault ? fault.parts : []);
    this.faultFinder.setFault(state.fault);
    if (state.quiz.attempts === 0 && this.quiz && this.quiz.attempts > 0) {
      this.quiz.reset();
    }

    const model = calculateMotor(state.inputs);
    this.experiment.setValues(state.inputs);
    if (this.shown.inputs !== state.inputs) {
      this.shown.inputs = state.inputs;
      this.experiment.setReadouts(model.readouts);
      this.chart.update(chartFor(model));
      hosts.cause.text(model.explanation);
    }
    this.overlay.setSpeed(state.running ? `Field ${rpm(model.synchronous)} rpm · rotor ${rpm(model.speed)} rpm` : state.connected ? 'Connected, stopped' : 'Stopped');

    if (this.stage) {
      this.stage.setState(state);
      this.stage.setAutoOrbit(state.autoRotate);
      this.stage.setMarker(inspecting ? state.inspection.concern : null);
      this.#paintHighlights(state);
    }
    this.#followChoices(state, fault);
  }

  /** Once per change: show a short note and fly the camera to a newly chosen part or fault. */
  #followChoices(state, fault) {
    if (state.selected !== this.shown.selected) {
      this.shown.selected = state.selected;
      const part = this.machine.parts.find((item) => item.id === state.selected);
      if (part) {
        this.notes.pushNote(part.id, { title: part.name, eyebrow: part.group, text: brief(part.body) });
        this.stage?.flyTo(part.id);
      }
    }
    if (state.fault !== this.shown.fault) {
      this.shown.fault = state.fault;
      if (fault) {
        this.stage?.flyTo(fault.parts[0]);
      }
    }
  }
}
