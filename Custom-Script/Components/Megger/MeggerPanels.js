import { el } from '../../Utils/DOMUtils.js';

/**
 * The folded sections inside "Parts & controls". Only the parts list is open at first; the others stay closed until the
 * learner opens them. This builds the empty sections and hands back the hosts the real components are mounted in.
 */
const SECTIONS = [
  { key: 'parts', title: 'Parts', open: true },
  { key: 'view', title: 'View options' },
  { key: 'experiment', title: 'Try the experiment' },
  { key: 'fault', title: 'Find a fault' },
  { key: 'inspect', title: 'Inspect' },
  { key: 'quiz', title: 'Check your understanding' },
  { key: 'about', title: 'About this tester' },
];

export const VIEW_TOGGLES = [
  { key: 'labels', label: 'Part names', hint: 'Write each part name on the model.' },
  { key: 'xray', label: 'See through the case', hint: 'Make the case and rear cover see-through to show the parts inside.' },
  { key: 'flow', label: 'Show the test current', hint: 'Show the path the test current takes through the leads and the item. It runs while a test is on.' },
  { key: 'autoRotate', label: 'Turn slowly', hint: 'Let the model turn by itself. Stops for reduced motion.' },
];

function aboutBlock(machine) {
  const $about = el('div', { class: 'megger-about' });
  $about.append(el('p', {}, machine.purpose ?? ''), el('p', {}, machine.principle ?? ''));
  if (Array.isArray(machine.facts) && machine.facts.length > 0) {
    const $facts = el('dl', { class: 'megger-facts' });
    machine.facts.forEach(([label, value]) => $facts.append(el('dt', {}, label), el('dd', {}, value)));
    $about.append($facts);
  }
  if (Array.isArray(machine.sources) && machine.sources.length > 0) {
    const $list = el('ul', { class: 'megger-sources', 'aria-label': 'Sources' });
    machine.sources.forEach((source) => {
      const $link = el('a', { href: source.url, target: '_blank', rel: 'noopener noreferrer' }, source.title);
      $list.append(el('li').append($link));
    });
    $about.append(el('h4', {}, 'Sources'), $list);
  }
  return $about;
}

export function buildPanels({ $panels, machine }) {
  const hosts = {};
  SECTIONS.forEach(({ key, title, open }) => {
    const $section = el('details', { class: `megger-section megger-section-${key}`, 'data-section': key, open: Boolean(open) });
    const $body = el('div', { class: 'megger-section-body' });
    $section.append(el('summary', {}, title), $body);
    $panels.append($section);
    hosts[key] = $body;
    hosts[`${key}Section`] = $section;
  });

  hosts.view.append(el('div', { class: 'megger-toggles', role: 'group', 'aria-label': 'View options' }));
  hosts.toggles = hosts.view.children('.megger-toggles');
  VIEW_TOGGLES.forEach((toggle) => {
    hosts.toggles.append(el('button', {
      type: 'button', class: 'button button-ghost megger-toggle', 'data-view-toggle': toggle.key, 'aria-pressed': 'false', title: toggle.hint,
    }, toggle.label));
  });

  hosts.cause = el('p', { class: 'megger-cause', 'aria-live': 'polite' });
  hosts.charts = el('div', { class: 'megger-charts' });
  hosts.leakage = el('div', { class: 'megger-chart' });
  hosts.discharge = el('div', { class: 'megger-chart' });
  hosts.charts.append(hosts.leakage, hosts.discharge);

  hosts.inspect.append(
    el('p', { class: 'megger-inspect-intro' }, 'Look at the tester the way you would before using it. The virtual tester stays idle while you inspect.'),
    el('button', { type: 'button', class: 'button button-ghost megger-inspect-toggle', 'aria-pressed': 'false' }, 'Start inspecting'),
  );
  hosts.inspectToggle = hosts.inspect.children('.megger-inspect-toggle');
  hosts.checklists = el('div', { class: 'megger-checklists', hidden: true });
  hosts.inspectPanel = el('div', { class: 'megger-inspect-panel', hidden: true });
  hosts.inspect.append(hosts.checklists, hosts.inspectPanel);

  hosts.about.append(aboutBlock(machine));
  hosts.reset = el('button', { type: 'button', class: 'button button-ghost megger-reset' }, 'Reset everything');
  $panels.append(hosts.reset);
  return hosts;
}
