import { MACHINES } from '../../Utils/Constants.js';
import { MACHINE_MODULES } from '../../Config/MachineRegistry.js';

/**
 * Behaviour shared by the Soft and Hard Services equipment pages: load the machine data, load that machine's own module and
 * stylesheet, mount it, and offer links to its maintenance lesson and the neighbouring machines.
 */
export default class EquipmentPage {
  #component = null;
  #release = null;
  #destroyed = false;
  #mounting = false;

  constructor(ctx, department) {
    this.ctx = ctx;
    this.department = department;
    this.title = 'Equipment';
  }

  async mount($root, params) {
    const machine = await this.ctx.data.getMachine(params.id);
    if (this.#destroyed) {
      return;
    }
    this.title = machine.name;
    $root.find('[data-title]').text(machine.name);
    $root.find('[data-category]').text(machine.category ?? '');
    $root.find('[data-maintenance-link]').attr('href', machine.maintenanceRoute);
    this.#neighbours($root, machine.id);

    const entry = MACHINE_MODULES[machine.id];
    const [module, release] = await Promise.all([entry.load(), this.ctx.assets.useStyles(entry.styles)]);
    this.#release = release;
    if (this.#destroyed) {
      this.#teardown();
      return;
    }
    this.#component = new module.default({ machine, ctx: this.ctx });
    this.#mounting = true;
    try {
      await this.#component.mount($root.find('[data-machine-host]'));
    } finally {
      this.#mounting = false;
      if (this.#destroyed) {
        this.#teardown();
      }
    }
  }

  async #neighbours($root, id) {
    let machines;
    try {
      ({ machines } = await this.ctx.data.getMachines());
    } catch (error) {
      console.warn('Neighbouring machines could not be loaded', error);
      $root.find('[data-previous], [data-next]').prop('hidden', true);
      return;
    }
    if (this.#destroyed) {
      return;
    }
    const same = MACHINES.filter((entry) => entry.department === this.department).map((entry) => machines.find((m) => m.id === entry.id)).filter(Boolean);
    const index = same.findIndex((machine) => machine.id === id);
    const link = (selector, machine) => (machine ? $root.find(selector).attr('href', machine.route).find('[data-name]').text(machine.short) : $root.find(selector).prop('hidden', true));
    link('[data-previous]', same[index - 1]);
    link('[data-next]', same[index + 1]);
  }

  destroy() {
    this.#destroyed = true;
    if (!this.#mounting) {
      this.#teardown();
    }
  }

  #teardown() {
    this.#component?.destroy();
    this.#component = null;
    this.#release?.();
    this.#release = null;
  }
}
