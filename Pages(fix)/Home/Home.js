import { escapeHtml } from '../../Custom-Script/Utils/DOMUtils.js';
import { DEPARTMENTS } from '../../Custom-Script/Utils/Constants.js';
import Lifecycle from '../../Custom-Script/Components/Shared/Lifecycle.js';
import HomePreview from './HomePreview.js';

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** One machine of a track: its name, who makes it, and a real link to its page. */
function trackRow(machine) {
  const detail = [machine.brand, machine.category].filter(Boolean).join(' · ');
  const name = escapeHtml(machine.name);
  return `<li class="track-row"><div><strong>${name}</strong>${detail ? `<small>${escapeHtml(detail)}</small>` : ''}</div>`
    + `<a class="pill-link" href="${escapeHtml(machine.route)}">Start<span class="sr-text"> ${name}</span> <span aria-hidden="true">→</span></a></li>`;
}

/**
 * Home: the page a learner lands on. The wording is in Home.html; this fills in what the data knows (how many machines,
 * which ones are in each track) and runs the quiet preview card in the hero. It loads no machine and no Three.js.
 */
export default class HomePage {
  constructor(ctx) {
    this.ctx = ctx;
    this.title = 'Home';
    this.lifecycle = new Lifecycle();
  }

  async mount($root) {
    const { machines } = await this.ctx.data.getMachines();
    if (this.lifecycle.destroyed) {
      return;
    }
    $root.find('[data-machine-count]').text(String(machines.length));
    $root.find('[data-line-count]').text(String(new Set(machines.map((machine) => machine.department)).size));
    Object.values(DEPARTMENTS).forEach((department) => {
      const list = machines.filter((machine) => machine.department === department);
      const $track = $root.find(`[data-track="${department}"]`);
      $track.find('[data-track-count]').text(plural(list.length, 'machine'));
      $track.find('[data-track-list]').html(list.map(trackRow).join(''));
    });
    new HomePreview($root.find('[data-sim-preview]'), this.lifecycle).start();
  }

  destroy() {
    this.lifecycle.destroy();
  }
}
