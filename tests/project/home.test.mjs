import test, { after, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDom, MACHINE_DATA } from './helpers/dom.mjs';
import HomePage from '../../Pages(fix)/Home/Home.js';
import { STEP_MS } from '../../Pages(fix)/Home/HomePreview.js';
import { parseHash } from '../../Custom-Script/Components/Navigation/Router.js';
import { threeRequested } from '../../Custom-Script/Components/Shared/ThreeLoader.js';
import { PAGES } from '../../Custom-Script/Config/Routes.js';

// What a learner notices on Home: the words and the two ways in, the quiet preview of a session, the two tracks with the
// real number of machines, what the simulations give you, and links that all open a page that exists. Nothing here needs a
// browser; the look (spacing, wrapping on a phone) is checked by eye.
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const MARKUP = readFileSync(join(ROOT, 'Pages(fix)/Home/Home.html'), 'utf8');
const CSS = readFileSync(join(ROOT, 'Pages(fix)/Home/Home.css'), 'utf8');
const MACHINES = JSON.parse(readFileSync(new URL('Machines/index.json', MACHINE_DATA), 'utf8')).machines;

let dom;
let page = null;
before(() => { dom = createDom('<!doctype html><body><main id="page-root"></main></body>'); });
after(() => dom.close());
afterEach(() => {
  page?.destroy();
  page = null;
  dom.setNarrow(false);
});

/** The fake window has one media-query object for every query, so this is also "prefers-reduced-motion: reduce". */
const setReducedMotion = (value) => dom.setNarrow(value);

async function openHome(machines = MACHINES) {
  const $root = dom.$('#page-root');
  $root.html(MARKUP);
  page = new HomePage({ data: { getMachines: async () => ({ machines }) } });
  await page.mount($root);
  return $root;
}

const words = ($node) => $node.text().replace(/\s+/g, ' ').trim();
const card = ($root) => $root.find('[data-sim-preview]');
const stepNames = ($root) => card($root).find('.sim-step').map((_, node) => words(dom.$(node).find('.sim-name'))).get();
const activeName = ($root) => words(card($root).find('.sim-step.is-active .sim-name'));
const doneNames = ($root) => card($root).find('.sim-step.is-done .sim-name').map((_, node) => words(dom.$(node))).get();

// ---- the hero ---------------------------------------------------------------------------------------------------
test('the hero says what the site is for and offers two real ways in', async () => {
  const $root = await openHome();
  assert.match(words($root.find('h1')), /^Practise on the machine\s*before you touch it\.$/);
  assert.equal($root.find('h1').length, 1, 'one main heading');
  const start = $root.find('.hero-actions a').eq(0);
  const practise = $root.find('.hero-actions a').eq(1);
  assert.equal(words(start), 'Start your first simulation ↗');
  assert.equal(words(practise), 'Practise a maintenance task →');
  assert.equal(start.attr('href'), '#/soft-services/equipment/junior-103');
  assert.equal(practise.attr('href'), '#/soft-services/maintenance');
  assert.equal($root.find('.hero-actions a').length, 2, 'both are real links, nothing else');
});

test('the hero counts come from the machine list, not from the page', async () => {
  const $root = await openHome();
  assert.equal(words($root.find('.hero-stats li').eq(0)), `${MACHINES.length} machines in 3D`);
  assert.equal(words($root.find('.hero-stats li').eq(1)), '2 service lines');
  assert.match(words($root.find('.hero-stats li').eq(2)), /^Voice guide · English & Hinglish$/);
  page.destroy();

  const soft = MACHINES.filter((machine) => machine.department === 'soft');
  const $again = await openHome(soft);
  assert.equal(words($again.find('.hero-stats li').eq(0).find('b')), String(soft.length));
  assert.equal(words($again.find('.hero-stats li').eq(1).find('b')), '1', 'service lines are counted from the departments in the data');
});

// ---- the preview card -------------------------------------------------------------------------------------------
test('the preview card shows a Junior 103 session: four steps, the second one active, a progress bar and a status line', async () => {
  const $root = await openHome();
  const $card = card($root);
  assert.match(words($card.find('.sim-head')), /^SIMULATION · JUNIOR 103 Step 2 of 4$/);
  assert.deepEqual(stepNames($root), ['Explore', 'Operate', 'Maintain', 'Check']);
  assert.deepEqual($card.find('.sim-detail').map((_, node) => words(dom.$(node))).get(), [
    'View inside, point to each part',
    'Connect, switch on, watch the dust reach the bag',
    'Wash the filter: watch it, then do it yourself',
    'Spot the defect and choose the safe response',
  ]);
  assert.equal($card.find('.sim-step.is-active').length, 1, 'exactly one step is active');
  assert.equal(activeName($root), 'Operate');
  assert.deepEqual(doneNames($root), ['Explore'], 'the step before it is done');
  assert.equal($card.attr('data-step'), '2');
  assert.equal($card.find('.sim-bar').length, 1);
  assert.equal(words($card.find('.sim-status')), 'Isolate before maintenance');
  assert.equal(words($card.find('.sim-chip')), 'Guide speaking');
});

test('the preview card is a picture made of text: hidden from screen readers, nothing in it to focus, no image', async () => {
  const $card = card(await openHome());
  assert.equal($card.attr('aria-hidden'), 'true');
  assert.equal($card.find('img, svg, canvas, video').length, 0, 'real HTML, not a screenshot');
  assert.equal($card.find('a, button, input, select, textarea, [tabindex], [aria-live]').length, 0, 'it cannot take focus or announce itself');
  assert.equal($card.closest('[aria-live], [role="status"], [role="alert"]').length, 0);
});

test('the active step moves on slowly through the four steps and starts again, and the bar and count follow', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const $root = await openHome();
  const expected = [
    ['Maintain', ['Explore', 'Operate'], '3', 'Step 3 of 4'],
    ['Check', ['Explore', 'Operate', 'Maintain'], '4', 'Step 4 of 4'],
    ['Explore', [], '1', 'Step 1 of 4'],
    ['Operate', ['Explore'], '2', 'Step 2 of 4'],
  ];
  for (const [active, done, step, count] of expected) {
    t.mock.timers.tick(STEP_MS);
    assert.equal(activeName($root), active);
    assert.equal(card($root).find('.sim-step.is-active').length, 1);
    assert.deepEqual(doneNames($root), done);
    assert.equal(card($root).attr('data-step'), step);
    assert.equal(words(card($root).find('.sim-count')), count);
  }
  t.mock.timers.tick(STEP_MS - 1);
  assert.equal(activeName($root), 'Operate', 'it waits the whole time before the next step');
  assert.equal(words(card($root).find('.sim-step').eq(0).find('.sim-mark')), '✓', 'a finished step shows a tick');
  assert.equal(words(card($root).find('.sim-step').eq(2).find('.sim-mark')), '3', 'a step still to come shows its number');
  page.destroy();
});

test('with reduced motion the card stays still on step 2 of 4, however long the page is open', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  setReducedMotion(true);
  const $root = await openHome();
  t.mock.timers.tick(STEP_MS * 10);
  assert.equal(activeName($root), 'Operate');
  assert.equal(card($root).attr('data-step'), '2');
  assert.equal(words(card($root).find('.sim-count')), 'Step 2 of 4');
  assert.match(CSS, /@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.sim-live[^}]*animation: none/, 'the pulsing dots stop too');
  page.destroy();
});

test('changing the reduced-motion setting while Home is open stops or starts the movement', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const $root = await openHome();
  t.mock.timers.tick(STEP_MS);
  assert.equal(activeName($root), 'Maintain');
  setReducedMotion(true);
  t.mock.timers.tick(STEP_MS * 5);
  assert.equal(activeName($root), 'Maintain', 'stopped where it was');
  setReducedMotion(false);
  t.mock.timers.tick(STEP_MS);
  assert.equal(activeName($root), 'Check', 'it moves again');
  page.destroy();
});

test('leaving Home stops the movement and leaves no listener behind', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const $root = await openHome();
  assert.ok(page.lifecycle.listenerCount() > 0, 'the setting is watched through the Lifecycle');
  t.mock.timers.tick(STEP_MS);
  assert.equal(activeName($root), 'Maintain');
  page.destroy();
  assert.equal(page.lifecycle.listenerCount(), 0);
  t.mock.timers.tick(STEP_MS * 4);
  assert.equal(activeName($root), 'Maintain', 'the timer is gone');
  setReducedMotion(true);
  setReducedMotion(false);
  t.mock.timers.tick(STEP_MS * 4);
  assert.equal(activeName($root), 'Maintain', 'the setting is no longer watched');
  page.destroy();
});

test('leaving Home before its data arrives builds nothing and starts no timer', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let release;
  const gate = new Promise((resolveGate) => { release = resolveGate; });
  const $root = dom.$('#page-root');
  $root.html(MARKUP);
  page = new HomePage({ data: { getMachines: () => gate } });
  const mounting = page.mount($root);
  page.destroy();
  release({ machines: MACHINES });
  await mounting;
  t.mock.timers.tick(STEP_MS * 3);
  assert.equal(activeName($root), 'Operate');
  assert.equal($root.find('[data-track-list] li').length, 0);
  assert.equal(page.lifecycle.listenerCount(), 0);
});

// ---- the tracks -------------------------------------------------------------------------------------------------
test('"Choose your track." has a Cleaning equipment card and an Electrical & MEP card with the real machine counts', async () => {
  const $root = await openHome();
  assert.equal(words($root.find('#tracks-title')), 'Choose your track.');
  const soft = MACHINES.filter((machine) => machine.department === 'soft');
  const hard = MACHINES.filter((machine) => machine.department === 'hard');
  const $soft = $root.find('[data-track="soft"]');
  const $hard = $root.find('[data-track="hard"]');
  assert.equal($root.find('.track').length, 2);
  assert.equal(words($soft.find('h3')), 'Cleaning equipment');
  assert.equal(words($soft.find('.eyebrow')), 'SOFT SERVICES');
  assert.equal(words($soft.find('[data-track-count]')), `${soft.length} machines`);
  assert.equal(words($soft.find('.track-note')), 'Vacuum cleaners and a scrubber dryer.');
  assert.equal(words($hard.find('h3')), 'Electrical & MEP');
  assert.equal(words($hard.find('.eyebrow')), 'HARD SERVICES');
  assert.equal(words($hard.find('[data-track-count]')), `${hard.length} machines`);
  assert.equal(words($hard.find('.track-note')), 'Motors, an alternator, test instruments and HVAC.');
  assert.equal($soft.find('.track-row').length, soft.length);
  assert.equal($hard.find('.track-row').length, hard.length);
});

test('each machine in a track has a Start link to its own page, named for the machine', async () => {
  const $root = await openHome();
  for (const machine of MACHINES) {
    const $row = $root.find(`.track-row a[href="${machine.route}"]`);
    assert.equal($row.length, 1, machine.id);
    assert.equal(words($row), `Start ${machine.name} →`);
    assert.equal(dom.$($row.get(0)).closest('[data-track]').attr('data-track'), machine.department, `${machine.id} is in its own track`);
    assert.equal($row.get(0).tagName, 'A');
  }
  const $first = $root.find('[data-track="soft"] .track-row').eq(0);
  assert.equal(words($first.find('strong')), 'Junior 103');
  assert.equal(words($first.find('small')), 'CleanTech · Dry');
});

test('the Electrical & MEP card ends with "See all Hard Services →" and the Cleaning card has no such link', async () => {
  const $root = await openHome();
  const $all = $root.find('[data-track="hard"] .track-all');
  assert.equal(words($all), 'See all Hard Services →');
  assert.equal($all.attr('href'), '#/hard-services');
  assert.equal($all.get(0).tagName, 'A');
  assert.equal($root.find('[data-track="soft"] .track-all').length, 0);
});

test('a different machine list changes the counts and the rows, and one machine is "1 machine"', async () => {
  const soft = MACHINES.filter((machine) => machine.department === 'soft');
  const hard = MACHINES.filter((machine) => machine.department === 'hard').slice(0, 1);
  const extra = { ...soft[0], id: 'extra-soft', name: 'Extra scrubber', route: '#/soft-services/equipment/hyper-2000b' };
  const $root = await openHome([...soft, extra, ...hard]);
  assert.equal(words($root.find('[data-track="soft"] [data-track-count]')), `${soft.length + 1} machines`);
  assert.equal(words($root.find('[data-track="hard"] [data-track-count]')), '1 machine');
  assert.equal($root.find('[data-track="soft"] .track-row').length, soft.length + 1);
  assert.equal($root.find('[data-track="hard"] .track-row').length, 1);
  assert.equal(words($root.find('.hero-stats li').eq(0)), `${soft.length + 2} machines in 3D`);
  assert.equal(MARKUP.match(/<p class="track-count" data-track-count><\/p>/g).length, 2, 'the markup carries no track counts of its own');
});

test('a machine name or brand from the data cannot add markup to the page', async () => {
  const bad = { ...MACHINES[0], name: '<img src=x>', brand: '<b>Brand</b>' };
  const $root = await openHome([bad, ...MACHINES.slice(1)]);
  assert.equal($root.find('[data-track="soft"] img, [data-track="soft"] .track-row b').length, 0);
  assert.match(words($root.find('[data-track="soft"] .track-row').eq(0)), /<img src=x>/);
});

// ---- what the simulations give you ------------------------------------------------------------------------------
test('"Built for practice, not just viewing." has four feature cards with the live wording', async () => {
  const $root = await openHome();
  assert.equal(words($root.find('#tools-title')), 'Built for practice, not just viewing.');
  const $tools = $root.find('.tool');
  assert.deepEqual($tools.map((_, node) => words(dom.$(node).find('h3'))).get(), ['Guided by voice', 'Hands-on practice', 'Cause and effect', 'Safe by design']);
  assert.deepEqual($tools.map((_, node) => words(dom.$(node).find('p'))).get(), [
    'One Guide walks through each machine: View inside, then Start the machine. English or Hinglish.',
    'Watch each maintenance step, then do it yourself with the mouse or touch. The voice reads the checklist and tells you the step to do.',
    'Switch the floor from tiles to carpet and watch the pickup change. Watch the scrubber clean a dirty floor lane by lane.',
    'Machines open isolated, and every maintenance task starts with switch off and unplug. Mistakes point back to the checklist.',
  ]);
  $tools.each((_, node) => assert.equal(dom.$(node).find('.tool-icon').attr('aria-hidden'), 'true', 'icons are decoration'));
});

test('the two calls to action are real links: a maintenance task in Soft Services and floor cleaning on the Junior 103', async () => {
  const $root = await openHome();
  const $tools = $root.find('.tool');
  const $practice = $tools.eq(1).find('a');
  const $cleaning = $tools.eq(2).find('a');
  assert.equal(words($practice), 'Try a maintenance task →');
  assert.equal($practice.attr('href'), '#/soft-services/maintenance');
  assert.equal(words($cleaning), 'Try floor cleaning →');
  assert.equal($cleaning.attr('href'), '#/soft-services/equipment/junior-103');
  assert.equal($tools.eq(0).find('a, button').length, 0);
  assert.equal($tools.eq(3).find('a, button').length, 0);
  assert.equal($root.find('.tool a').length, 2);
});

test('the note about conceptual training sits at the end of the page', async () => {
  const $root = await openHome();
  assert.match(words($root.find('.home-note')), /^Understand before you operate\. These are conceptual training exercises\./);
  assert.equal($root.find('.home > *').last().is('.home-note'), true);
});

// ---- links, markup and weight ----------------------------------------------------------------------------------
const linksOf = ($root) => $root.find('a').map((_, node) => node.getAttribute('href')).get();

test('every link on Home goes to a route that exists, and every link has a name', async () => {
  dom.$('#page-root').html(MARKUP);
  const bare = linksOf(dom.$('#page-root'));
  const $root = await openHome();
  const filled = linksOf($root);
  assert.ok(bare.length >= 5, 'the page carries its own links');
  assert.ok(filled.length >= bare.length + MACHINES.length, 'and a link for every machine once the data is in');
  for (const href of filled) {
    const route = parseHash(href);
    assert.ok(href.startsWith('#/'), `${href} is a page address`);
    assert.notEqual(route.name, 'not-found', href);
    assert.ok(PAGES[route.name], `${href} has a page`);
  }
  $root.find('a').each((_, node) => assert.notEqual(words(dom.$(node)), '', `${node.getAttribute('href')} has text`));
});

test('Home markup has no inline style, script, event attribute or image', () => {
  assert.doesNotMatch(MARKUP, /\sstyle\s*=/i);
  assert.doesNotMatch(MARKUP, /<script|<img|<canvas|<video/i);
  assert.doesNotMatch(MARKUP, /\son[a-z]+\s*=|javascript:/i);
  assert.doesNotMatch(MARKUP, /\bEFS\b|Centre of Excellence|Center of Excellence/i);
});

test('Home stays light: it reaches no machine, no machine registry and no Three.js, and asks for none while it opens', async () => {
  const seen = new Set();
  const queue = [join(ROOT, 'Pages(fix)/Home/Home.js')];
  while (queue.length > 0) {
    const file = queue.pop();
    if (seen.has(file)) {
      continue;
    }
    seen.add(file);
    const source = readFileSync(file, 'utf8');
    if (!file.endsWith('Utils/jq.js')) {
      assert.doesNotMatch(source, /\bimport\s*\(/, `${relative(ROOT, file)} loads a module on demand`);
    }
    for (const [, specifier] of source.matchAll(/(?:\bfrom\s*|\bimport\s+)['"]([^'"]+)['"]/g)) {
      assert.ok(specifier.startsWith('.'), `${relative(ROOT, file)} imports ${specifier}`);
      queue.push(resolve(dirname(file), specifier));
    }
  }
  const reached = [...seen].map((file) => relative(ROOT, file).split('\\').join('/')).sort();
  for (const path of reached) {
    assert.ok(/^(Pages\(fix\)\/Home\/|Custom-Script\/Utils\/|Custom-Script\/Components\/Shared\/Lifecycle\.js$)/.test(path), `${path} is not part of a light Home`);
  }
  assert.ok(reached.includes('Custom-Script/Components/Shared/Lifecycle.js'));
  await openHome();
  assert.equal(threeRequested(), false);
});

test('the hero is one column and the preview goes below the text, until the page area is wide enough for two', () => {
  assert.match(CSS, /^\.hero \{[^}]*grid-template-columns: minmax\(0, 1fr\);/m);
  const wide = /@container home \(min-width: (\d+)px\) \{\s*\.hero \{[^}]*grid-template-columns: minmax\(0, 1\.15fr\) minmax\(0, 0\.85fr\)/.exec(CSS);
  assert.ok(wide, 'the two columns sit inside a container query');
  assert.ok(Number(wide[1]) >= 800, 'only when there is room for both');
  assert.match(CSS, /^\.home \{[^}]*container: home \/ inline-size/m);
  assert.match(CSS, /^\.sim-card \{[^}]*max-width: 520px/m, 'the card does not stretch across a tablet');
});
