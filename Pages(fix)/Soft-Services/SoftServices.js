import { escapeHtml } from '../../Custom-Script/Utils/DOMUtils.js';

/** Soft Services start page: the machines of this department as cards. */
export default class SoftServicesPage {
  constructor(ctx) {
    this.ctx = ctx;
    this.title = 'Soft Services';
  }

  async mount($root) {
    const machines = await this.ctx.data.getMachinesFor('soft');
    $root.find('[data-machine-list]').html(machines.map((machine) => `
      <li><article class="card">
        <span class="card-eyebrow">${escapeHtml(machine.category)}</span>
        <h2>${escapeHtml(machine.name)}</h2>
        <p class="card-note">${escapeHtml(machine.brand)}</p>
        <div class="card-actions">
          <a class="button" href="${escapeHtml(machine.route)}">Explore the machine</a>
          <a class="button button-ghost" href="${escapeHtml(machine.maintenanceRoute)}">Maintenance</a>
        </div>
      </article></li>`).join(''));
  }

  destroy() {}
}
