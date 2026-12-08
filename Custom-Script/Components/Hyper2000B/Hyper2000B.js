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
import Tooltip from '../Shared/Tooltip.js';
import Guide from '../Shared/Guide.js';
import KeyboardShortcuts, { machineShortcuts } from '../Shared/KeyboardShortcuts.js';
import { layerList } from '../Shared/Layers.js';
import {
  LOOK, MACHINE_ID, OPENING, TIMING,
} from './Hyper2000BConfig.js';
import {
  createInitialState, createReducer, feedbackFor, operatingResult,
} from './Hyper2000BState.js';
import OperatePanel from './Hyper2000BOperate.js';
import { createView } from './Hyper2000BView.js';

/**
 * The HYPER 2000B machine page: a 3D teaching model of a walk-behind scrubber dryer with staged teardown, selectable parts,
 * a fault finder, a folded operating panel (battery, brush, solution, suction, floor contact) and the Guide.
 * It composes the shared components; the rules are in Hyper2000BState.js, the numbers in Hyper2000BConfig.js and the shapes in
 * Hyper2000BScene.js. Options (all optional, for tests): createView, rigOptions, sceneOptions, audioIndex.
 */
export default class Hyper2000B extends MachineComponent {
  /** The page heading may take its own words from here (see EquipmentPage). */
  static look = LOOK;

  createStore() {
    this.previous = createInitialState();
    return new Store(createReducer(this.machine), createInitialState);
  }

  get state() {
    return this.store.getState();
  }

  /** Change the state through the reducer. A refused change is explained under the machine. */
  act(action) {
    const result = this.store.dispatch(action);
    if (!result.ok) {
      this.shell.setStatus(result.reason);
    }
    return result;
  }

  buildDom() {
    const { machine, lifecycle } = this;
    const shell = new MachineShell({
      $host: this.$host,
      lifecycle,
      machine,
      tiles: LOOK.tiles,
      caption: LOOK.caption,
      start: { label: 'Start the machine', activeLabel: 'Stop the machine', onToggle: (running) => this.startOrStop(running) },
    });
    this.shell = shell;
    shell.$root.addClass('hyper-shell');

    // the stage: canvas, camera buttons, notes, hover tip
    this.$canvas = el('canvas', {
      class: 'hyper-canvas',
      tabindex: '0',
      'aria-label': `${machine.name} teaching model. Drag to turn it, scroll or pinch to zoom, click a part to choose it. Up and Down arrows open and close the machine, Home puts it together, End takes it apart, Left and Right turn it, plus and minus zoom, 0 resets the view.`,
    });
    this.$fallback = el('p', { class: 'hyper-fallback', hidden: true }, '3D is unavailable here. Use the parts list and the fault finder instead.');
    this.$anchor = el('span', { class: 'hyper-hover-anchor', 'aria-hidden': 'true' });
    this.$cameraBar = el('div', { class: 'hyper-camera', role: 'group', 'aria-label': 'Camera' });
    this.cameraButtons = [['zoom-in', 'Zoom in', '+'], ['zoom-out', 'Zoom out', '−'], ['reset', 'Reset view', '↺']].map(([action, label, glyph]) => {
      const $button = el('button', { type: 'button', class: 'hyper-camera-button', 'data-camera': action, 'aria-label': label }, glyph);
      this.$cameraBar.append($button);
      return [$button, label];
    });
    shell.$stage.append(this.$canvas, this.$fallback, this.$cameraBar, this.$anchor);
    this.notes = new PartNotes({ $host: shell.$stage, lifecycle, ms: TIMING.noteMs });
    this.tips = new Tooltip({ $container: shell.$stage, lifecycle });
    this.cameraButtons.forEach(([$button, label]) => this.tips.attach($button, label));

    // "View inside" and the maintenance link are guide tiles; the operating controls open inside the Start tile
    this.$inside = shell.tile('inside').$button.addClass('hyper-inside').attr('aria-pressed', 'false');
    this.operate = new OperatePanel({
      $host: shell.tile('start').$body,
      lifecycle,
      isOpen: () => shell.tiles.isExpanded('start'),
      setOpen: (on) => shell.expandTile('start', on),
      onConnect: () => {
        this.assemble();
        this.act({ type: 'connect' });
      },
      onRun: () => (this.state.running ? this.startOrStop(false) : this.startOrStop(true, { needBattery: true })),
      onFunction: (key, value) => this.act({ type: 'function', key, value }),
      onContact: (part, down) => this.act({ type: 'contact', part, down }),
      onFlow: (value) => this.act({ type: 'flow', value }),
    });

    // the panels: view options, fault finder, parts, teardown, layers
    this.buildViewOptions(shell.$panels);
    this.faults = new FaultFinder({ $host: shell.$panels, lifecycle, faults: machine.faults, onChange: (id) => this.chooseFault(id) });
    this.partPanel = new PartPanel({
      $host: shell.$panels,
      lifecycle,
      machine,
      onSelect: (id) => this.choosePart(id, 'panel'),
      onHover: (id) => this.view?.setHover(id),
    });
    this.teardown = new TeardownControls({ $host: shell.$teardown, lifecycle, onChange: (value) => this.act({ type: 'open', value }) });
    this.dock = new LayerDock({
      $host: shell.$dock, lifecycle, layers: layerList(MACHINE_ID, machine.parts), onChange: (hidden) => this.act({ type: 'layers', hidden }),
    });
  }

  buildViewOptions($host) {
    const $group = el('fieldset', { class: 'hyper-group hyper-view-options' });
    $group.append(el('legend', {}, 'View'));
    [['labels', 'Part names on the model'], ['inside', 'See-through shell (cutaway)'], ['autoOrbit', 'Slow turntable']].forEach(([key, label]) => {
      const $label = el('label', { class: 'hyper-check' });
      $label.append(el('input', { type: 'checkbox', 'data-view': key }), el('span', {}, label));
      $group.append($label);
    });
    this.$reset = el('button', { type: 'button', class: 'button button-ghost hyper-reset' }, 'Reset machine');
    $group.append(this.$reset);
    $host.append($group);
    this.$viewOptions = $group;
  }

  async createScene() {
    const factory = this.options.createView ?? createView;
    try {
      this.view = await factory({
        canvas: this.$canvas.get(0),
        $stage: this.shell.$stage,
        lifecycle: this.lifecycle,
        machine: this.machine,
        onHover: (id, info) => this.hoverPart(id, info),
        onSelect: (id) => this.choosePart(id, 'canvas'),
        onKey: (key) => this.pageKey(key),
        rigOptions: this.options.rigOptions,
        sceneOptions: this.options.sceneOptions,
      });
    } catch (error) {
      console.warn('HYPER 2000B 3D is unavailable:', error.message);
      this.view = null;
      this.$fallback.prop('hidden', false);
    }
    await this.mountGuide();
  }

  async mountGuide() {
    if (this.lifecycle.destroyed) {
      return;
    }
    const guide = new Guide({
      machine: this.machine,
      ctx: this.ctx,
      $host: this.shell.$guide,
      audioIndex: this.options.audioIndex ?? null,
      targets: {
        canvas: this.$canvas.get(0), inside: this.$inside, startup: this.shell.tile('start').$item, maintenance: this.shell.tile('maintenance').$button,
      },
      onFrame: (frame, phase) => this.guideFrame(frame, phase),
      onTourStart: () => this.tourStart(),
      onTourEnd: (info) => this.tourEnd(info),
    });
    this.lifecycle.add(() => guide.destroy());
    try {
      await guide.mount();
      this.guide = guide;
    } catch (error) {
      console.warn('HYPER 2000B guide is unavailable:', error.message);
    }
  }

  bindEvents() {
    const { lifecycle, shell } = this;
    this.shortcuts = new KeyboardShortcuts({
      lifecycle,
      scope: this.$host.get(0),
      table: machineShortcuts({
        getOpening: () => this.state.opening,
        setOpening: (value) => this.act({ type: 'open', value }),
        reset: () => this.recentre(),
        toggleParts: () => shell.togglePanels(),
        escape: () => this.escape(),
        step: OPENING.step,
      }),
    });
    lifecycle.on(this.$inside, 'click', () => this.toggleInside());
    lifecycle.on(this.$reset, 'click', () => this.resetAll());
    lifecycle.on(this.$cameraBar, 'click', '[data-camera]', (event) => {
      const action = $(event.currentTarget).attr('data-camera');
      if (action === 'zoom-in') {
        this.view?.zoomIn();
      } else if (action === 'zoom-out') {
        this.view?.zoomOut();
      } else {
        this.view?.resetCamera();
      }
    });
    lifecycle.on(this.$viewOptions, 'change', 'input[data-view]', (event) => {
      const key = $(event.currentTarget).attr('data-view');
      this.act({ type: key, value: event.currentTarget.checked });
    });
    lifecycle.add(this.store.subscribe((state, action) => {
      const message = action.type === 'reset' ? 'Reset. Virtual battery isolated and machine stopped.' : feedbackFor(this.previous, state);
      this.previous = state;
      if (message) {
        shell.setStatus(message);
      }
    }));
  }

  // ---- what the learner can do ----
  /** Keys the orbit camera would otherwise take on the canvas: Up, Down, Home, End open and close; 0 resets the view. */
  pageKey(key) {
    if (key === '0') {
      this.view?.resetCamera();
      return true;
    }
    const action = this.shortcuts?.table.get(key);
    if (!action) {
      return false;
    }
    action();
    return true;
  }

  escape() {
    if (this.shell.isOpen()) {
      this.shell.closePanels();
      return true;
    }
    if (this.state.selected !== null) {
      return this.act({ type: 'select', id: null }).ok;
    }
    return false;
  }

  /** The machine must be put together before it can have power: close it, and show the inside so the working parts can be seen. */
  assemble() {
    if (this.state.opening > 0) {
      this.act({ type: 'open', value: 0 });
      this.act({ type: 'inside', value: true });
    }
  }

  startOrStop(running, { needBattery = false } = {}) {
    if (running) {
      if (needBattery && !this.state.connected) {
        this.act({ type: 'run', value: true }); // refused, and the reason is shown
        return;
      }
      this.assemble();
      this.act({ type: 'connect', value: true });
      this.act({ type: 'run', value: true });
      this.act({ type: 'inside', value: true });
    } else {
      this.act({ type: 'run', value: false });
      this.act({ type: 'inside', value: false });
    }
    this.shell.setRunning(this.state.running);
  }

  /** "View inside": opens the machine out; while it runs it cannot open, so it turns the shell see-through instead. */
  toggleInside() {
    const { running, seeInside, opening } = this.state;
    if (running) {
      this.act({ type: 'inside', value: !seeInside });
    } else {
      this.act({ type: 'open', value: opening > 0 ? 0 : 100 });
    }
  }

  choosePart(id, source) {
    const result = this.act({ type: 'select', id });
    if (!result.ok || id === null) {
      return;
    }
    const part = this.machine.parts.find((item) => item.id === id);
    this.notes.pushNote(id, { title: part.name, eyebrow: part.group, text: brief(part.body) });
    this.guide?.speakPart(id);
    if (source === 'panel') {
      this.view?.flyTo(id);
    }
  }

  chooseFault(id) {
    this.act({ type: 'fault', id });
    const fault = this.machine.faults.find((item) => item.id === id);
    if (fault?.parts[0]) {
      this.view?.flyTo(fault.parts[0]);
    }
  }

  hoverPart(id, info) {
    this.partPanel.setHovered(id);
    const part = this.machine.parts.find((item) => item.id === id);
    if (!part || !info?.point) {
      this.tips.hide();
      return;
    }
    this.$anchor.css({ left: `${Math.round(info.point.x)}px`, top: `${Math.round(info.point.y)}px` });
    this.tips.attach(this.$anchor, part.name);
    this.tips.show(this.$anchor);
  }

  /** The R key: deselect the part and recentre the camera. The machine's state is left alone. */
  recentre() {
    this.act({ type: 'select', id: null });
    this.notes.clear();
    this.view?.resetCamera();
  }

  resetAll() {
    this.act({ type: 'reset' });
    this.notes.clear();
    this.view?.resetCamera();
  }

  // ---- the Guide ----
  guideFrame(frame, phase) {
    if (phase === 'start') {
      this.operate.open(['connect', 'run', 'see', 'isolate'].includes(frame.id));
      return;
    }
    const steps = {
      inside: () => this.act({ type: 'open', value: 100 }),
      point: () => this.choosePart('controls', 'guide'),
      outside: () => {
        this.act({ type: 'select', id: null });
        this.act({ type: 'open', value: 0 });
      },
      connect: () => {
        this.assemble();
        this.act({ type: 'connect', value: true });
      },
      run: () => this.startOrStop(true),
      see: () => {
        if (!this.state.running) {
          this.startOrStop(true);
        }
        this.act({ type: 'inside', value: false });
      },
      isolate: () => this.act({ type: 'isolate' }),
    };
    steps[frame.id]?.();
  }

  tourStart() {
    this.snapshot = { opening: this.state.opening, selected: this.state.selected };
    this.act({ type: 'reset' });
    this.view?.resetCamera();
  }

  tourEnd({ interacted }) {
    this.operate.open(false);
    if (interacted || !this.snapshot) {
      return;
    }
    this.act({ type: 'isolate' });
    this.act({ type: 'inside', value: false });
    this.act({ type: 'open', value: this.snapshot.opening });
    this.act({ type: 'select', id: this.snapshot.selected });
    this.snapshot = null;
  }

  // ---- paint ----
  render(state) {
    if (!this.shell) {
      return;
    }
    const result = operatingResult(state);
    const fault = state.fault ? this.machine.faults.find((item) => item.id === state.fault) : null;
    const faultParts = fault ? fault.parts : [];
    this.shell.setRunning(state.running);
    this.operate.sync(state, result);
    this.teardown.setOpening(state.opening);
    this.dock.setHidden(state.hiddenLayers);
    this.faults.setFault(state.fault);
    this.partPanel.setSelected(state.selected);
    this.partPanel.setRelated(faultParts);
    const outside = state.running ? state.seeInside : state.opening > 0;
    this.$inside.attr('aria-pressed', String(outside)).text(outside ? 'View outside' : 'View inside');
    this.$viewOptions.find('input[data-view]').each((_i, node) => {
      node.checked = Boolean(state[node.getAttribute('data-view') === 'inside' ? 'seeInside' : node.getAttribute('data-view')]);
    });
    if (this.view) {
      this.view.render(state);
      this.view.setSelected(state.selected);
      if (this.paintedFault !== state.fault) {
        this.paintedFault = state.fault;
        this.view.highlight(faultParts);
      }
    }
  }
}
