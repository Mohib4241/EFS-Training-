import { el } from '../../Utils/DOMUtils.js';
import MachineComponent from '../Shared/MachineComponent.js';
import Store from '../Shared/Store.js';
import MachineShell from '../Shared/MachineShell.js';
import TeardownControls from '../Shared/TeardownControls.js';
import LayerDock from '../Shared/LayerDock.js';
import PartPanel from '../Shared/PartPanel.js';
import PartNotes from '../Shared/PartNotes.js';
import FaultFinder from '../Shared/FaultFinder.js';
import Tooltip from '../Shared/Tooltip.js';
import Guide from '../Shared/Guide.js';
import ExperimentPanel from '../Shared/ExperimentPanel.js';
import ExperimentChart from '../Shared/ExperimentChart.js';
import QuizPanel from '../Shared/QuizPanel.js';
import KeyboardShortcuts, { machineShortcuts } from '../Shared/KeyboardShortcuts.js';
import { layerList } from '../Shared/Layers.js';
import { loadThree } from '../Shared/ThreeLoader.js';
import * as CONFIG from './Motor3PhaseConfig.js';
import { createInitialState, createReducer, statusOf } from './Motor3PhaseState.js';
import { buildScene } from './Motor3PhaseScene.js';
import { createView } from './Motor3PhaseView.js';
import { chartFor, explanationFor, readoutsFor } from './Motor3PhaseReadouts.js';
import Motor3PhaseInspect from './Motor3PhaseInspect.js';

const TIPS = [
  ['view', 'Pull the motor apart in stages, or put it back together. With the model in focus: Up and Down open and close it, Home assembles, End pulls it apart.'],
  ['connect', 'Connect or disconnect the virtual supply. Connected is not the same as running.'],
  ['cutaway', 'Make the shell see-through so the rotor and the field show. Running switches it on for you.'],
  ['labels', 'Show the name of each part you can see.'],
  ['zoom-in', 'Zoom in'],
  ['zoom-out', 'Zoom out'],
  ['reset-view', 'Put the camera back where it started.'],
];

/**
 * Three-phase induction motor page. It composes the shared machine components around this motor's own state, scene and
 * calculation. Opens collapsed: the motor, "View inside", "Connect", "Start" and the guide. "Parts & controls" (or F) opens the
 * parts, experiment, fault finder, inspection, quiz, teardown slider and layer dock.
 *
 * Options (all optional, for tests and special hosts): three (the THREE module), rigOptions (passed to createRig, for example a
 * fake createRenderer and env), guide (a GuideDto), maintenance (a MaintenanceDto), audioIndex, narrator (speech overrides).
 */
export default class Motor3Phase extends MachineComponent {
  /** The page heading may take its own words from here (see EquipmentPage). */
  static look = CONFIG.LOOK;

  shell = null;
  scene = null;
  view = null;
  guide = null;
  parts = {};

  createStore() {
    return new Store(createReducer(this.machine), () => createInitialState(this.machine));
  }

  get state() {
    return this.store.getState();
  }

  /** Dispatch and, when the machine refuses, tell the learner why. */
  act(action) {
    const result = this.store.dispatch(action);
    if (!result.ok && this.shell) {
      this.shell.setStatus(result.reason);
      this.shell.setRunning(this.state.running); // the Start button flips itself first; show what the machine really does
    }
    return result;
  }

  // ---- layout -------------------------------------------------------------------------------------------------------
  buildDom() {
    this.shell = new MachineShell({
      $host: this.$host,
      lifecycle: this.lifecycle,
      machine: this.machine,
      tiles: CONFIG.LOOK.tiles,
      caption: CONFIG.LOOK.caption,
      start: { label: 'Start the machine', activeLabel: 'Stop the machine', onToggle: (running) => this.act({ type: 'run', on: running }) },
    });
    const { $operate, $toolbar } = this.shell;
    // "View inside", the experiment and the maintenance link are guide tiles over the stage; Connect, Cutaway, Labels and the camera stay in the slim row.
    this.$view = this.shell.tile('inside').$button.attr('data-m3p', 'view');
    this.$connect = this.button('connect', 'Connect virtual supply', 'button button-ghost');
    $operate.prepend(this.$connect);

    this.$cutaway = this.button('cutaway', 'Cutaway', 'button button-ghost');
    this.$labels = this.button('labels', 'Labels', 'button button-ghost');
    const $camera = el('div', { class: 'm3p-camera', role: 'group', 'aria-label': 'Camera' });
    $camera.append(this.button('zoom-in', 'Zoom +', 'button button-ghost'), this.button('zoom-out', 'Zoom -', 'button button-ghost'), this.button('reset-view', 'Reset view', 'button button-ghost'));
    $toolbar.append(this.$cutaway, this.$labels, $camera);
    [this.$cutaway, this.$labels].forEach(($button) => $button.attr('aria-pressed', 'false'));

    this.notes = new PartNotes({ $host: this.shell.$stage, lifecycle: this.lifecycle, max: CONFIG.DURATIONS.noteMax, ms: CONFIG.DURATIONS.noteMs });
    this.buildPanels();
    this.tooltip = new Tooltip({ $container: this.shell.$root, lifecycle: this.lifecycle });
    TIPS.forEach(([key, text]) => this.tooltip.attach(this.$host.find(`[data-m3p="${key}"]`), text));
  }

  button(key, label, classes) {
    return el('button', { type: 'button', class: classes, 'data-m3p': key }, label);
  }

  section(id, title, open) {
    const $section = el('details', { class: 'm3p-section', 'data-section': id, open });
    const $body = el('div', { class: 'm3p-section-body' });
    $section.append(el('summary', {}, title), $body);
    this.shell.$panels.append($section);
    return $body;
  }

  buildPanels() {
    const hosts = Object.fromEntries(CONFIG.SECTIONS.map((entry) => [entry.id, this.section(entry.id, entry.title, entry.open)]));
    this.hosts = hosts;
    this.parts.list = new PartPanel({
      $host: hosts.parts,
      lifecycle: this.lifecycle,
      machine: this.machine,
      onSelect: (id) => this.choose(id, { fly: true }),
      onHover: (id) => {
        this.scene?.highlight(id, 'hover');
        this.view?.invalidate();
      },
    });
    this.parts.experiment = new ExperimentPanel({
      $host: hosts.experiment,
      lifecycle: this.lifecycle,
      inputs: this.machine.inputs,
      equations: this.machine.equations,
      variables: this.machine.variables,
      assumptions: this.machine.assumptions,
      onChange: (key, value) => {
        if (!this.act({ type: 'input', key, value }).ok) {
          this.parts.experiment.setValues(this.state.inputs);
        }
      },
      onReset: () => this.act({ type: 'inputs-reset' }),
    }).mount();
    this.$explain = el('p', { class: 'm3p-explain', 'aria-live': 'polite' });
    hosts.experiment.append(this.$explain);
    this.parts.chart = new ExperimentChart({ $host: hosts.experiment, lifecycle: this.lifecycle });
    this.parts.faults = new FaultFinder({ $host: hosts.faults, lifecycle: this.lifecycle, faults: this.machine.faults, onChange: (id, fault) => this.chooseFault(id, fault) });
    this.parts.quiz = new QuizPanel({ $host: hosts.quiz, lifecycle: this.lifecycle, quiz: this.machine.quiz, onAnswered: ({ correct }) => this.act({ type: 'quiz', correct }) }).mount();
    this.parts.teardown = new TeardownControls({ $host: this.shell.$teardown, lifecycle: this.lifecycle, onChange: (value) => this.act({ type: 'opening', value }) });
    this.parts.dock = new LayerDock({ $host: this.shell.$dock, lifecycle: this.lifecycle, layers: layerList(this.machine.id, this.machine.parts), onChange: (hidden) => this.act({ type: 'layers', hidden }) });
  }

  // ---- 3D, guide, inspection ----------------------------------------------------------------------------------------
  async createScene() {
    await this.createView();
    await this.createInspection();
    await this.createGuide();
  }

  async createView() {
    try {
      const THREE = this.options.three ?? await loadThree();
      this.scene = buildScene(THREE, { machine: this.machine, config: CONFIG });
      this.lifecycle.add(() => this.scene.dispose());
      this.view = createView({
        THREE,
        $stage: this.shell.$stage,
        lifecycle: this.lifecycle,
        machine: this.machine,
        config: CONFIG,
        scene: this.scene,
        getState: () => this.state,
        rigOptions: this.options.rigOptions,
        onHover: (id) => {
          this.scene.highlight(id, 'hover');
          this.parts.list.setHovered(id);
          this.view.invalidate();
        },
        onSelect: (id) => this.choose(id, { fly: false }),
      });
    } catch (error) {
      console.warn('The 3D view could not start', error);
      this.scene = null;
      this.view = null;
      this.shell.$stage.append(el('p', { class: 'm3p-fallback', role: 'status' }, 'The 3D view needs WebGL, which this browser does not offer. The parts list, experiment, fault finder and quiz still work.'));
    }
  }

  async createInspection() {
    let tasks = [];
    try {
      const dto = this.options.maintenance ?? await this.ctx.data.getMaintenance(this.machine.id);
      tasks = dto.tasks.filter((task) => task.kind === 'inspection');
    } catch (error) {
      console.warn('The inspection checks could not load', error);
    }
    this.parts.inspect = new Motor3PhaseInspect({
      $host: this.hosts.inspect,
      tasks,
      machineId: this.machine.id,
      lifecycle: this.lifecycle,
      onToggle: (active) => this.act({ type: 'inspection', active }),
      onPart: (part) => {
        if (this.state.inspection.active) {
          this.act({ type: 'inspection-focus', part });
        }
      },
      onEvent: (event) => {
        if (event.type === 'report' && event.ok && event.action?.choice === 'report') {
          this.act({ type: 'inspection-done' });
        }
      },
    });
  }

  async createGuide() {
    if (!this.options.guide && !this.ctx?.data?.getGuide) {
      return;
    }
    try {
      this.guide = new Guide({
        machine: this.machine,
        ctx: this.ctx,
        guide: this.options.guide ?? null,
        $host: this.shell.$guide,
        audioIndex: this.options.audioIndex ?? null,
        narrator: this.options.narrator ?? {},
        targets: {
          canvas: () => this.view?.canvas ?? this.shell.$stage, inside: this.$view, startup: this.shell.tile('start').$item, maintenance: this.shell.tile('maintenance').$button,
        },
        onFrame: (frame, phase) => phase === 'spoken' && this.guideStep(frame.id),
        onTourStart: (kind) => this.guideStarted(kind),
        onTourEnd: (info) => this.guideEnded(info),
      });
      this.lifecycle.add(() => this.guide.destroy());
      await this.guide.mount();
    } catch (error) {
      console.warn('The guide could not load', error);
      this.guide = null;
    }
  }

  guideStarted(kind) {
    this.act({ type: 'opening', value: 0 });
    this.act({ type: 'cutaway', on: false });
    this.act({ type: 'guide', playing: true, kind });
  }

  guideEnded({ completed, interacted }) {
    this.act({ type: 'guide', playing: false });
    if (completed && !interacted) {
      this.resetMachine();
    }
  }

  /** The action each guide step describes, done when the voice has finished it. */
  guideStep(id) {
    const actions = {
      inside: { type: 'opening', value: CONFIG.OPENING.inside },
      outside: { type: 'opening', value: CONFIG.OPENING.assembled },
      connect: { type: 'connect', on: true },
      run: { type: 'run', on: true },
      see: { type: 'cutaway', on: true },
      isolate: { type: 'run', on: false },
    };
    if (actions[id]) {
      this.act(actions[id]);
    }
    if (id === 'isolate') {
      this.act({ type: 'connect', on: false });
    }
  }

  // ---- what the learner can do --------------------------------------------------------------------------------------
  choose(id, { fly }) {
    if (!this.act({ type: 'select', id }).ok || id === null) {
      return;
    }
    if (fly) {
      this.view?.flyToPart(id);
    }
    this.guide?.speakPart(id);
    if (this.state.inspection.active) {
      this.parts.inspect?.observe(id);
    }
  }

  chooseFault(id, fault) {
    if (!this.act({ type: 'fault', id }).ok || !fault) {
      return;
    }
    const first = fault.parts[0];
    this.view?.flyToPart(first);
    const part = this.machine.parts.find((entry) => entry.id === first);
    const closed = part && this.state.opening < CONFIG.HEAD_OPEN_AT && CONFIG.INSIDE_PARTS.includes(first) && !this.state.cutaway;
    if (closed) {
      this.shell.setStatus(`The ${part.name.toLowerCase()} is inside the shell. Open the model or use the cutaway to see it.`);
    }
  }

  toggleOpening() {
    this.act({ type: 'opening', value: this.state.opening > 0 ? CONFIG.OPENING.assembled : CONFIG.OPENING.inside });
  }

  resetMachine() {
    if (this.state.guide.playing) {
      this.guide?.stopGuide();
    }
    this.store.reset();
    this.parts.quiz.reset();
    this.notes.clear();
    this.view?.resetCamera();
    this.shell.setStatus('Everything is back to the start.');
  }

  bindEvents() {
    const click = (key, handler) => this.lifecycle.on(this.$host.find(`[data-m3p="${key}"]`), 'click', handler);
    click('view', () => this.toggleOpening());
    click('connect', () => this.act({ type: 'connect', on: !this.state.connected }));
    click('cutaway', () => this.act({ type: 'cutaway', on: !this.state.cutaway }));
    click('labels', () => this.act({ type: 'labels', on: !this.state.labels }));
    click('zoom-in', () => this.view?.zoomIn());
    click('zoom-out', () => this.view?.zoomOut());
    click('reset-view', () => this.view?.resetCamera());

    const setOpening = (value) => this.act({ type: 'opening', value });
    this.keys = new KeyboardShortcuts({
      lifecycle: this.lifecycle,
      table: machineShortcuts({
        getOpening: () => this.state.opening,
        setOpening,
        reset: () => this.resetMachine(),
        toggleParts: () => this.shell.togglePanels(),
        escape: () => (this.shell.isOpen() ? this.shell.closePanels() : false),
        step: CONFIG.KEYS.step,
      }),
    });
    // With the model in focus, Up and Down open and close it (the camera keeps Left and Right, plus and minus, and 0).
    this.lifecycle.listen(this.shell.$stage.get(0), 'keydown', (event) => {
      const move = { ArrowUp: CONFIG.KEYS.step, ArrowDown: -CONFIG.KEYS.step }[event.key];
      if (move === undefined || event.ctrlKey || event.metaKey || event.altKey || event.target !== this.view?.canvas.get(0)) {
        return;
      }
      event.stopPropagation();
      event.preventDefault();
      setOpening(Math.min(100, Math.max(0, this.state.opening + move)));
    }, true);
  }

  // ---- paint the state ----------------------------------------------------------------------------------------------
  /** A change made while painting (the inspection panel lights its first part) is painted in a second pass, never in the middle. */
  render(state) {
    if (this.painting) {
      this.again = true;
      return;
    }
    this.painting = true;
    try {
      let next = state;
      do {
        this.again = false;
        this.paint(next);
        next = this.state;
      } while (this.again);
    } finally {
      this.painting = false;
    }
  }

  paint(state) {
    const before = this.shown ?? null;
    this.shown = state;
    const changed = (key) => before === null || before[key] !== state[key];
    if (!this.shell) {
      return;
    }
    const { shell } = this;
    shell.setRunning(state.running);
    shell.setStatus(state.notice || `Motor: ${statusOf(state).toLowerCase()}.`);
    this.$view.text(state.opening > 0 ? 'View outside' : 'View inside').attr('aria-pressed', String(state.opening > 0));
    this.$connect.text(state.connected ? 'Disconnect virtual supply' : 'Connect virtual supply').attr('aria-pressed', String(state.connected));
    this.$cutaway.attr('aria-pressed', String(state.cutaway));
    this.$labels.attr('aria-pressed', String(state.labels));

    if (changed('selected')) {
      this.paintSelection(state.selected);
    }
    if (changed('opening')) {
      this.parts.teardown.setOpening(state.opening);
      this.view?.fit(state.opening);
    }
    if (changed('hiddenLayers')) {
      this.parts.dock.setHidden(state.hiddenLayers);
    }
    if (changed('fault')) {
      const fault = this.machine.faults.find((entry) => entry.id === state.fault);
      this.parts.faults.setFault(state.fault);
      this.parts.list.setRelated(fault ? fault.parts : []);
      this.scene?.highlight(fault ? fault.parts : [], 'fault');
    }
    if (changed('inputs') || changed('running') || changed('connected') || changed('inspection')) {
      this.parts.experiment.setValues(state.inputs);
      this.parts.experiment.setReadouts(readoutsFor(state));
      this.parts.chart.update(chartFor(state));
      this.$explain.text(explanationFor(state));
    }
    if (changed('inspection')) {
      this.parts.inspect?.setActive(state.inspection.active);
      this.scene?.highlight(state.inspection.focus ? [state.inspection.focus] : [], 'next');
      if (state.inspection.focus) {
        this.view?.flyToPart(state.inspection.focus);
      }
    }
    if (changed('labels')) {
      this.view?.showLabels(state.labels);
    }
    this.view?.invalidate();
  }

  paintSelection(id) {
    this.parts.list.setSelected(id);
    this.scene?.highlight(id ? [id] : [], 'select');
    const part = id ? this.machine.parts.find((entry) => entry.id === id) : null;
    if (part) {
      this.notes.pushNote(part.id, { title: part.name, eyebrow: part.group, text: part.body });
    }
  }

  onDestroy() {
    this.guide?.stopGuide();
  }
}
