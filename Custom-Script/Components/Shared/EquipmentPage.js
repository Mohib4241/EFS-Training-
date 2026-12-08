import { MACHINES } from '../../Utils/Constants.js';
import { MACHINE_MODULES } from '../../Config/MachineRegistry.js';
import { el } from '../../Utils/DOMUtils.js';
import Lifecycle from './Lifecycle.js';

const DEPARTMENT_NAMES = Object.freeze({ soft: 'Soft Services', hard: 'Hard Services' });

/** The small line above the title: department, maker and the model or family ("Hard Services · WEG · W22 · capacitor start/run reference"). */
export function eyebrowFor(machine, department) {
  return [DEPARTMENT_NAMES[department] ?? '', machine.brand, machine.reference ?? machine.category].filter(Boolean).join(' · ');
}

/** The words in the "Choose equipment" list: "WEG · 1 Phase" (the maker is left out when the short name already says it). */
export function optionLabel(machine) {
  const short = machine.short ?? machine.name;
  return !machine.brand || short.toLowerCase().includes(machine.brand.toLowerCase()) ? short : `${machine.brand} · ${short}`;
}

/**
 * Behaviour shared by the Soft and Hard Services equipment pages: load the machine data, fill the page heading (eyebrow, title,
 * one-sentence subtitle, "Choose equipment"), load that machine's own module and stylesheet, mount it, and offer links to its
 * maintenance lesson and the neighbouring machines. The machine puts its Guide toolbar in the heading's [data-guide-slot].
 * A machine module may carry `static look = { subtitle?, eyebrow? }` from its own Config to word its heading itself.
 */
export default class EquipmentPage {
  #component = null;
  #release = null;
  #destroyed = false;
  #mounting = false;
  #lifecycle = new Lifecycle();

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
    $root.find('[data-category]').text(eyebrowFor(machine, this.department));
    $root.find('[data-subtitle]').text(machine.intro ?? '');
    $root.find('[data-maintenance-link]').attr('href', machine.maintenanceRoute);
    this.#neighbours($root, machine.id);

    const entry = MACHINE_MODULES[machine.id];
    const [module, release] = await Promise.all([entry.load(), this.ctx.assets.useStyles(entry.styles)]);
    this.#release = release;
    const look = module.default?.look ?? {};
    $root.find('[data-subtitle]').text(look.subtitle ?? machine.intro ?? '');
    if (look.eyebrow) {
      $root.find('[data-category]').text(look.eyebrow);
    }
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
    this.#chooser($root, same, id);
    const link = (selector, machine) => (machine ? $root.find(selector).attr('href', machine.route).find('[data-name]').text(machine.short) : $root.find(selector).prop('hidden', true));
    link('[data-previous]', same[index - 1]);
    link('[data-next]', same[index + 1]);
  }

  /** "Choose equipment": every machine of this department; choosing one opens its page. */
  #chooser($root, machines, id) {
    const $select = $root.find('[data-equipment-select]');
    if ($select.length === 0) {
      return;
    }
    $select.empty();
    machines.forEach((machine) => $select.append(el('option', { value: machine.route, selected: machine.id === id }, optionLabel(machine))));
    $select.val(machines.find((machine) => machine.id === id)?.route);
    this.#lifecycle.on($select, 'change', (event) => this.#open(event.currentTarget.value));
  }

  #open(route) {
    if (this.ctx.router?.navigate) {
      this.ctx.router.navigate(route);
    } else {
      window.location.hash = route;
    }
  }

  destroy() {
    this.#destroyed = true;
    this.#lifecycle.destroy();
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
