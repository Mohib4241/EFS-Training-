import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createDom } from './helpers/dom.mjs';
import Store, { reject } from '../../Custom-Script/Components/Shared/Store.js';
import EquipmentPage from '../../Custom-Script/Components/Shared/EquipmentPage.js';
import MaintenancePage, { clearChecklistProgress } from '../../Custom-Script/Components/Shared/MaintenancePage.js';
import PartPanel from '../../Custom-Script/Components/Shared/PartPanel.js';
import PartNotes from '../../Custom-Script/Components/Shared/PartNotes.js';
import Lifecycle from '../../Custom-Script/Components/Shared/Lifecycle.js';
import { layerList } from '../../Custom-Script/Components/Shared/Layers.js';
import { MACHINE_MODULES } from '../../Custom-Script/Config/MachineRegistry.js';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

let dom;
before(() => { dom = createDom(); });
after(() => dom.close());

const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};

// ---- Store ----
const counter = () => new Store((state, action) => (action.type === 'inc' ? { n: state.n + 1 } : action.type === 'no' ? reject('no') : state), () => ({ n: 0 }));

test('one throwing listener does not stop the others from hearing the change', () => {
  const store = counter();
  const heard = [];
  const originalError = console.error;
  console.error = () => {};
  try {
    store.subscribe(() => { throw new Error('render failed'); });
    store.subscribe((state) => heard.push(state.n));
    const result = store.dispatch({ type: 'inc' });
    assert.equal(result.ok, true);
    assert.deepEqual(heard, [1]);
  } finally {
    console.error = originalError;
  }
});

test('a change made while listeners are being told reaches every listener in order', () => {
  const store = counter();
  const second = [];
  store.subscribe((state) => { if (state.n === 1) { store.dispatch({ type: 'inc' }); } });
  store.subscribe((state) => second.push(state.n));
  store.dispatch({ type: 'inc' });
  assert.deepEqual(second, [1, 2]);
});

test('a destroyed store cannot be reset', () => {
  const store = counter();
  store.dispatch({ type: 'inc' });
  store.destroy();
  store.reset();
  assert.equal(store.getState().n, 1);
});

// ---- the equipment and maintenance pages ----
const machine = { id: 'megger', name: 'Megger', category: 'Test', maintenanceRoute: '#/m', route: '#/r', short: 'Megger' };
const pageHtml = '<div data-title></div><div data-category></div><a data-maintenance-link></a><a data-previous><span data-name></span></a><a data-next><span data-name></span></a><div data-machine-host></div><div data-select></div><div data-equipment-link></div><div data-maintenance-host></div>';

function fakeCtx({ machines = () => Promise.resolve({ machines: [machine] }) } = {}) {
  const released = [];
  return {
    released,
    data: { getMachine: async () => machine, getMachines: machines, getMaintenance: async () => ({ machineId: 'megger' }) },
    assets: { useStyles: async () => () => released.push('styles') },
  };
}

function fakeModule(log) {
  return {
    default: class {
      constructor(options) { log.options = options; log.created = (log.created ?? 0) + 1; }
      async mount() { log.mounted = true; await log.gate?.promise; }
      destroy() { log.destroyed = (log.destroyed ?? 0) + 1; }
    },
  };
}

const withLoader = (entry, loader, body) => {
  const original = entry.load;
  entry.load = loader;
  return Promise.resolve(body()).finally(() => { entry.load = original; });
};

test('leaving a machine page while its module is loading builds nothing and frees the stylesheet', async () => {
  const log = {};
  const gate = deferred();
  const ctx = fakeCtx();
  const page = new EquipmentPage(ctx, 'hard');
  await withLoader(MACHINE_MODULES.megger, () => gate.promise, async () => {
    dom.$('body').html(pageHtml);
    const mounting = page.mount(dom.$('body'), { id: 'megger' });
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    page.destroy();
    gate.resolve(fakeModule(log));
    await mounting;
  });
  assert.equal(log.created, undefined);
  assert.deepEqual(ctx.released, ['styles']);
});

test('leaving a machine page while it is mounting destroys the component when the mount ends', async () => {
  const log = { gate: deferred() };
  const ctx = fakeCtx();
  const page = new EquipmentPage(ctx, 'hard');
  await withLoader(MACHINE_MODULES.megger, async () => fakeModule(log), async () => {
    dom.$('body').html(pageHtml);
    const mounting = page.mount(dom.$('body'), { id: 'megger' });
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    assert.equal(log.mounted, true);
    page.destroy();
    assert.equal(log.destroyed, undefined, 'not torn down in the middle of its own mount');
    log.gate.resolve();
    await mounting;
  });
  assert.equal(log.destroyed, 1);
  assert.deepEqual(ctx.released, ['styles']);
});

test('a failed machine list hides the Previous and Next links and does not break the page', async () => {
  const log = {};
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  const originalWarn = console.warn;
  console.warn = () => {};
  const ctx = fakeCtx({ machines: () => Promise.reject(new Error('The server had a problem.')) });
  const page = new EquipmentPage(ctx, 'hard');
  try {
    await withLoader(MACHINE_MODULES.megger, async () => fakeModule(log), async () => {
      dom.$('body').html(pageHtml);
      await page.mount(dom.$('body'), { id: 'megger' });
      await new Promise((resolve) => { setTimeout(resolve, 10); });
    });
  } finally {
    console.warn = originalWarn;
    process.off('unhandledRejection', onUnhandled);
  }
  assert.equal(log.mounted, true);
  assert.equal(dom.$('[data-previous]').prop('hidden'), true);
  assert.equal(dom.$('[data-next]').prop('hidden'), true);
  assert.deepEqual(unhandled, []);
  page.destroy();
});

test('leaving the checklist while it loads builds nothing; coming back keeps what was practised', async () => {
  clearChecklistProgress();
  const log = {};
  const gate = deferred();
  const ctx = fakeCtx();
  const early = new MaintenancePage(ctx, 'hard', { load: () => gate.promise, styles: [] });
  dom.$('body').html(pageHtml);
  const mounting = early.mount(dom.$('body'), { id: 'megger' });
  await new Promise((resolve) => { setTimeout(resolve, 5); });
  early.destroy();
  gate.resolve(fakeModule(log));
  await mounting;
  assert.equal(log.created, undefined);
  assert.deepEqual(ctx.released, ['styles']);

  const loader = { load: async () => fakeModule(log), styles: [] };
  const first = new MaintenancePage(ctx, 'hard', loader);
  dom.$('body').html(pageHtml);
  await first.mount(dom.$('body'), { id: 'megger' });
  assert.equal(log.options.progress, undefined);
  log.options.onProgress({ selected: 'x', tasks: { x: { practised: true } } });
  first.destroy();
  const second = new MaintenancePage(ctx, 'hard', loader);
  dom.$('body').html(pageHtml);
  await second.mount(dom.$('body'), { id: 'megger' });
  assert.deepEqual(log.options.progress, { selected: 'x', tasks: { x: { practised: true } } });
  second.destroy();
  clearChecklistProgress();
});

// ---- the parts panel, notes and layers ----
test('a colour from data cannot break out of the part swatch', () => {
  const lifecycle = new Lifecycle();
  dom.$('body').html('<div id="h"></div>');
  const panel = new PartPanel({
    $host: dom.$('#h'), lifecycle, machine: { id: 'x', name: 'X', parts: [{ id: 'a', name: 'A', group: 'G', body: 'b' }] }, onSelect: () => {},
  });
  panel.rows = [{ id: 'a', name: 'A', group: 'G', color: 'red" onfocus="alert(1)', hidden: false }];
  panel.paintList();
  assert.equal(panel.$list.find('[onfocus]').length, 0);
  assert.equal(panel.$list.find('button[data-part="a"] i').length, 1);
  lifecycle.destroy();
});

test('a part note can carry a second paragraph and a Safety line', () => {
  const lifecycle = new Lifecycle();
  dom.$('body').html('<div id="h"></div>');
  const notes = new PartNotes({ $host: dom.$('#h'), lifecycle, ms: 100000 });
  notes.pushNote('motor', { title: 'Electric motor', text: 'Turns the fan.', more: 'Why it matters.', safety: 'Isolate first.' });
  const $note = dom.$('#h .part-note');
  assert.equal($note.find('p').length, 3, 'brief text, second paragraph and Safety line');
  assert.match($note.find('.part-note-safety').text(), /^Safety\. Isolate first\./);
  lifecycle.destroy();
});

test('Hard machines name their layers for what they hide, not as a vacuum cleaner', () => {
  const parts = [{ id: 'screen', group: 'x' }, { id: 'case', group: 'x' }];
  const labels = layerList('megger', parts).map((item) => item.label);
  assert.ok(labels.every((label) => !/Filters and sensors|Outer shell/.test(label)), labels.join());
  assert.equal(layerList('junior-103', [{ id: 'cover' }])[0].label, 'Outer shell');
});

// ---- styles and docs ----
test('the Guide sound icon is a same-origin file, never a data: URI the page policy blocks', () => {
  const css = read('Custom-style/Shared/Guide.css');
  assert.doesNotMatch(css, /data:/);
  ['sound-off', 'sound-on'].forEach((name) => {
    assert.match(css, new RegExp(`Assets/Icons/${name}\\.svg`));
    assert.ok(existsSync(new URL(`../../Assets/Icons/${name}.svg`, import.meta.url)));
  });
});

const luminance = (hex) => {
  const channel = (index) => {
    const value = parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('muted text and eyebrows read at 4.5:1 on the page background', () => {
  const vars = read('Custom-style/Shared/Variables.css');
  const token = (name) => vars.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i'))[1];
  assert.ok(contrast(token('muted'), token('paper')) >= 4.5);
  assert.match(read('Custom-style/Shared/Typography.css'), /\.eyebrow[^}]*color: var\(--teal-deep\)/);
  assert.ok(contrast(token('teal-deep'), token('paper')) >= 4.5);
});

test('touch targets of the Guide, navigation and checklist summary are at least 44px', () => {
  assert.doesNotMatch(read('Custom-style/Shared/Guide.css'), /min-height: 4[0-3]px/);
  assert.doesNotMatch(read('Custom-style/Navigation/Navigation.css'), /\.nav-(link|group > summary)[^}]*min-height: (3\d|4[0-3])px/);
  assert.match(read('Custom-style/MaintenanceChecklist/MaintenanceChecklist.css'), /\.mc-limits summary \{[^}]*min-height: 44px/);
});

test('the guidelines document the one media-element exception for recorded Guide audio', () => {
  assert.match(read('docs/DEVELOPMENT_GUIDELINES.md'), /Narrator\.js[^\n]*only/);
});
