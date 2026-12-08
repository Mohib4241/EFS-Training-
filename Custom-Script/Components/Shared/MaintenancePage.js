import { MACHINE_MODULES, MAINTENANCE_MODULE } from '../../Config/MachineRegistry.js';
import { $ } from '../../Utils/jq.js';
import { escapeHtml } from '../../Utils/DOMUtils.js';

// Checklist progress for the page session, by machine id: leaving the checklist and coming back keeps what was practised.
const PROGRESS = new Map();

/** Forget the saved progress (used by tests). */
export const clearChecklistProgress = () => PROGRESS.clear();

/**
 * Shared by the two Maintenance Checklist pages. Without a machine in the address it lists the machines of that
 * department; with one it loads the Maintenance Checklist module for it, and gives it the loader of the machine's own 3D model
 * (MACHINE_MODULES[id].scene) when the machine has one, so its inspection lessons play inside that model.
 */
export default class MaintenancePage {
  #component = null;
  #release = null;
  #destroyed = false;
  #mounting = false;

  constructor(ctx, department, module = MAINTENANCE_MODULE) {
    this.module = module;
    this.ctx = ctx;
    this.department = department;
    this.title = 'Maintenance Checklist';
  }

  async mount($root, params) {
    if (!params.id) {
      await this.#list($root);
      return;
    }
    const [machine, maintenance] = await Promise.all([this.ctx.data.getMachine(params.id), this.ctx.data.getMaintenance(params.id)]);
    if (this.#destroyed) {
      return;
    }
    this.title = `${machine.short} maintenance`;
    $root.find('[data-select]').prop('hidden', true);
    $root.find('[data-title]').text(`Maintenance Checklist · ${machine.short}`);
    $root.find('[data-equipment-link]').attr('href', machine.route).prop('hidden', false);
    const [loaded, release] = await Promise.all([this.module.load(), this.ctx.assets.useStyles(this.module.styles)]);
    this.#release = release;
    if (this.#destroyed) {
      this.#teardown();
      return;
    }
    this.#component = new loaded.default({
      machine,
      maintenance,
      department: this.department,
      ctx: this.ctx,
      loadScene: MACHINE_MODULES[machine.id]?.scene,
      progress: PROGRESS.get(machine.id),
      onProgress: (snapshot) => PROGRESS.set(machine.id, snapshot),
    });
    this.#mounting = true;
    try {
      await this.#component.mount($root.find('[data-maintenance-host]'));
    } finally {
      this.#mounting = false;
      if (this.#destroyed) {
        this.#teardown();
      }
    }
  }

  async #list($root) {
    const machines = await this.ctx.data.getMachinesFor(this.department);
    const $list = $root.find('[data-select-list]');
    $list.html(machines.map((machine) => `<li><a class="card" href="${escapeHtml(machine.maintenanceRoute)}"><span class="card-eyebrow">${escapeHtml(machine.category ?? '')}</span><strong>${escapeHtml(machine.name)}</strong><span class="card-cta">Open the checklist →</span></a></li>`).join(''));
    $root.find('[data-maintenance-host]').prop('hidden', true);
    $($root).find('[data-select]').prop('hidden', false);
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
