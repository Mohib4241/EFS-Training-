import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';
import MachineComponent from '../Shared/MachineComponent.js';
import Store from '../Shared/Store.js';
import MachineShell from '../Shared/MachineShell.js';
import TeardownControls from '../Shared/TeardownControls.js';
import LayerDock from '../Shared/LayerDock.js';
import { isHidden, layerList } from '../Shared/Layers.js';
import PartPanel from '../Shared/PartPanel.js';
import PartNotes, { brief } from '../Shared/PartNotes.js';
import FaultFinder from '../Shared/FaultFinder.js';
import KeyboardShortcuts, { machineShortcuts } from '../Shared/KeyboardShortcuts.js';
import Tooltip from '../Shared/Tooltip.js';
import Guide from '../Shared/Guide.js';
import { revealOpening } from '../Shared/Springs.js';
import { loadThree } from '../Shared/ThreeLoader.js';
import {
  DUST, LOOK, MACHINE_ID, NOTE_MS, SHELL_LAYER, SHORTCUT_STEP, partLayer,
} from './Junior103Config.js';
import Junior103Controls from './Junior103Controls.js';
import Junior103Info from './Junior103Info.js';
import { collected, createInitialState, isCutaway, reduceJunior103 } from './Junior103State.js';
import { createView } from './Junior103View.js';

/**
 * The Junior 103 machine page: a 3D dry vacuum you can open, run and question. It composes the shared pieces (shell, teardown,
 * layer dock, parts panel, fault finder, guide, notes, shortcuts) around this machine's own state, scene and rules.
 * Collapsed first: the page opens with the machine, "Start the machine" and the guide. "Parts & controls" (or the F key) opens the rest.
 *
 * Options (all optional, mainly for tests): loadThree, createRenderer, env (see ThreeRig), guide (a GuideDto), audioIndex, narrator.
 */
const CAMERA_BUTTONS = [['zoom-out', 'Zoom out', '−'], ['zoom-in', 'Zoom in', '+'], ['reset', 'Reset camera', 'Reset view'], ['labels', 'Show part names', 'Names'],
  ['rotate-left', 'Turn the machine to the left', 'Turn left'], ['rotate-right', 'Turn the machine to the right', 'Turn right'], ['auto-turn', 'Turn the model slowly', 'Auto turn']];
const TURN_STEP = 0.2;

export default class Junior103 extends MachineComponent {
  /** The page heading may take its own words from here (see EquipmentPage); the subtitle is the machine's intro. */
  static look = LOOK;

  constructor(options) {
    super(options);
    this.view = null;
    this.guide = null;
    this.lastSelected = null;
    this.faultKey = '';
    this.cancelRefill = null;
  }

  get scene() {
    return this.view?.scene ?? null;
  }

  get rig() {
    return this.view?.rig ?? null;
  }

  get orbit() {
    return this.view?.orbit ?? null;
  }

  createStore() {
    return new Store(reduceJunior103, createInitialState);
  }

  /** Every change goes through here, so a refused action shows its reason in the status line. */
  dispatch(action) {
    const result = this.store.dispatch(action);
    if (!result.ok) {
      this.render(this.store.getState());   // put every control back where the state says it is (for example an unticked check)
      this.shell.setStatus(result.reason);
    }
    return result;
  }

  buildDom() {
    const lc = this.lifecycle;
    this.shell = new MachineShell({
      $host: this.$host,
      lifecycle: lc,
      machine: this.machine,
      tiles: LOOK.tiles,
      caption: LOOK.caption,
      start: { label: 'Start the machine', activeLabel: 'Stop the machine', onToggle: (running) => this.runMachine(running) },
      onPanels: () => this.view?.rig.invalidate(),
    });
    const { $stage } = this.shell;
    this.$canvas = el('canvas', {
      class: 'j103-canvas',
      'aria-label': `Interactive ${this.machine.name} model. Drag to turn it, scroll or pinch to zoom. Arrow Left and Right turn it, Shift with Arrow Up and Down tilt it, plus and minus zoom, zero resets the camera. Arrow Up and Down open and close the machine.`,
    });
    this.$loading = el('p', { class: 'j103-loading', role: 'status' }, 'Loading the 3D model…');
    this.$fallback = el('p', { class: 'j103-fallback', role: 'alert', hidden: true }, '3D is not available on this device. Use Parts & controls to read about each part.');
    $stage.append(this.$canvas, this.$loading, this.$fallback, this.cameraButtons());

    // "View inside" and the maintenance link are guide tiles; the operating steps and the settings open inside theirs.
    this.$inside = this.shell.tile('inside').$button.attr('aria-pressed', 'false');
    this.controls = new Junior103Controls({
      $start: this.shell.tile('start').$body,
      $settings: this.shell.tile('settings').$body,
      machine: this.machine,
      lifecycle: lc,
      isOpen: () => this.shell.tiles.isExpanded('start'),
      setOpen: (on) => this.shell.expandTile('start', on),
      onAction: (name) => this.act(name),
    });
    this.faults = new FaultFinder({
      $host: this.controls.$faults,
      lifecycle: lc,
      faults: this.machine.faults,
      onChange: (id) => this.dispatch({ type: 'fault/set', id }),
    });

    this.panel = new PartPanel({
      $host: this.shell.$panels,
      lifecycle: lc,
      machine: this.machine,
      onSelect: (id) => this.select(id, { fly: true }),
      onHover: (id) => {
        this.scene?.setHover(id);
        this.rig?.invalidate();
      },
    });
    this.info = new Junior103Info({
      $host: this.shell.$panels,
      lifecycle: lc,
      machine: this.machine,
      onCheck: (index, checked) => this.dispatch({ type: 'check/set', index, checked }),
      onClearChecks: () => this.dispatch({ type: 'check/set', index: 0, checked: false }),
    });
    this.teardown = new TeardownControls({ $host: this.shell.$teardown, lifecycle: lc, onChange: (value) => this.dispatch({ type: 'opening/set', value }) });
    this.dock = new LayerDock({
      $host: this.shell.$dock,
      lifecycle: lc,
      layers: layerList(MACHINE_ID, this.machine.parts),
      onChange: (hidden) => this.dispatch({ type: 'layers/set', hidden }),
    });
    this.notes = new PartNotes({ $host: $stage, lifecycle: lc, ms: NOTE_MS });
    this.tips = new Tooltip({ $container: $stage, lifecycle: lc });
    this.$camera.find('button').each((_index, node) => {
      this.tips.attach($(node), node.getAttribute('aria-label'));
    });
  }

  cameraButtons() {
    this.$camera = el('div', { class: 'j103-camera', role: 'group', 'aria-label': 'Camera' });
    CAMERA_BUTTONS.forEach(([name, label, text]) => {
      this.$camera.append(el('button', { type: 'button', class: 'j103-camera-button', 'data-camera': name, 'aria-label': label }, text));
    });
    ['labels', 'auto-turn'].forEach((name) => this.$camera.find(`[data-camera="${name}"]`).attr('aria-pressed', 'false'));
    return this.$camera;
  }

  async createScene() {
    try {
      const THREE = await (this.options.loadThree ?? loadThree)();
      if (this.lifecycle.destroyed) {
        return;
      }
      this.view = createView(THREE, {
        canvas: this.$canvas.get(0),
        $stage: this.shell.$stage,
        lifecycle: this.lifecycle,
        machine: this.machine,
        getState: () => this.store.getState(),
        options: this.options,
        onHover: (id) => {
          this.panel.setHovered(id);
          if (id) {
            this.guide?.speakPart(id);
          }
        },
        onSelect: (id, info) => this.pickedOnModel(id, info),
        onSweep: (sweep) => this.store.dispatch({ type: 'pickup/sweep', ...sweep }),
        onOpening: (value) => this.dispatch({ type: 'opening/set', value }),
      });
      this.$loading.remove();
    } catch (error) {
      console.warn('Junior 103: the 3D view is unavailable.', error.message);
      this.$loading.remove();
      this.$fallback.prop('hidden', false);
    }
    await this.mountGuide();
  }

  async mountGuide() {
    if (this.lifecycle.destroyed) {
      return;
    }
    let guide = null;
    try {
      guide = new Guide({
        machine: this.machine,
        ctx: this.ctx,
        $host: this.shell.$guide,
        guide: this.options.guide ?? null,
        audioIndex: this.options.audioIndex ?? null,
        narrator: this.options.narrator ?? {},
        targets: {
          canvas: this.$canvas, inside: this.$inside, startup: this.shell.tile('start').$item, maintenance: this.shell.tile('maintenance').$button,
        },
        onTourStart: (kind) => {
          this.resetView();
          this.dispatch({ type: 'guide/set', kind });
        },
        onFrame: (frame, phase) => this.guideStep(frame, phase),
        onTourEnd: ({ interacted }) => this.guideEnded(interacted),
      });
      await guide.mount();
      if (this.lifecycle.destroyed) {
        guide.destroy();
        return;
      }
      this.guide = guide;
      this.lifecycle.add(() => guide.destroy());
    } catch (error) {
      console.warn('Junior 103: the guide is unavailable.', error.message);
      guide?.destroy();   // a half-built guide still owns a spotlight and document and window listeners
    }
  }

  bindEvents() {
    const lc = this.lifecycle;
    lc.on(this.$inside, 'click', () => this.viewInside());
    lc.on(this.$camera, 'click', '[data-camera]', (event) => this.cameraAction(event.currentTarget.getAttribute('data-camera')));
    this.shortcuts = new KeyboardShortcuts({
      lifecycle: lc,
      table: machineShortcuts({
        getOpening: () => this.store.getState().opening,
        setOpening: (value) => this.setOpening(value),
        reset: () => this.recentre(),
        toggleParts: () => this.shell.togglePanels(),
        escape: () => this.escape(),
        step: SHORTCUT_STEP,
      }),
    });
  }

  // ---- what the learner can ask for ----
  setOpening(value) {
    return this.dispatch({ type: 'opening/set', value }).ok;
  }

  /** "View inside": a running machine only turns its shell see-through (it keeps running); a stopped one opens fully. */
  viewInside() {
    const state = this.store.getState();
    if (state.running) {
      return this.act('shell');
    }
    return this.setOpening(state.opening > 0 ? 0 : 100);
  }

  /** The floor setting also gets the machine working, so the change can be seen: assemble, plug in, switch on, clear any fault. */
  setFloor(mode) {
    this.runMachine(true);
    if (this.store.getState().running && !this.store.getState().stroke) {
      this.dispatch({ type: 'stroke/set', on: true });
    }
    if (this.store.getState().fault !== null) {
      this.dispatch({ type: 'fault/set', id: null });
    }
    return this.dispatch({ type: 'floor/set', mode });
  }

  /** "Start the machine" / "Stop the machine": assembles, plugs in and switches on (the step-by-step panel shows the rules one at a time). */
  runMachine(want) {
    if (!want) {
      this.dispatch({ type: 'power/set', on: false });
      this.shell.setRunning(this.store.getState().running);
      return;
    }
    this.dispatch({ type: 'opening/set', value: 0 });
    this.dispatch({ type: 'plug/set', on: true });
    this.dispatch({ type: 'power/set', on: true });
    this.shell.setRunning(this.store.getState().running);
  }

  act(name) {
    const state = this.store.getState();
    const table = {
      connect: () => {
        if (!state.connected && state.opening > 0) {
          this.dispatch({ type: 'opening/set', value: 0 });   // put it back together to run, then plug in
        }
        return this.dispatch({ type: 'plug/set', on: !state.connected });
      },
      power: () => (!state.running && state.opening > 0 ? this.runMachine(true) : this.dispatch({ type: 'power/set', on: !state.running })),
      shell: () => this.dispatch({ type: 'layers/set', hidden: isCutaway(state) ? state.hiddenLayers.filter((layer) => layer !== SHELL_LAYER) : [...state.hiddenLayers, SHELL_LAYER] }),
      stroke: () => {
        const result = this.dispatch({ type: 'stroke/set', on: !state.stroke });
        if (result.ok && !state.stroke && !state.running) {
          this.view?.floorView();
        }
        return result;
      },
      pass: () => this.dispatch({ type: 'pass/start' }),
      'floor-hard': () => this.setFloor('hard'),
      'floor-soft': () => this.setFloor('soft'),
      'reset-all': () => this.resetAll(),
      'reset-dust': () => this.dispatch({ type: 'pickup/reset' }),
      'floor-view': () => this.view?.floorView(),
      airflow: () => this.dispatch({ type: 'airflow/set', on: !state.airflow }),
    };
    return Object.hasOwn(table, name) ? table[name]() : null;
  }

  cameraAction(name) {
    const orbit = this.orbit;
    if (name === 'labels') {
      this.dispatch({ type: 'labels/set', on: !this.store.getState().labels });
    } else if (name === 'auto-turn') {
      this.dispatch({ type: 'autoTurn/set', on: !this.store.getState().autoTurn });
    } else if (orbit && (name === 'rotate-left' || name === 'rotate-right')) {
      orbit.rotateBy(name === 'rotate-left' ? -TURN_STEP : TURN_STEP, 0);
    } else if (orbit && name === 'zoom-in') {
      orbit.zoomIn();
    } else if (orbit && name === 'zoom-out') {
      orbit.zoomOut();
    } else if (orbit && name === 'reset') {
      this.view.resetFraming();
      orbit.reset();
      this.view.frameOpening(this.store.getState().opening);
    }
  }

  /** The learner chose a part (list or model). Parts inside the shell are revealed first, so what they chose can be seen. */
  select(id, { fly = false } = {}) {
    if (!this.dispatch({ type: 'part/select', id }).ok || id === null) {
      return;
    }
    this.reveal(id);
    if (fly) {
      this.view?.flyToPart(id);
    }
  }

  reveal(id) {
    const state = this.store.getState();
    const need = revealOpening(partLayer(id));
    if (!isHidden(MACHINE_ID, id) || isCutaway(state) || state.opening >= need) {
      return;
    }
    if (state.running) {
      this.dispatch({ type: 'layers/set', hidden: [...state.hiddenLayers, SHELL_LAYER] });
    } else {
      this.dispatch({ type: 'opening/set', value: need });
    }
  }

  /** A click on the model: the orange rocker on the floor tool also changes the floor setting. */
  pickedOnModel(id, info) {
    if (info?.hit?.object?.userData?.floorSwitch) {
      this.setFloor(this.store.getState().floor === 'hard' ? 'soft' : 'hard');
    }
    this.select(id);
  }

  escape() {
    const state = this.store.getState();
    if (state.selected) {
      this.select(null);
      return true;
    }
    if (this.shell.isOpen()) {
      this.shell.closePanels();
      return true;
    }
    return false;
  }

  /** The R key: deselect the part and recentre the camera. The machine's state is left alone. */
  recentre() {
    this.dispatch({ type: 'part/select', id: null });
    this.notes.clear();
    this.cameraAction('reset');
  }

  resetAll() {
    this.guide?.stopGuide();
    this.resetView();
  }

  resetView() {
    this.dispatch({ type: 'reset' });
    this.notes.clear();
    this.view?.picker.clearHover();
    this.view?.resetFraming();
    this.orbit?.reset();
    this.controls.open(false);
    this.faults.setFault(null);
  }

  // ---- the guide: each step may do what it says, once its words have been spoken ----
  guideStep(frame, phase) {
    if (phase === 'start') {
      if (frame.target === 'startup') {
        this.controls.open(true);
      }
      return;
    }
    const steps = {
      inside: () => this.setOpening(100),
      point: () => this.select('cover'),
      outside: () => {
        this.select(null);
        this.setOpening(0);
      },
      connect: () => {
        this.setOpening(0);
        this.dispatch({ type: 'plug/set', on: true });
      },
      run: () => this.runMachine(true),
      see: () => this.dispatch({ type: 'layers/set', hidden: [] }),
      isolate: () => {
        this.dispatch({ type: 'power/set', on: false });
        this.dispatch({ type: 'plug/set', on: false });
      },
    };
    steps[frame.id]?.();
  }

  guideEnded(interacted) {
    this.dispatch({ type: 'guide/set', kind: null });
    if (!interacted) {
      this.resetView();
    }
  }

  // ---- painting ----
  faultParts(id) {
    return this.machine.faults.find((fault) => fault.id === id)?.parts ?? [];
  }

  render(state) {
    if (!this.shell) {
      return;
    }
    this.shell.setRunning(state.running);
    this.shell.setStatus(state.notice);
    this.controls.paint(state);
    const seeThrough = state.running ? isCutaway(state) : state.opening > 0;
    this.$inside.text(state.running ? (seeThrough ? 'See outside' : 'View inside') : (seeThrough ? 'View outside' : 'View inside')).attr('aria-pressed', String(seeThrough));
    this.$camera.find('[data-camera="labels"]').attr('aria-pressed', String(state.labels));
    this.$camera.find('[data-camera="auto-turn"]').attr('aria-pressed', String(state.autoTurn));
    this.teardown.setOpening(state.opening);
    this.dock.setHidden(state.hiddenLayers);
    this.panel.setSelected(state.selected);
    this.faults.setFault(state.fault);
    this.info.paint(state.checks);

    const related = this.faultParts(state.fault);
    this.panel.setRelated(related);
    const key = related.join(',');
    if (this.scene && key !== this.faultKey) {
      this.faultKey = key;
      this.scene.highlight(related);
    }
    if (state.selected !== this.lastSelected) {
      this.lastSelected = state.selected;
      this.noteFor(state.selected);
    }
    this.keepDustFresh(state);
    this.view?.applyState(state);
  }

  noteFor(id) {
    const part = this.machine.parts.find((item) => item.id === id);
    if (part) {
      this.notes.pushNote(part.id, { title: part.name, eyebrow: part.group ?? '', text: brief(part.body), more: part.why, safety: part.safety });
    }
  }

  /** When every marker has been picked up and the tool keeps sweeping, put fresh dust down after a pause so the practice can go on. */
  keepDustFresh(state) {
    const done = state.stroke && collected(state) === (state.dust.length || DUST.count);
    if (done && !this.cancelRefill) {
      this.cancelRefill = this.lifecycle.timeout(() => {
        this.cancelRefill = null;
        this.dispatch({ type: 'pickup/reset' });
      }, DUST.refillMs);
    } else if (!done && this.cancelRefill) {
      this.cancelRefill();
      this.cancelRefill = null;
    }
  }
}
