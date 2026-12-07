import Lifecycle from './Lifecycle.js';
import Guide from './Guide.js';

/**
 * Base class of every machine module. It fixes the order of work and the clean-up, and nothing else. A machine
 * (Junior103, Alternator, ...) extends it and supplies its own state, config and 3D scene in its own files.
 *
 *   mount():   createStore() -> buildDom() -> subscribe(render) -> createScene() -> bindEvents() -> render()
 *   destroy(): onDestroy() -> everything registered on this.lifecycle is released, newest first
 *
 * Subclass rules: use this.lifecycle for every listener, timer, frame and Three.js resource; change state only through
 * this.store.dispatch(); never touch the DOM outside this.$host.
 */
export default class MachineComponent {
  /**
   * @param {{machine: object, ctx: object}} options  machine is the MachineDto; ctx holds data, notify, assets, router; any other
   * keys (for example the maintenance data) are kept in this.options
   */
  constructor({ machine, ctx, ...options }) {
    this.options = options;
    this.machine = machine;
    this.ctx = ctx;
    this.lifecycle = new Lifecycle();
    this.store = null;
    this.$host = null;
    this.mounted = false;
  }

  /** @abstract @returns {import('./Store.js').default} */
  createStore() {
    throw new Error(`${this.constructor.name} must implement createStore()`);
  }

  /** @abstract Build this machine's markup inside this.$host. */
  buildDom() {
    throw new Error(`${this.constructor.name} must implement buildDom()`);
  }

  /** Create the Three.js scene (dynamic import of the machine's Scene file). Optional for machines without a 3D view. */
  async createScene() {}

  /** Bind events through this.lifecycle.on(...). */
  bindEvents() {}

  /** @abstract Paint the current state into the DOM and the scene. Must be cheap and idempotent. */
  render(_state) {
    throw new Error(`${this.constructor.name} must implement render()`);
  }

  onDestroy() {}

  /**
   * Build the machine's inspection mode: the maintenance data comes from options.maintenance or ctx.data.getMaintenance
   * (inspection practice is simply unavailable when it cannot be loaded). `Inspection` is the machine's own class.
   */
  async mountInspection(Inspection, { $host, onPart }) {
    let maintenance = this.options.maintenance ?? null;
    if (!maintenance && typeof this.ctx?.data?.getMaintenance === 'function') {
      try {
        maintenance = await this.ctx.data.getMaintenance(this.machine.id);
      } catch (error) {
        console.warn(`${this.machine.name} inspection data unavailable`, error);
      }
    }
    return new Inspection({ $host, machine: this.machine, tasks: maintenance?.tasks ?? [], lifecycle: this.lifecycle, onPart });
  }

  /**
   * Mount the guide (lesson player) beside the 3D view. `targets` maps the guide's step targets to elements, `onFrame`,
   * `onTourStart` and `onTourEnd` are the machine's own reactions. A guide that cannot load is skipped.
   */
  async mountGuide({ $host, targets, onFrame, onTourStart, onTourEnd }) {
    const guide = new Guide({
      machine: this.machine,
      ctx: this.ctx,
      $host,
      targets,
      audioIndex: this.options.audioIndex ?? null,
      guide: this.options.guide ?? null,
      narrator: this.options.narrator ?? {},
      onFrame,
      onTourStart,
      onTourEnd,
    });
    this.lifecycle.add(() => guide.destroy());
    try {
      await guide.mount();
    } catch (error) {
      console.warn(`${this.machine.name} guide unavailable`, error);
    }
    return guide;
  }

  async mount($host) {
    this.$host = $host;
    this.store = this.createStore();
    this.lifecycle.add(() => this.store.destroy());
    try {
      this.buildDom();
      this.lifecycle.add(this.store.subscribe((state) => this.render(state)));
      await this.createScene();
      if (this.lifecycle.destroyed) {
        return; // the learner left while the scene was loading
      }
      this.bindEvents();
      this.render(this.store.getState());
      this.mounted = true;
    } catch (error) {
      this.lifecycle.destroy();
      throw error;
    }
  }

  destroy() {
    this.onDestroy();
    this.lifecycle.destroy();
    this.$host?.empty();
    this.mounted = false;
  }
}
