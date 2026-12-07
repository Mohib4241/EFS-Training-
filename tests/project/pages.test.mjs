import test, { after, afterEach, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDom, MACHINE_DATA } from './helpers/dom.mjs';
import Router from '../../Custom-Script/Components/Navigation/Router.js';
import PageHost, { isChunkLoadError } from '../../Custom-Script/Components/Navigation/PageHost.js';
import EquipmentPage from '../../Custom-Script/Components/Shared/EquipmentPage.js';
import MaintenancePage, { clearChecklistProgress } from '../../Custom-Script/Components/Shared/MaintenancePage.js';
import { PAGES } from '../../Custom-Script/Config/Routes.js';
import { MACHINE_MODULES } from '../../Custom-Script/Config/MachineRegistry.js';
import AppConfig from '../../Custom-Script/Config/AppConfig.js';
import { MACHINES, ROUTES } from '../../Custom-Script/Utils/Constants.js';

let dom;
before(() => { dom = createDom('<!doctype html><body><main id="root"></main></body>'); });
after(() => dom.close());

const tick = (ms = 0) => new Promise((resolve) => { setTimeout(resolve, ms); });
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};

// ---- Router -------------------------------------------------------------------------------------------------------
describe_router();
function describe_router() {
  let router;
  let heard;
  beforeEach(() => {
    dom.window.history.replaceState(null, '', '/');
    heard = [];
    router = new Router((route) => heard.push(route));
  });
  afterEach(() => router.destroy());

  test('start with no address opens #/home, and hash changes (links, Back and Forward) open the matching route', async () => {
    router.start();
    assert.equal(dom.window.location.hash, '#/home');
    assert.deepEqual(heard.map((route) => route.name), ['home']);
    router.navigate(ROUTES.HARD);
    await tick(20);
    router.navigate(ROUTES.hardEquipment('megger'));
    await tick(20);
    assert.deepEqual(heard.map((route) => route.name), ['home', 'hard-services', 'hard-equipment']);
    assert.deepEqual(router.current.params, { id: 'megger' });
    dom.window.history.back();
    await tick(40);
    assert.equal(router.current.name, 'hard-services', 'Back returns to the earlier page');
    dom.window.history.forward();
    await tick(40);
    assert.equal(router.current.name, 'hard-equipment', 'Forward goes on again');
    assert.equal(heard.length, 5);
  });

  test('start keeps an address that is already there, and an unknown address is reported as not found', async () => {
    dom.window.history.replaceState(null, '', '/#/soft-services/maintenance/junior-103');
    router.start();
    assert.equal(router.current.name, 'soft-maintenance');
    assert.equal(dom.window.location.hash, '#/soft-services/maintenance/junior-103');
    router.navigate('#/nowhere');
    assert.equal(dom.window.location.hash, '#/nowhere');
    await tick(20);
    assert.equal(router.current.name, 'not-found');
  });

  test('opening the page you are already on shows it again once (a retry), without a second listener', async () => {
    router.start();
    router.navigate(ROUTES.HOME);
    assert.equal(heard.length, 2, 'same address: resolved straight away');
    router.navigate(ROUTES.SOFT);
    await tick(20);
    assert.equal(heard.length, 3, 'one hash change is heard exactly once');
  });

  test('destroy stops listening: later hash changes tell nobody', async () => {
    router.start();
    router.destroy();
    dom.window.location.hash = '#/soft-services';
    await tick(20);
    assert.equal(heard.length, 1);
    router.destroy();
  });
}

// ---- PageHost ---------------------------------------------------------------------------------------------------
const SAVED = {};
const log = [];
let $root;
let loading;
let ctx;
beforeEach(() => {
  log.length = 0;
  dom.$('#root').empty().removeAttr('tabindex');
  $root = dom.$('#root');
  loading = { shown: [], hidden: 0, show(message) { this.shown.push(message); }, hide() { this.hidden += 1; } };
  ctx = {
    loading,
    assets: {
      loadHtml: async (path) => `<h1>${path}</h1>`,
      useStyles: async (styles) => { log.push(`use ${styles[0]}`); return () => log.push(`release ${styles[0]}`); },
    },
  };
});
afterEach(() => {
  for (const [name, original] of Object.entries(SAVED)) {
    Object.assign(PAGES[name], original);
    delete SAVED[name];
  }
});

/** Swap what a route name loads for a small controllable page. Restored after each test. */
function fakePage(name, { mount = async () => {}, title = name, gate = null, constructed = [] } = {}) {
  SAVED[name] ??= { ...PAGES[name] };
  class Fake {
    constructor() { this.title = title; constructed.push(this); log.push(`new ${name}`); }
    async mount(_root, params) { log.push(`mount ${name} ${JSON.stringify(params)}`); await mount(); }
    destroy() { log.push(`destroy ${name}`); }
  }
  Object.assign(PAGES[name], { html: `${name}.html`, styles: [`${name}.css`], load: async () => { await gate?.promise; return { default: Fake }; } });
  return Fake;
}
const route = (name, params = {}) => ({ name, params, hash: `#/${name}` });

test('a page is shown with its markup and styles, the title, the heading focused, and the loading note put away', async () => {
  fakePage('home', { title: 'Welcome' });
  const host = new PageHost({ $root, ctx });
  await host.show(route('home', { id: 'x' }));
  assert.equal($root.find('h1').text(), 'home.html');
  assert.deepEqual(log, ['use home.css', 'new home', 'mount home {"id":"x"}']);
  assert.equal(dom.window.document.title, `Welcome · ${AppConfig.appName}`);
  assert.equal(dom.window.document.activeElement, $root.find('h1').get(0));
  assert.deepEqual(loading.shown, ['Loading page']);
  assert.equal(loading.hidden, 1);
  host.destroy();
});

test('opening the next page first destroys the old one, then releases its styles, then mounts the new one', async () => {
  fakePage('home');
  fakePage('soft-services');
  const host = new PageHost({ $root, ctx });
  await host.show(route('home'));
  log.length = 0;
  await host.show(route('soft-services'));
  assert.deepEqual(log, ['destroy home', 'release home.css', 'use soft-services.css', 'new soft-services', 'mount soft-services {}']);
  assert.equal($root.find('h1').text(), 'soft-services.html');
  host.destroy();
  assert.deepEqual(log.slice(-2), ['destroy soft-services', 'release soft-services.css']);
  assert.equal($root.children().length, 0);
});

test('a newer click wins: a slow older page never appears, never mounts, and gives its styles back', async () => {
  const gate = deferred();
  const slow = [];
  fakePage('home', { gate, constructed: slow });
  fakePage('soft-services');
  const host = new PageHost({ $root, ctx });
  const first = host.show(route('home'));
  await tick();
  await host.show(route('soft-services'));
  gate.resolve();
  await first;
  assert.equal($root.find('h1').text(), 'soft-services.html', 'the older page did not overwrite the newer one');
  assert.equal(slow.length, 0, 'the older page was never built');
  assert.ok(!log.includes('mount home {}'));
  assert.equal(log.filter((entry) => entry === 'use home.css').length, 1);
  assert.equal(log.filter((entry) => entry === 'release home.css').length, 1, 'its styles were released');
  assert.equal(log.filter((entry) => entry === 'release soft-services.css').length, 0, 'the current page keeps its styles');
  host.destroy();
});

test('an older page that is already mounting is torn down once and its late finish changes nothing', async () => {
  const gate = deferred();
  fakePage('home', { mount: () => gate.promise });
  fakePage('soft-services');
  const host = new PageHost({ $root, ctx });
  const first = host.show(route('home'));
  await tick();
  await host.show(route('soft-services'));
  gate.resolve();
  await first;
  assert.equal(log.filter((entry) => entry === 'destroy home').length, 1);
  assert.equal(log.filter((entry) => entry === 'release home.css').length, 1);
  assert.equal($root.find('h1').text(), 'soft-services.html');
  assert.equal(loading.hidden, 1, 'only the newest navigation hides the indicator');
  host.destroy();
});

test('a page that fails to open is cleaned up, says so, and Try again opens it', async () => {
  let attempts = 0;
  fakePage('home', { mount: async () => { attempts += 1; if (attempts === 1) { throw new Error('The data is missing.'); } } });
  const host = new PageHost({ $root, ctx });
  const error = console.error;
  console.error = () => {};
  try {
    await host.show(route('home'));
  } finally {
    console.error = error;
  }
  assert.ok(log.includes('destroy home'), 'the half-built page is destroyed');
  assert.ok(log.includes('release home.css'), 'its styles are released');
  assert.equal($root.find('[role="alert"]').length, 1);
  assert.equal($root.find('h1').text(), 'This page could not open');
  assert.equal($root.find('.page-message-text').text(), 'The data is missing.');
  assert.equal(loading.hidden, 1);
  $root.find('[data-retry]').trigger('click');
  await tick(20);
  assert.equal(attempts, 2);
  assert.equal($root.find('[role="alert"]').length, 0);
  assert.equal($root.find('h1').text(), 'home.html');
  host.destroy();
});

test('a data format error and a failed script download get plain messages, and the cause is not shown', async () => {
  const contract = Object.assign(new Error('machine.parts[3].id is missing'), { name: 'ContractError' });
  fakePage('home', { mount: async () => { throw contract; } });
  const host = new PageHost({ $root, ctx });
  const error = console.error;
  console.error = () => {};
  try {
    await host.show(route('home'));
    assert.match($root.find('.page-message-text').text(), /not in the expected format/);
    assert.doesNotMatch($root.text(), /parts\[3\]/);
    SAVED.home.load = SAVED.home.load ?? PAGES.home.load;
    PAGES.home.load = async () => { throw new TypeError('Failed to fetch dynamically imported module: /x.js'); };
    await host.show(route('home'));
    assert.match($root.find('.page-message-text').text(), /could not be downloaded/);
    assert.doesNotMatch($root.text(), /x\.js/);
  } finally {
    console.error = error;
  }
  assert.equal(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: a')), true);
  assert.equal(isChunkLoadError(new Error('Failed to fetch dynamically imported module')), false);
  host.destroy();
});

test('an address with no page says so, shows the address as text, and puts the loading note away', async () => {
  fakePage('home');
  const host = new PageHost({ $root, ctx });
  await host.show(route('home'));
  log.length = 0;
  await host.show({ name: 'not-found', params: {}, hash: '#/<b>x</b>' });
  assert.deepEqual(log, ['destroy home', 'release home.css']);
  assert.equal($root.find('h1').text(), 'That page does not exist');
  assert.equal($root.find('code').text().trim(), '#/<b>x</b>');
  assert.equal($root.find('code b').length, 0, 'the address is text, not markup');
  assert.equal($root.find('a[href="#/home"]').length, 1);
  assert.equal(dom.window.document.title, `Page not found · ${AppConfig.appName}`);
  assert.ok(loading.hidden >= 2);
  host.destroy();
});

test('destroy while a page is loading means that page never appears', async () => {
  const gate = deferred();
  fakePage('home', { gate });
  const host = new PageHost({ $root, ctx });
  const showing = host.show(route('home'));
  await tick();
  host.destroy();
  gate.resolve();
  await showing;
  assert.equal($root.children().length, 0);
  assert.ok(!log.includes('new home'));
  assert.deepEqual(log.filter((entry) => entry.startsWith('release')), ['release home.css']);
});

// ---- the Equipment and Maintenance pages, for all nine machines ----------------------------------------------------
const machines = JSON.parse(readFileSync(new URL('Machines/index.json', MACHINE_DATA), 'utf8')).machines;
const PAGE_HTML = '<div data-title></div><div data-category></div><a data-maintenance-link></a><a data-previous href="#/x"><span data-name></span></a><a data-next href="#/x"><span data-name></span></a><div data-machine-host></div><div data-select></div><div data-select-list></div><a data-equipment-link></a><div data-maintenance-host></div>';

function equipmentCtx() {
  const released = [];
  return {
    released,
    data: {
      getMachines: async () => ({ machines }),
      getMachine: async (id) => machines.find((machine) => machine.id === id),
      getMachinesFor: async (department) => machines.filter((machine) => machine.department === department),
      getMaintenance: async (id) => ({ machineId: id }),
    },
    assets: { useStyles: async (styles) => () => released.push(styles[0]) },
  };
}
function spyModule(record) {
  return {
    default: class {
      constructor(options) { record.options = options; record.created = (record.created ?? 0) + 1; }
      async mount($host) { record.host = $host; record.mounted = (record.mounted ?? 0) + 1; }
      destroy() { record.destroyed = (record.destroyed ?? 0) + 1; }
    },
  };
}

for (const { id, department } of MACHINES) {
  test(`the ${id} page mounts that machine's own module and, when left, destroys it and frees its stylesheet`, async () => {
    const record = {};
    const original = MACHINE_MODULES[id].load;
    MACHINE_MODULES[id].load = async () => spyModule(record);
    try {
      const pageCtx = equipmentCtx();
      const page = new EquipmentPage(pageCtx, department);
      dom.$('#root').html(PAGE_HTML);
      await page.mount(dom.$('#root'), { id });
      const machine = machines.find((entry) => entry.id === id);
      assert.equal(record.created, 1);
      assert.equal(record.mounted, 1);
      assert.equal(record.options.machine.id, id);
      assert.equal(record.host.is('[data-machine-host]'), true);
      assert.equal(page.title, machine.name);
      assert.equal(dom.$('#root [data-title]').text(), machine.name);
      assert.equal(dom.$('#root [data-maintenance-link]').attr('href'), machine.maintenanceRoute);
      await tick();
      const same = machines.filter((entry) => entry.department === department);
      const at = same.findIndex((entry) => entry.id === id);
      const next = same[at + 1];
      const previous = same[at - 1];
      assert.equal(dom.$('#root [data-next]').prop('hidden') === true, !next);
      assert.equal(next ? dom.$('#root [data-next]').attr('href') : undefined, next?.route);
      assert.equal(previous ? dom.$('#root [data-previous]').attr('href') : undefined, previous?.route);
      assert.deepEqual(pageCtx.released, []);
      page.destroy();
      assert.equal(record.destroyed, 1, 'the machine component is destroyed');
      assert.deepEqual(pageCtx.released, MACHINE_MODULES[id].styles, 'its stylesheet is released');
      page.destroy();
      assert.equal(record.destroyed, 1, 'destroying twice does not destroy twice');
    } finally {
      MACHINE_MODULES[id].load = original;
    }
  });
}

test('going from one machine to the next leaves no earlier machine or stylesheet behind', async () => {
  const records = { megger: {}, multimeter: {} };
  const originals = Object.fromEntries(Object.keys(records).map((id) => [id, MACHINE_MODULES[id].load]));
  Object.keys(records).forEach((id) => { MACHINE_MODULES[id].load = async () => spyModule(records[id]); });
  try {
    const pageCtx = equipmentCtx();
    const host = new PageHost({ $root: dom.$('#root'), ctx: pageCtx });
    pageCtx.loading = { show() {}, hide() {} };
    pageCtx.assets.loadHtml = async () => PAGE_HTML;
    const originalPage = { ...PAGES['hard-equipment'] };
    const originalLoad = PAGES['hard-equipment'].load;
    PAGES['hard-equipment'].load = async () => ({ default: class extends EquipmentPage { constructor(c) { super(c, 'hard'); } } });
    try {
      await host.show({ name: 'hard-equipment', params: { id: 'megger' }, hash: '#/x' });
      await host.show({ name: 'hard-equipment', params: { id: 'multimeter' }, hash: '#/y' });
      assert.equal(records.megger.destroyed, 1, 'the first machine was destroyed');
      assert.equal(records.multimeter.destroyed, undefined, 'the open machine is still alive');
      assert.deepEqual(pageCtx.released.filter((href) => href === MACHINE_MODULES.megger.styles[0]).length, 1);
      assert.ok(!pageCtx.released.includes(MACHINE_MODULES.multimeter.styles[0]));
      host.destroy();
      assert.equal(records.multimeter.destroyed, 1);
    } finally {
      Object.assign(PAGES['hard-equipment'], originalPage, { load: originalLoad });
    }
  } finally {
    Object.entries(originals).forEach(([id, load]) => { MACHINE_MODULES[id].load = load; });
  }
});

for (const { id, department } of MACHINES) {
  test(`the ${id} maintenance page mounts the checklist for that machine and destroys it and frees its stylesheet on leaving`, async () => {
    clearChecklistProgress();
    const record = {};
    const pageCtx = equipmentCtx();
    const page = new MaintenancePage(pageCtx, department, { load: async () => spyModule(record), styles: ['Custom-style/MaintenanceChecklist/MaintenanceChecklist.css'] });
    dom.$('#root').html(PAGE_HTML);
    await page.mount(dom.$('#root'), { id });
    assert.equal(record.created, 1);
    assert.equal(record.options.machine.id, id);
    assert.equal(record.options.maintenance.machineId, id);
    assert.equal(record.options.department, department);
    assert.equal(record.host.is('[data-maintenance-host]'), true);
    assert.equal(dom.$('#root [data-equipment-link]').attr('href'), machines.find((machine) => machine.id === id).route);
    page.destroy();
    assert.equal(record.destroyed, 1);
    assert.deepEqual(pageCtx.released, ['Custom-style/MaintenanceChecklist/MaintenanceChecklist.css']);
    clearChecklistProgress();
  });
}

test('the maintenance page without a machine lists only that department\'s machines as links to their checklists', async () => {
  for (const department of ['soft', 'hard']) {
    const page = new MaintenancePage(equipmentCtx(), department);
    dom.$('#root').html(PAGE_HTML);
    await page.mount(dom.$('#root'), {});
    const links = dom.$('#root [data-select-list] a').map((_, a) => a.getAttribute('href')).get();
    const expected = machines.filter((machine) => machine.department === department).map((machine) => machine.maintenanceRoute);
    assert.deepEqual(links, expected);
    assert.equal(dom.$('#root [data-select]').prop('hidden'), false);
    assert.equal(dom.$('#root [data-maintenance-host]').prop('hidden'), true);
    page.destroy();
  }
});
