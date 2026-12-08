import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createDom, MACHINE_DATA } from './helpers/dom.mjs';
import Lifecycle from '../../Custom-Script/Components/Shared/Lifecycle.js';
import GuideTiles from '../../Custom-Script/Components/Shared/GuideTiles.js';
import MachineShell from '../../Custom-Script/Components/Shared/MachineShell.js';
import Guide, { GUIDE_END_EVENT, GUIDE_FRAME_EVENT } from '../../Custom-Script/Components/Shared/Guide.js';
import EquipmentPage, { eyebrowFor, optionLabel } from '../../Custom-Script/Components/Shared/EquipmentPage.js';
import { MACHINE_MODULES } from '../../Custom-Script/Config/MachineRegistry.js';

let dom;
let lifecycle;
before(() => { dom = createDom('<!doctype html><body></body>'); });
after(() => dom.close());
beforeEach(() => {
  dom.setNarrow(false);
  dom.$('body').empty().append('<div class="equipment"><div data-guide-slot></div><div id="host"></div></div>');
  lifecycle = new Lifecycle();
});

const machine = { name: 'Alternator', maintenanceRoute: '#/hard-services/maintenance/alternator' };
const TILES = [
  { id: 'inside', title: 'See inside', hint: 'Open the machine', target: 'inside' },
  { id: 'start', title: 'Run the alternator', hint: 'Make it turn', target: 'startup', start: true, body: true },
  { id: 'experiment', title: 'Experiment', hint: 'Try a change', section: 'experiment' },
  { id: 'maintenance', title: 'Maintenance', hint: 'Checklist', link: 'maintenance', target: 'maintenance' },
];
const shellWith = (options = {}) => new MachineShell({ $host: dom.$('#host'), lifecycle, machine, tiles: TILES, caption: 'Conceptual geometry', start: { label: 'Run the alternator', activeLabel: 'Stop the alternator' }, ...options });
const active = (shell) => shell.tile('inside').$item.parent().find('[data-active="true"]').map((_i, node) => node.getAttribute('data-tile')).get();

test('the tiles open collapsed and simple: four numbered tiles, the first one chosen, nothing unfolded', () => {
  const shell = shellWith();
  const $items = dom.$('.guide-tile');
  assert.deepEqual($items.map((_i, node) => node.getAttribute('data-num')).get(), ['1', '2', '3', '4']);
  assert.deepEqual(active(shell), ['inside']);
  assert.equal(shell.tile('start').$body.prop('hidden'), true);
  assert.equal(shell.tile('start').$button.attr('aria-expanded'), 'false');
  assert.equal(shell.isOpen(), false, 'Parts & controls is closed');
  assert.equal(dom.$('.machine-caption').text(), 'Conceptual geometry');
  assert.equal(shell.tile('maintenance').$button.get(0).tagName, 'A');
  assert.equal(shell.tile('maintenance').$button.attr('href'), machine.maintenanceRoute);
  assert.equal(shell.tile('inside').$button.get(0).tagName, 'BUTTON');
});

test('choosing a tile does its action and marks it; the Start tile opens its steps and folds them again', () => {
  const heard = [];
  const starts = [];
  const shell = shellWith({ onTile: (id) => heard.push(id), start: { label: 'Run the alternator', activeLabel: 'Stop the alternator', onToggle: (running) => starts.push(running) } });
  shell.tile('inside').$button.trigger('click');
  assert.deepEqual(heard, ['inside']);
  shell.tile('start').$button.trigger('click');
  assert.deepEqual(starts, [true]);
  assert.deepEqual(active(shell), ['start']);
  assert.equal(shell.tile('start').$body.prop('hidden'), false, 'the steps open when the machine starts');
  assert.equal(shell.tile('start').$button.text(), 'Stop the alternator');
  assert.equal(shell.$startButton.attr('aria-pressed'), 'true');
  shell.tile('start').$button.trigger('click');
  assert.deepEqual(starts, [true, false]);
  assert.equal(shell.tile('start').$body.prop('hidden'), true, 'the steps fold when it stops');
  assert.equal(shell.tile('start').$button.text(), 'Run the alternator');
});

test('the Experiment tile opens that section of Parts & controls; Maintenance is a link, not a button action', () => {
  const shell = shellWith();
  shell.$panels.append('<details data-section="experiment"><summary>Experiment</summary><button type="button">Go</button></details>');
  shell.tile('experiment').$button.trigger('click');
  assert.equal(shell.isOpen(), true);
  assert.equal(shell.$panels.find('details').prop('open'), true);
  assert.deepEqual(active(shell), ['experiment']);
  assert.equal(shell.openSection('nothing-here'), false);
});

test('a shell without tiles still has one Start tile (so every page has a way to begin)', () => {
  const shell = new MachineShell({ $host: dom.$('#host'), lifecycle, machine, start: { label: 'Start the machine' } });
  assert.equal(dom.$('.guide-tile').length, 1);
  assert.equal(shell.$startButton.text(), 'Start the machine');
  const none = new MachineShell({ $host: dom.$('#host'), lifecycle, machine });
  assert.equal(none.tile('start'), null);
  assert.equal(none.$startButton, null);
});

test('the guide drives the tiles: a step lights its tile, and ending the guide goes back to the first tile, folded', () => {
  const shell = shellWith();
  const host = shell.$guide.get(0);
  const send = (name, detail) => host.dispatchEvent(new dom.window.CustomEvent(name, { detail }));
  send(GUIDE_FRAME_EVENT, { phase: 'start', frame: { target: 'maintenance' } });
  assert.deepEqual(active(shell), ['maintenance']);
  send(GUIDE_FRAME_EVENT, { phase: 'start', frame: { target: 'startup' } });
  assert.deepEqual(active(shell), ['start']);
  assert.equal(shell.tile('start').$body.prop('hidden'), false, 'a step about starting shows the steps');
  send(GUIDE_FRAME_EVENT, { phase: 'end', frame: { target: 'inside' } });
  assert.deepEqual(active(shell), ['start'], 'only the start of a step is followed');
  send(GUIDE_END_EVENT, {});
  assert.deepEqual(active(shell), ['inside']);
  assert.equal(shell.tile('start').$body.prop('hidden'), true);
});

test('the Guide toolbar lives in the page heading, and destroying the page leaves no listener, tile or text', () => {
  const baseline = lifecycle.listenerCount();
  const shell = shellWith();
  assert.equal(shell.$guide.is('[data-guide-slot]'), true);
  assert.ok(lifecycle.listenerCount() > baseline);
  shell.$guide.append('<button type="button">Guide</button>');
  lifecycle.destroy();
  assert.equal(dom.$('#host').children().length, 0);
  assert.equal(dom.$('[data-guide-slot]').children().length, 0, 'the slot is emptied');
  assert.equal(lifecycle.listenerCount(), 0);
});

test('GuideTiles on its own: titles and hints can be changed, only one body is open, and destroy removes it', () => {
  const tiles = new GuideTiles({ $host: dom.$('#host'), tiles: [{ id: 'a', title: 'A', hint: 'h', body: true }, { id: 'b', title: 'B', hint: '', body: true }, { id: 'c', title: 'C', hint: '' }] });
  tiles.setTitle('c', 'See');
  tiles.setHint('c', 'new hint');
  assert.equal(tiles.tile('c').$button.text(), 'See');
  assert.equal(tiles.tile('c').$hint.text(), 'new hint');
  tiles.choose('a');
  tiles.choose('b');
  assert.equal(tiles.isExpanded('a'), false);
  assert.equal(tiles.isExpanded('b'), true);
  tiles.choose('b');
  assert.equal(tiles.isExpanded('b'), false);
  assert.equal(tiles.setActive('zzz'), false);
  assert.equal(tiles.forTarget('nothing'), null);
  tiles.destroy();
  assert.equal(dom.$('.guide-tiles').length, 0);
});

// ---- the Guide toolbar in the heading ----
const readJson = async (path) => JSON.parse(await readFile(new URL(path, MACHINE_DATA), 'utf8'));

test('in the heading the Guide is one button (Stop guide while it plays), plus sound and language', async () => {
  const guide = new Guide({
    machine: await readJson('Machines/megger.json'),
    ctx: { data: { getGuide: async () => readJson('Guide/megger.json') } },
    $host: dom.$('[data-guide-slot]'),
    narrator: { synth: { getVoices: () => [], speak() {}, cancel() {}, resume() {}, addEventListener() {}, removeEventListener() {} }, Utterance: class {}, storage: { getItem: () => null, setItem() {}, removeItem() {} } },
  });
  await guide.mount();
  const names = () => dom.$('[data-guide-slot] .guide-button:not([hidden])').map((_i, node) => node.textContent.trim()).get();
  assert.equal(guide.compact, true);
  assert.deepEqual(names(), ['Guide']);
  assert.equal(dom.$('[data-guide-slot] select.guide-language').length, 1);
  const frames = [];
  dom.$('[data-guide-slot]').get(0).addEventListener(GUIDE_FRAME_EVENT, (event) => frames.push(event.detail.phase));
  guide.startGuide('guide');
  assert.ok(names().includes('Stop guide'));
  assert.equal(frames[0], 'start');
  guide.destroy();
});

// ---- the page heading ----
test('the heading wording: eyebrow and the "Choose equipment" labels', () => {
  assert.equal(eyebrowFor({ brand: 'WEG', reference: 'W22 · capacitor start/run reference', category: 'x' }, 'hard'), 'Hard Services · WEG · W22 · capacitor start/run reference');
  assert.equal(eyebrowFor({ category: 'Wet' }, 'soft'), 'Soft Services · Wet');
  assert.equal(optionLabel({ short: 'Junior 103', name: 'Junior 103', brand: 'CleanTech' }), 'CleanTech · Junior 103');
  assert.equal(optionLabel({ short: 'WEG 1 Phase', name: 'x', brand: 'WEG' }), 'WEG 1 Phase');
  assert.equal(optionLabel({ name: 'Cascade' }), 'Cascade');
});

test('"Choose equipment" lists the department\'s machines and opens the chosen one through the router', async () => {
  const machines = [
    { id: 'megger', name: 'Megger', short: 'Megger', brand: 'Fluke', route: '#/hard-services/equipment/megger', maintenanceRoute: '#/m' },
    { id: 'multimeter', name: 'Multimeter', short: 'Multimeter', route: '#/hard-services/equipment/multimeter', maintenanceRoute: '#/m' },
    { id: 'junior-103', name: 'Junior 103', short: 'Junior 103', route: '#/soft-services/equipment/junior-103', maintenanceRoute: '#/m' },
  ];
  const opened = [];
  const ctx = {
    router: { navigate: (route) => opened.push(route) },
    data: { getMachine: async () => machines[0], getMachines: async () => ({ machines }) },
    assets: { useStyles: async () => () => {} },
  };
  const original = MACHINE_MODULES.megger.load;
  MACHINE_MODULES.megger.load = async () => ({ default: class { async mount() {} destroy() {} } });
  const page = new EquipmentPage(ctx, 'hard');
  try {
    dom.$('body').html('<h1 data-title></h1><p data-category></p><p data-subtitle></p><select data-equipment-select></select><div data-machine-host></div>');
    await page.mount(dom.$('body'), { id: 'megger' });
    const $select = dom.$('[data-equipment-select]');
    const options = $select.find('option').map((_i, node) => node.value).get();
    assert.deepEqual(options, ['#/hard-services/equipment/megger', '#/hard-services/equipment/multimeter'], 'only this department');
    assert.equal($select.val(), '#/hard-services/equipment/megger');
    assert.equal(dom.$('[data-category]').text().startsWith('Hard Services'), true);
    assert.equal(dom.$('[data-subtitle]').text(), machines[0].intro ?? '');
    $select.val('#/hard-services/equipment/multimeter').trigger('change');
    assert.deepEqual(opened, ['#/hard-services/equipment/multimeter']);
  } finally {
    page.destroy();
    MACHINE_MODULES.megger.load = original;
  }
});
