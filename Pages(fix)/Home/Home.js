import { escapeHtml } from '../../Custom-Script/Utils/DOMUtils.js';
import { DEPARTMENTS } from '../../Custom-Script/Utils/Constants.js';

/** Home: the learning-academy dashboard with a card for each service line. */
export default class HomePage {
  constructor(ctx) {
    this.ctx = ctx;
    this.title = 'Home';
  }

  async mount($root) {
    const { machines } = await this.ctx.data.getMachines();
    $root.find('[data-machine-count]').text(String(machines.length));
    const lines = [
      { id: DEPARTMENTS.SOFT, title: 'Soft Services', route: '#/soft-services', text: 'Vacuum cleaners and a scrubber dryer.' },
      { id: DEPARTMENTS.HARD, title: 'Hard Services', route: '#/hard-services', text: 'Motors, an alternator, test instruments and HVAC.' },
    ];
    $root.find('[data-departments]').html(lines.map((line) => {
      const count = machines.filter((machine) => machine.department === line.id).length;
      return `<li><a class="card" href="${escapeHtml(line.route)}"><span class="card-eyebrow">${count} machines</span><strong>${escapeHtml(line.title)}</strong><span class="card-note">${escapeHtml(line.text)}</span><span class="card-cta">Open →</span></a></li>`;
    }).join(''));
  }

  destroy() {}
}
