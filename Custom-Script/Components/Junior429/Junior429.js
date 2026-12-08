import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';
import MachineComponent from '../Shared/MachineComponent.js';
import Store from '../Shared/Store.js';
import Lifecycle from '../Shared/Lifecycle.js';
import MachineShell from '../Shared/MachineShell.js';
import TeardownControls from '../Shared/TeardownControls.js';
import LayerDock from '../Shared/LayerDock.js';
import PartPanel from '../Shared/PartPanel.js';
import PartNotes, { brief } from '../Shared/PartNotes.js';
import FaultFinder from '../Shared/FaultFinder.js';
import KeyboardShortcuts, { machineShortcuts } from '../Shared/KeyboardShortcuts.js';
import Tooltip from '../Shared/Tooltip.js';
import { layerList } from '../Shared/Layers.js';
import { loadThree } from '../Shared/ThreeLoader.js';
import { initialJunior429, reduceJunior429 } from './Junior429State.js';
import { faultsForMode, partsForMode } from './Junior429Faults.js';
import { buildControls } from './Junior429Controls.js';
import { createLabels } from './Junior429Labels.js';
import { createStage } from './Junior429Stage.js';
import {
  guideEnd, guideStart, guideStep, isolateAll, mountGuide, openFacts,
} from './Junior429Guide.js';
import {
  HOVER_CARD, KEY_STEP, LOOK, MACHINE_ID, MAX_NOTES, NOTE_MS, SAFETY,
} from './Junior429Config.js';

const CAMERA_ACTIONS = { 'zoom-in': 'zoom-in', 'zoom-out': 'zoom-out', 'rotate-left': 'rotate-left', 'rotate-right': 'rotate-right', 'camera-reset': 'reset', 'floor-view': 'floor' };
const FLAGS = { labels: 'labels/set', airflow: 'airflow/set', cutaway: 'cutaway/set', orbit: 'autoOrbit/set' };

/** The default stage: loads three on demand and builds the studio, the 429 scene, the camera and the picker. Tests pass options.createStage instead. */
async function defaultCreateStage(config) {
  const THREE = await loadThree();
  return createStage({ THREE, ...config });
}

/**
 * The Junior 429 wet-and-dry vacuum page. State and rules are in Junior429State, numbers and wording in Junior429Config, the 3D model in
 * Junior429Scene; this file wires them to the shared components (shell, teardown slider, layer dock, parts list, notes, fault finder,
 * guide, keyboard) and keeps nothing of its own: every change goes through store.dispatch.
 *
 * options (all optional): createStage(config) -> stage (tests, or a host with its own renderer); guide (a GuideDto, skips loading it);
 * audioIndex (Data/Guide/audio-index.json); narrator (speech overrides for the Guide).
 */
export default class Junior429 extends MachineComponent {
  /** The page heading may take its own words from here (see EquipmentPage). */
  static look = LOOK;

  createStore() {
    return new Store(reduceJunior429, initialJunior429);
  }

  buildDom() {
    this.stage = null;
    this.guide = null;
    this.last = null;
    this.hoverPoint = null;
    this.snapshot = null;
    this.modeKey = null;
    this.modeLifecycle = null;
    this.shell = new MachineShell({
      $host: this.$host,
      lifecycle: this.lifecycle,
      machine: this.machine,
      tiles: LOOK.tiles,
      caption: LOOK.caption,
      start: { label: 'Start the machine', activeLabel: 'Stop the machine', onToggle: (running) => this.start(running) },
    });
    // "View inside" and the maintenance link are guide tiles; the steps and the settings open inside theirs.
    this.$inside = this.shell.tile('inside').$button.addClass('j429-inside').attr({ 'aria-pressed': 'false', 'data-tip': 'Open the machine so every part can be seen' });

    this.$canvas = el('canvas', {
      class: 'j429-canvas',
      role: 'application',
      'aria-roledescription': '3D machine model',
      'aria-label': `Interactive ${this.machine.name} teaching model. Drag to turn it, scroll or pinch to zoom, plus and minus zoom, arrow left and right turn it, arrow up and down open and close it, Home assembles, End explodes.`,
    });
    this.$loading = el('p', { class: 'j429-loading', role: 'status' }, 'Loading the 3D model…');
    this.$hover = el('div', { class: 'j429-hover', 'aria-hidden': 'true', hidden: true });
    this.$hover.append(el('strong', { 'data-role': 'name' }), el('span', { 'data-role': 'about' }));
    this.$camera = el('div', { class: 'j429-camera', role: 'group', 'aria-label': 'Camera' });
    [['zoom-in', '+', 'Zoom in'], ['zoom-out', '−', 'Zoom out'], ['camera-reset', 'Reset', 'Reset the camera']].forEach(([act, text, label]) => {
      this.$camera.append(el('button', { type: 'button', class: 'j429-camera-button', 'data-act': act, 'aria-label': label, 'data-tip': label }, text));
    });
    this.shell.$stage.append(this.$canvas, this.$loading, this.$hover, this.$camera);

    this.notes = new PartNotes({ $host: this.shell.$stage, lifecycle: this.lifecycle, max: MAX_NOTES, ms: NOTE_MS });
    this.tooltips = new Tooltip({ $container: this.shell.$root, lifecycle: this.lifecycle });

    this.controls = buildControls({
      $host: this.shell.$panels,
      lifecycle: this.lifecycle,
      onAct: (name, value) => this.act(name, value),
      $start: this.shell.tile('start').$body,
      $settings: this.shell.tile('settings').$body,
    });
    this.teardown = new TeardownControls({ $host: this.shell.$teardown, lifecycle: this.lifecycle, onChange: (value) => this.send({ type: 'opening/set', value }) });
    this.dock = new LayerDock({
      $host: this.shell.$dock,
      lifecycle: this.lifecycle,
      layers: layerList(MACHINE_ID, this.machine.parts),
      onChange: (hidden) => this.send({ type: 'layers/set', hidden }),
    });
    this.controls.$root.prepend(el('p', { class: 'j429-note j429-safety' }, SAFETY));
    this.tooltips.attach(this.$inside, this.$inside.attr('data-tip'));
    [this.controls.$root, this.shell.tile('start').$body, this.shell.tile('settings').$body, this.$camera].forEach(($scope) => $scope.find('[data-tip]').each((_i, node) => {
      this.tooltips.attach($(node), $(node).attr('data-tip'));
    }));
    this.labels = createLabels({
      $host: this.shell.$stage,
      parts: this.machine.parts.filter((part) => part.id !== 'overview'),
      project: (id) => this.stage?.project(id) ?? null,
    });
    this.lifecycle.add(() => this.labels.destroy());
  }

  // ---- the scene ----
  async createScene() {
    this.bindCanvasKeys();
    const factory = this.options.createStage ?? defaultCreateStage;
    try {
      const stage = await factory({
        canvas: this.$canvas.get(0),
        lifecycle: this.lifecycle,
        machine: this.machine,
        onHover: (id, info) => this.hover(id, info),
        onSelect: (id) => this.choosePart(id, { fly: false }),
        onPickup: (picked) => this.send({ type: 'pickup/progress', picked }),
        onContextLost: () => this.fail('The 3D view lost its graphics context. Reload the page to try again. The parts list still works.'),
      });
      if (this.lifecycle.destroyed) {
        return;
      }
      this.stage = stage;
      this.$loading.remove();
      this.lifecycle.add(stage.onFrame(() => this.labels.update()));
    } catch (error) {
      console.warn('3D view unavailable:', error.message);
      this.fail('The 3D model could not start on this device. The parts list, the fault finder and the guide still work.');
    }
    await mountGuide(this);
  }

  fail(text) {
    this.$loading.text(text).attr('role', 'alert');
    if (!this.$loading.parent().length) {
      this.shell.$stage.append(this.$loading);
    }
  }

  // ---- doing things: every change is a dispatch; a refusal shows its reason as the status ----
  send(action) {
    const result = this.store.dispatch(action);
    if (!result.ok && result.reason && action.type !== 'message/set') {
      this.store.dispatch({ type: 'message/set', text: result.reason });
    }
    return result.ok;
  }

  get state() {
    return this.store.getState();
  }

  /** Put the machine back together (which isolates it) so the plug can go in. */
  assemble() {
    if (this.state.opening > 0) {
      this.send({ type: 'opening/set', value: 0 });
      this.send({ type: 'message/set', text: 'Machine put back together to run.' });
    }
  }

  plug() {
    this.assemble();
    return this.send({ type: 'plug/toggle' });
  }

  /** The big button: assemble, plug in and switch on, or switch off. */
  start(running) {
    if (!running) {
      if (this.state.running) {
        this.send({ type: 'power/toggle' });
      }
    } else {
      this.assemble();
      if (!this.state.connected) {
        this.send({ type: 'plug/toggle' });
      }
      if (!this.state.running) {
        this.send({ type: 'power/toggle' });
      }
    }
    this.shell.setRunning(this.state.running);
  }

  stopAll() {
    if (this.state.running) {
      this.send({ type: 'power/toggle' });
    }
    if (this.state.connected) {
      this.send({ type: 'plug/toggle' });
    }
  }

  step(delta) {
    return this.send({ type: 'opening/set', value: Math.min(100, Math.max(0, this.state.opening + delta)) });
  }

  choosePart(id, { fly }) {
    const ok = this.send({ type: 'select', part: id });
    if (ok && fly && id) {
      this.stage?.cameraAction('focus', id);
    }
  }

  hover(id, info) {
    this.hoverPoint = info?.point ?? null;
    this.send({ type: 'hover', part: id });
    this.paintHover(this.state);
    if (id) {
      this.guide?.speakPart(id);
    }
  }

  /** The R key: deselect the part and recentre the camera. The machine's state is left alone. */
  recentre() {
    this.send({ type: 'select', part: null });
    this.stage?.cameraAction('reset');
    this.notes.clear();
  }

  resetAll() {
    this.send({ type: 'reset' });
    this.stage?.cameraAction('reset');
    this.notes.clear();
  }

  act(name, value) {
    const state = this.state;
    if (name === 'pickup') {
      this.send({ type: 'pickup/set', mode: value });
    } else if (name === 'floor') {
      this.send({ type: 'floor/set', mode: value });
    } else if (name === 'plug') {
      this.plug();
    } else if (name === 'power') {
      this.send({ type: 'power/toggle' });
    } else if (name === 'stroke') {
      this.send({ type: 'stroke/set', on: !state.stroke });
      if (!state.stroke) {
        this.stage?.cameraAction('floor');
      }
    } else if (name === 'pass') {
      if (this.send({ type: 'pickup/pass' })) {
        this.stage?.cameraAction('floor');
      }
    } else if (name === 'markers') {
      this.send({ type: 'pickup/reset' });
    } else if (Object.hasOwn(CAMERA_ACTIONS, name)) {
      this.stage?.cameraAction(CAMERA_ACTIONS[name]);
    } else if (Object.hasOwn(FLAGS, name)) {
      this.send({ type: FLAGS[name], on: !state[name === 'orbit' ? 'autoOrbit' : name] });
    } else if (name === 'reset') {
      this.resetAll();
    } else if (name === 'facts') {
      this.showFacts();
    }
  }

  // ---- the guide and the facts dialog (the work is in Junior429Guide.js) ----
  guideStart(kind) {
    guideStart(this, kind);
  }

  guideEnd(info) {
    guideEnd(this, info);
  }

  guideStep(id) {
    guideStep(this, id);
  }

  isolateAll() {
    isolateAll(this);
  }

  showFacts() {
    return openFacts(this);
  }

  // ---- events ----
  /** ArrowUp and ArrowDown on the focused model open and close it (the camera keeps ArrowLeft, ArrowRight, plus, minus and 0). Must be bound before the orbit camera. */
  bindCanvasKeys() {
    this.lifecycle.listen(this.$canvas.get(0), 'keydown', (event) => {
      if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        event.stopImmediatePropagation();
        this.step(event.key === 'ArrowUp' ? KEY_STEP : -KEY_STEP);
      }
    });
  }

  bindEvents() {
    this.lifecycle.on(this.$inside, 'click', () => this.send({ type: 'opening/set', value: this.state.opening > 0 ? 0 : 100 }));
    this.lifecycle.on(this.$camera, 'click', '[data-act]', (event) => this.act($(event.currentTarget).attr('data-act'), null));
    this.lifecycle.listen(this.$canvas.get(0), 'pointermove', (event) => {
      if (this.hoverPoint && this.state.hovered) {
        const rect = this.$canvas.get(0).getBoundingClientRect();
        this.hoverPoint = { x: event.clientX - rect.left, y: event.clientY - rect.top };
        this.paintHover(this.state);
      }
    });
    this.keys = new KeyboardShortcuts({
      lifecycle: this.lifecycle,
      scope: this.$host.get(0),
      table: machineShortcuts({
        getOpening: () => this.state.opening,
        setOpening: (value) => this.send({ type: 'opening/set', value }),
        reset: () => this.recentre(),
        toggleParts: () => this.shell.togglePanels(),
        step: KEY_STEP,
        escape: () => {
          if (this.shell.isOpen()) {
            this.shell.closePanels();
            this.shell.$partsButton.get(0).focus();
            return true;
          }
          return this.state.selected === null ? false : this.send({ type: 'select', part: null });
        },
      }),
    });
  }

  // ---- painting: cheap and idempotent ----
  /** The parts list and the fault finder depend on the setup (wet or dry); they are rebuilt when it changes. */
  syncMode(mode) {
    this.modeLifecycle?.destroy();
    this.modeLifecycle = new Lifecycle();
    this.lifecycle.add(() => this.modeLifecycle.destroy());
    const parts = partsForMode(this.machine, mode);
    this.controls.slots.parts.empty();
    this.controls.slots.faults.empty();
    this.parts = parts;
    this.panel = new PartPanel({
      $host: this.controls.slots.parts,
      lifecycle: this.modeLifecycle,
      machine: { id: MACHINE_ID, name: this.machine.name, intro: this.machine.intro, parts },
      onSelect: (id) => this.choosePart(id, { fly: true }),
      onHover: (id) => this.send({ type: 'hover', part: id }),
    });
    this.faults = faultsForMode(this.machine.faults, mode);
    this.faultFinder = new FaultFinder({
      $host: this.controls.slots.faults,
      lifecycle: this.modeLifecycle,
      faults: this.faults,
      onChange: (id) => this.send({ type: 'fault/set', fault: id }),
    });
    this.modeKey = mode;
  }

  paintHover(state) {
    const part = state.hovered && this.hoverPoint ? this.parts.find((item) => item.id === state.hovered) : null;
    this.$hover.prop('hidden', !part);
    if (!part) {
      return;
    }
    this.$hover.find('[data-role="name"]').text(part.name);
    this.$hover.find('[data-role="about"]').text(brief(part.body, 110));
    const stage = this.shell.$stage.get(0);
    const width = this.$hover.get(0).offsetWidth;
    const height = this.$hover.get(0).offsetHeight;
    const left = Math.max(HOVER_CARD.margin, Math.min(this.hoverPoint.x + HOVER_CARD.offsetX, (stage.clientWidth || 0) - width - HOVER_CARD.margin));
    const top = Math.max(HOVER_CARD.margin, Math.min(this.hoverPoint.y + HOVER_CARD.offsetY, (stage.clientHeight || 0) - height - HOVER_CARD.margin));
    this.$hover.css({ left: `${left}px`, top: `${top}px` });
  }

  render(state) {
    const before = this.last;
    this.last = state;
    if (this.modeKey !== state.pickupMode) {
      this.syncMode(state.pickupMode);
    }
    this.shell.setStatus(state.message);
    this.shell.setRunning(state.running);
    this.controls.paint(state);
    this.$inside.text(state.opening > 0 ? 'View outside' : 'View inside').attr('aria-pressed', String(state.opening > 0));
    this.teardown.setOpening(state.opening);
    this.dock.setHidden(state.hiddenLayers);
    if (this.panel.getSelected() !== state.selected) {
      this.panel.setSelected(state.selected);
    }
    this.panel.setHovered(state.hovered);
    const faultIds = state.fault ? this.faults.find((fault) => fault.id === state.fault)?.parts ?? [] : [];
    this.panel.setRelated(faultIds);
    this.faultFinder.setFault(this.faults.some((fault) => fault.id === state.fault) ? state.fault : null);

    if (!before || before.selected !== state.selected) {
      this.noteFor(state.selected);
    }
    this.labels.setVisible(state.labels);
    this.paintHover(state);
    if (this.stage) {
      this.stage.setState(state);
      this.stage.highlight(state.selected ? [state.selected] : [], 'selected');
      this.stage.highlight(state.hovered ? [state.hovered] : [], 'hover');
      this.stage.highlight(faultIds, 'fault');
    }
  }

  noteFor(id) {
    const part = id ? this.parts.find((item) => item.id === id) : null;
    if (!part) {
      this.notes.clear();
      return;
    }
    this.notes.pushNote(part.id, { title: part.name, eyebrow: part.group, text: part.body, more: part.why, safety: part.safety });
  }
}
