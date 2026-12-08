import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDom, MACHINE_DATA } from './helpers/dom.mjs';
import Navigation, { breadcrumbFor } from '../../Custom-Script/Components/Navigation/Navigation.js';
import { parseHash } from '../../Custom-Script/Components/Navigation/Router.js';
import { STORAGE_KEYS } from '../../Custom-Script/Utils/Constants.js';

const navigation = JSON.parse(readFileSync(new URL('Navigation/navigation.json', MACHINE_DATA), 'utf8'));
const SHELL = `<!doctype html><body>
  <a class="skip-link" href="#page-root">Skip</a>
  <aside id="sidebar"><nav id="nav-tree"></nav><button type="button" id="nav-toggle"></button></aside>
  <div class="main-column"><button type="button" id="menu-button" hidden>Menu</button><p id="breadcrumb"></p><main id="page-root" tabindex="-1"></main></div>
  <div id="scrim" hidden></div></body>`;

let dom;
let nav;
const $ = (selector) => dom.$(selector);
const dom$ = () => ({
  $sidebar: $('#sidebar'), $nav: $('#nav-tree'), $toggle: $('#nav-toggle'), $menu: $('#menu-button'), $breadcrumb: $('#breadcrumb'), $scrim: $('#scrim'),
});
const body = () => dom.window.document.body;
const press = (key) => dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true }));

before(() => { dom = createDom(SHELL); });
after(() => dom.close());
beforeEach(() => {
  nav?.destroy();
  dom.setNarrow(false);
  dom.window.document.body.innerHTML = SHELL.replace(/^<!doctype html><body>|<\/body>$/g, '');
  dom.window.localStorage.clear();
  nav = new Navigation(dom$(), navigation);
});

const mountWide = () => { dom.setNarrow(false); nav.mount(); };
const mountNarrow = () => { dom.setNarrow(true); nav.mount(); };

test('the tree lists every machine as a link to its page, with the first department open', () => {
  mountWide();
  const links = $('#nav-tree a.nav-link').map((_, a) => a.getAttribute('href')).get();
  for (const id of ['junior-103', 'junior-429', 'hyper-2000b']) {
    assert.ok(links.includes(`#/soft-services/equipment/${id}`), id);
  }
  for (const id of ['motor-1ph', 'motor-3ph', 'alternator', 'megger', 'multimeter', 'cascade']) {
    assert.ok(links.includes(`#/hard-services/equipment/${id}`), id);
  }
  const groups = $('#nav-tree > details.nav-group');
  assert.equal(groups.first().prop('open'), true);
  assert.equal(groups.last().prop('open'), false);
});

test('on a narrow screen the sidebar is out of reach (inert) until the Menu button opens the drawer', () => {
  mountNarrow();
  assert.equal($('#menu-button').prop('hidden'), false, 'the Menu button shows');
  assert.equal($('#sidebar').prop('inert'), true, 'a closed drawer cannot take focus');
  assert.equal($('#scrim').prop('hidden'), true);
  assert.equal($('#menu-button').attr('aria-expanded'), 'false');
  $('#menu-button').trigger('click');
  assert.equal($('#sidebar').prop('inert'), false);
  assert.equal($('#scrim').prop('hidden'), false);
  assert.equal($('#menu-button').attr('aria-expanded'), 'true');
  assert.equal(body().classList.contains('nav-open'), true);
  assert.equal($('.main-column').prop('inert'), true, 'the page behind the open drawer cannot take focus');
  assert.equal(nav.state.drawerOpen, true);
  $('#menu-button').trigger('click');
  assert.equal(nav.state.drawerOpen, false);
  assert.equal($('#sidebar').prop('inert'), true);
  assert.equal($('.main-column').prop('inert'), false);
});

test('Escape closes the open drawer and returns focus to the Menu button; Escape does nothing when it is closed', () => {
  mountNarrow();
  press('Escape');
  assert.equal(nav.state.drawerOpen, false);
  $('#menu-button').trigger('click');
  assert.equal(dom.window.document.activeElement.closest('#sidebar') !== null, true, 'focus moves into the drawer');
  press('a');
  assert.equal(nav.state.drawerOpen, true, 'other keys leave it open');
  press('Escape');
  assert.equal(nav.state.drawerOpen, false);
  assert.equal($('#sidebar').prop('inert'), true);
  assert.equal(dom.window.document.activeElement, $('#menu-button').get(0));
});

test('clicking the scrim, or a link inside the drawer, closes it', () => {
  mountNarrow();
  $('#menu-button').trigger('click');
  $('#scrim').trigger('click');
  assert.equal(nav.state.drawerOpen, false);
  assert.equal(dom.window.document.activeElement, $('#menu-button').get(0));
  $('#menu-button').trigger('click');
  const link = $('#nav-tree a.nav-link').get(0);
  link.addEventListener('click', (event) => event.preventDefault());
  link.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(nav.state.drawerOpen, false);
});

test('growing past the breakpoint closes the drawer and brings the sidebar back; shrinking hides it again', () => {
  mountNarrow();
  $('#menu-button').trigger('click');
  dom.setNarrow(false);
  assert.equal(nav.state.narrow, false);
  assert.equal(nav.state.drawerOpen, false);
  assert.equal($('#sidebar').prop('inert'), false, 'on a wide screen the sidebar is always usable');
  assert.equal($('#menu-button').prop('hidden'), true);
  assert.equal(body().classList.contains('nav-open'), false);
  dom.setNarrow(true);
  assert.equal(nav.state.narrow, true);
  assert.equal($('#sidebar').prop('inert'), true);
  assert.equal($('#menu-button').prop('hidden'), false);
});

test('on a wide screen the toggle collapses the sidebar to a rail, says so, and remembers the choice', () => {
  mountWide();
  assert.equal($('#nav-toggle').attr('aria-expanded'), 'true');
  $('#nav-toggle').trigger('click');
  assert.equal(body().classList.contains('nav-collapsed'), true);
  assert.equal($('#nav-toggle').attr('aria-expanded'), 'false');
  assert.equal($('#nav-toggle').attr('aria-label'), 'Expand navigation');
  assert.equal(dom.window.localStorage.getItem(STORAGE_KEYS.navCollapsed), 'on');
  // In the rail a department is only a dot: activating it opens the full tree instead of doing nothing.
  const summary = $('#nav-tree summary').get(0);
  const click = new dom.window.MouseEvent('click', { bubbles: true, cancelable: true });
  summary.dispatchEvent(click);
  assert.equal(click.defaultPrevented, true);
  assert.equal(body().classList.contains('nav-collapsed'), false);
  assert.equal($('#nav-toggle').attr('aria-label'), 'Collapse navigation');
  assert.equal(dom.window.localStorage.getItem(STORAGE_KEYS.navCollapsed), 'off');
});

test('a narrow screen never shows the rail, even if the sidebar was collapsed', () => {
  mountWide();
  $('#nav-toggle').trigger('click');
  dom.setNarrow(true);
  assert.equal(body().classList.contains('nav-collapsed'), false);
});

test('the route marks its own link as the current page, opens its department, and sets the breadcrumb', () => {
  mountWide();
  nav.setRoute(parseHash('#/hard-services/equipment/megger'));
  const current = $('#nav-tree [aria-current="page"]');
  assert.equal(current.length, 1);
  assert.equal(current.text(), 'Megger');
  assert.equal(current.closest('details.nav-group').prop('open'), true);
  assert.equal($('#nav-tree details.is-here').length > 0, true);
  assert.equal($('#breadcrumb').text(), 'Hard Services › Equipment › Instruments › Megger');
  assert.equal(body().classList.contains('nav-collapsed'), true, 'inside a page the sidebar becomes a rail');
  nav.setRoute(parseHash('#/hard-services/equipment/cascade'));
  assert.equal($('#nav-tree [aria-current="page"]').length, 1, 'only one current link at a time');
  assert.equal($('#nav-tree [aria-current="page"]').text(), 'Cascade');
  nav.setRoute(parseHash('#/home'));
  assert.equal($('#nav-tree [aria-current]').length, 0);
  assert.equal($('#breadcrumb').text(), 'Welcome to Learning Academy');
  assert.equal(body().classList.contains('nav-collapsed'), false, 'Home shows the full sidebar');
});

test('breadcrumbs: maintenance checklist of a machine, a missing page, and an unknown trail', () => {
  assert.equal(breadcrumbFor(navigation.departments, parseHash('#/soft-services/maintenance/junior-103')), 'Soft Services › Maintenance Checklist › Junior 103');
  assert.equal(breadcrumbFor(navigation.departments, parseHash('#/hard-services/maintenance')), 'Hard Services › Maintenance Checklist');
  assert.equal(breadcrumbFor(navigation.departments, parseHash('#/nope')), 'Page not found');
  assert.equal(breadcrumbFor(navigation.departments, { name: 'x', hash: '#/x', params: {} }), 'Learning Academy');
});

test('the skip link moves focus to the page instead of changing the address', () => {
  mountWide();
  const link = dom.window.document.querySelector('a.skip-link');
  const click = new dom.window.MouseEvent('click', { bubbles: true, cancelable: true });
  link.dispatchEvent(click);
  assert.equal(click.defaultPrevented, true);
  assert.equal(dom.window.document.activeElement, dom.window.document.getElementById('page-root'));
});

test('destroy removes every listener: the toggle, menu, scrim, Escape and media query no longer do anything', () => {
  mountNarrow();
  nav.destroy();
  $('#menu-button').trigger('click');
  assert.equal(nav.state.drawerOpen, false);
  $('#nav-toggle').trigger('click');
  assert.equal(nav.state.collapsed, false);
  dom.setNarrow(false);
  assert.equal(nav.state.narrow, true, 'the media query is no longer followed');
  nav = new Navigation(dom$(), navigation);
});

test('each department has its own id on the group (for its icon), and Junior 429 carries the "Wet & dry" tag', () => {
  mountWide();
  const ids = $('#nav-tree > details.nav-group').map((_, node) => node.getAttribute('data-node')).get();
  assert.deepEqual(ids, ['soft-services', 'hard-services']);
  const tagged = $('#nav-tree a.nav-link .nav-tag');
  assert.equal(tagged.length, 1, 'only the node with a tag shows one');
  assert.equal(tagged.text(), 'Wet & dry');
  assert.equal(tagged.closest('a').attr('href'), '#/soft-services/equipment/junior-429');
  assert.equal($('#nav-tree a.nav-link[href$="junior-103"] .nav-tag').length, 0);
});

test('the open machine is the only current link, also when it has a tag', () => {
  mountWide();
  nav.setRoute(parseHash('#/soft-services/equipment/junior-429'));
  const current = $('#nav-tree [aria-current="page"]');
  assert.equal(current.length, 1);
  assert.equal(current.find('.nav-tag').text(), 'Wet & dry');
  assert.equal(current.closest('details.nav-group[data-node="soft-services"]').length, 1);
});
