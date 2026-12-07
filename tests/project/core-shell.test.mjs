import test, { after, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { createDom } from './helpers/dom.mjs';
import * as Assets from '../../Custom-Script/Services/AssetService.js';
import * as DataService from '../../Custom-Script/Services/DataService.js';
import * as Api from '../../Custom-Script/Services/ApiService.js';
import * as Fixtures from '../../Custom-Script/Services/FixtureSource.js';
import { assertMachineList, ContractError } from '../../Custom-Script/Services/Contracts.js';
import PageHost from '../../Custom-Script/Components/Navigation/PageHost.js';
import Navigation, { breadcrumbFor } from '../../Custom-Script/Components/Navigation/Navigation.js';
import { parseHash } from '../../Custom-Script/Components/Navigation/Router.js';
import { PAGES } from '../../Custom-Script/Config/Routes.js';

const read = (path) => readFile(new URL(`../../${path}`, import.meta.url), 'utf8');
const SHELL = '<body><a class="skip-link" href="#page-root">Skip</a><aside id="sidebar"><nav id="nav-tree"></nav><button id="nav-toggle"></button></aside><div class="main-column"><button id="menu-button" hidden></button><p id="breadcrumb"></p><main id="page-root" tabindex="-1"></main></div><div id="scrim" hidden></div></body>';

let dom = null;
afterEach(() => {
  dom?.close();
  dom = null;
});

// ---- stylesheets ---------------------------------------------------------------------------------------------------------

const links = () => [...dom.window.document.head.querySelectorAll('link[rel=stylesheet]')];
const settle = () => new Promise((resolve) => { setTimeout(resolve, 0); });

test('a stylesheet that fails to load leaves nothing attached and a retry gets a fresh link', async () => {
  dom = createDom();
  const first = Assets.useStyles(['a.css', 'b.css']);
  assert.equal(links().length, 2);
  links().find((node) => node.getAttribute('href') === '/a.css').dispatchEvent(new dom.window.Event('error'));
  await assert.rejects(first, /Style failed to load: \/a\.css/);
  assert.equal(links().length, 0, 'the failed link and its sibling are both removed');

  const retry = Assets.useStyles(['a.css', 'b.css']);
  assert.equal(links().length, 2, 'the retry creates new links instead of reusing the rejection');
  links().forEach((node) => node.dispatchEvent(new dom.window.Event('load')));
  const release = await retry;
  release();
  release();
  assert.equal(links().length, 0);
});

test('a failed load does not release another page that shares the same stylesheet', async () => {
  dom = createDom();
  const shared = Assets.useStyles(['shared.css']);
  links()[0].dispatchEvent(new dom.window.Event('load'));
  const releaseShared = await shared;
  const failing = Assets.useStyles(['shared.css', 'broken.css']);
  links().find((node) => node.getAttribute('href') === '/broken.css').dispatchEvent(new dom.window.Event('error'));
  await assert.rejects(failing);
  assert.deepEqual(links().map((node) => node.getAttribute('href')), ['/shared.css'], 'the first user still has its style');
  releaseShared();
  assert.equal(links().length, 0);
});

// ---- page host -----------------------------------------------------------------------------------------------------------

function makeHost(overrides = {}) {
  dom = createDom(SHELL);
  const state = { visible: false };
  const ctx = {
    loading: { show: () => { state.visible = true; }, hide: () => { state.visible = false; } },
    assets: { loadHtml: () => new Promise(() => {}), useStyles: async () => () => {}, ...overrides },
  };
  return { state, ctx, host: new PageHost({ $root: dom.$('#page-root'), ctx }) };
}

test('opening an unknown page while another is still loading hides the Loading page status', async () => {
  let finishHtml;
  const { state, host } = makeHost({ loadHtml: () => new Promise((resolve) => { finishHtml = resolve; }) });
  const slow = host.show(parseHash('#/home'));
  await settle();
  assert.equal(state.visible, true);
  await host.show(parseHash('#/bogus-x'));
  assert.equal(state.visible, false, 'not-found page shows no loading status');
  finishHtml('<h1>Home</h1>');
  await slow;
  assert.equal(state.visible, false);
  assert.match(dom.$('#page-root h1').text(), /does not exist/);
});

test('Try again reloads the page after a script chunk failed, and shows plain text for a data-format error', async () => {
  let reloaded = 0;
  const chunk = makeHost({ loadHtml: () => Promise.reject(new TypeError('Failed to fetch dynamically imported module: /static/x.js')) });
  chunk.ctx.reload = () => { reloaded += 1; };
  const quiet = console.error;
  console.error = () => {};
  try {
    await chunk.host.show(parseHash('#/home'));
    assert.match(dom.$('.page-message-text').text(), /could not be downloaded/);
    dom.$('[data-retry]').trigger('click');
    assert.equal(reloaded, 1);
    dom.close();

    const contract = makeHost({ loadHtml: () => Promise.reject(new ContractError('MachineDto', ['missing "id"'])) });
    await contract.host.show(parseHash('#/home'));
    assert.doesNotMatch(dom.$('.page-message-text').text(), /MachineDto|missing/);
    assert.match(dom.$('.page-message-text').text(), /not in the expected format/);
  } finally {
    console.error = quiet;
  }
});

test('the home page needs one stylesheet', () => {
  assert.deepEqual(PAGES.home.styles, ['Pages(fix)/Home/Home.css']);
});

// ---- navigation ----------------------------------------------------------------------------------------------------------

async function mountNavigation() {
  dom = createDom(SHELL);
  const data = JSON.parse(await read('Data/Navigation/navigation.json'));
  const $ = dom.$;
  const navigation = new Navigation({ $sidebar: $('#sidebar'), $nav: $('#nav-tree'), $toggle: $('#nav-toggle'), $menu: $('#menu-button'), $breadcrumb: $('#breadcrumb'), $scrim: $('#scrim') }, data);
  navigation.mount();
  return { navigation, data, $ };
}

test('the breadcrumb of a maintenance checklist names the department, the checklist and the machine', async () => {
  const { navigation, data, $ } = await mountNavigation();
  assert.equal(breadcrumbFor(data.departments, parseHash('#/hard-services/maintenance/motor-3ph')), 'Hard Services › Maintenance Checklist › 3 Phase');
  assert.equal(breadcrumbFor(data.departments, parseHash('#/soft-services/maintenance')), 'Soft Services › Maintenance Checklist');
  navigation.setRoute(parseHash('#/soft-services/maintenance/junior-103'));
  assert.equal($('#breadcrumb').text(), 'Soft Services › Maintenance Checklist › Junior 103');
  navigation.setRoute(parseHash('#/bogus'));
  assert.equal($('#breadcrumb').text(), 'Page not found');
  navigation.destroy();
});

test('the skip link moves focus to the page without changing the address', async () => {
  const { navigation } = await mountNavigation();
  const skip = dom.window.document.querySelector('.skip-link');
  const click = new dom.window.MouseEvent('click', { bubbles: true, cancelable: true });
  skip.dispatchEvent(click);
  assert.equal(click.defaultPrevented, true);
  assert.equal(dom.window.document.activeElement.id, 'page-root');
  assert.equal(dom.window.location.hash, '');
  navigation.destroy();
});

test('the mobile drawer takes focus when it opens and shuts the page behind it out of the tab order', async () => {
  const { navigation, $ } = await mountNavigation();
  dom.setNarrow(true);
  $('#menu-button').trigger('click');
  assert.equal(navigation.state.drawerOpen, true);
  assert.equal($('#sidebar').get(0).contains(dom.window.document.activeElement), true, 'focus is inside the drawer');
  assert.equal($('.main-column').prop('inert'), true);
  $('#scrim').trigger('click');
  assert.equal($('.main-column').prop('inert'), false);
  assert.equal(dom.window.document.activeElement.id, 'menu-button', 'closing returns focus to the Menu button');
  navigation.destroy();
});

test('in the desktop rail each department has a name and activating it expands the rail', async () => {
  const { navigation, $ } = await mountNavigation();
  navigation.setRoute(parseHash('#/soft-services/equipment/junior-103'));
  assert.equal(navigation.state.collapsed, true);
  const names = $('#nav-tree > details > summary').map((_, node) => node.getAttribute('aria-label')).get();
  assert.deepEqual(names, ['Soft Services', 'Hard Services']);
  assert.equal($('#nav-tree > details > summary').first().attr('title'), 'Soft Services');
  $('#nav-tree > details > summary').first().trigger('click');
  assert.equal(navigation.state.collapsed, false);
  navigation.destroy();
});

// ---- data and services ---------------------------------------------------------------------------------------------------

test('an empty machine list is a contract error, so the page shows the error panel with Try again', () => {
  assert.throws(() => assertMachineList({ machines: [] }), ContractError);
  assert.throws(() => assertMachineList({ machines: 'x' }), ContractError);
});

test('the data services expose no progress calls that nothing uses', () => {
  for (const service of [DataService, DataService.default, Api, Fixtures]) {
    assert.equal('saveProgress' in service, false);
    assert.equal('getProgress' in service, false);
  }
});

test('the home hero button is readable: light text on the dark hero, and one owner for the hero padding', async () => {
  const css = await read('Pages(fix)/Home/Home.css');
  assert.match(css, /\.hero \.button-ghost\s*\{[^}]*color:\s*var\(--white\)/);
  assert.equal((css.match(/^\.hero\s*\{/gm) ?? []).length, 1);
  await assert.rejects(readdir(new URL('../../Custom-style/Home/', import.meta.url)));
});

test('the skip link target exists in the shell and the rule scan script is present', async () => {
  const html = await read('index.html');
  assert.match(html, /class="skip-link" href="#page-root"/);
  assert.match(html, /<main id="page-root"[^>]*tabindex="-1"/);
  const scripts = JSON.parse(await read('package.json')).scripts;
  const file = /node (scripts\/check-project\.mjs)/.exec(scripts['check:project'])[1];
  assert.ok((await read(file)).length > 0);
});

// ---- delivery ------------------------------------------------------------------------------------------------------------

test('render.project.yaml builds and publishes the Project frontend with the strict headers', async () => {
  const yaml = await read('render.project.yaml');
  assert.match(yaml, /buildCommand: .*npm run build:project/);
  assert.match(yaml, /staticPublishPath: \.\/dist-project/);
  assert.doesNotMatch(yaml, /wasm-unsafe-eval|camera=\(self\)|sw\.js|manifest\.webmanifest/);
  assert.match(yaml, /path: \/Data\/\*\n\s+name: Cache-Control\n\s+value: no-cache/);
});

let server = null;
let base = '';
before(async () => {
  const port = 20000 + Math.floor(Math.random() * 20000);
  server = spawn(process.execPath, ['server.mjs'], { cwd: new URL('../../', import.meta.url), env: { ...process.env, PORT: String(port), DIST_DIR: 'dist-project' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve, reject) => {
    server.once('exit', () => reject(new Error('server stopped')));
    server.stdout.once('data', resolve);
  });
  base = `http://127.0.0.1:${port}`;
});
after(() => server?.kill());

test('dist-project is served with the strict security headers and hashed audio is immutable', async () => {
  const page = await fetch(`${base}/`);
  assert.equal(page.headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=()');
  assert.match(page.headers.get('content-security-policy'), /script-src 'self'; style-src/);
  assert.equal(page.headers.get('cache-control'), 'no-cache');
  const audio = (await readdir(new URL('../../dist-project/Assets/Audio/', import.meta.url))).find((name) => name.endsWith('.mp3'));
  const clip = await fetch(`${base}/Assets/Audio/${audio}`, { method: 'HEAD' });
  assert.equal(clip.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  const data = await fetch(`${base}/Data/Machines/index.json`, { method: 'HEAD' });
  assert.equal(data.headers.get('cache-control'), 'no-cache');
});
