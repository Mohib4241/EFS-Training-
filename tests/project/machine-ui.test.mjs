import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDom, MACHINE_DATA } from './helpers/dom.mjs';
import Lifecycle from '../../Custom-Script/Components/Shared/Lifecycle.js';
import MachineShell from '../../Custom-Script/Components/Shared/MachineShell.js';
import TeardownControls, { snapOpening, stageName } from '../../Custom-Script/Components/Shared/TeardownControls.js';
import LayerDock from '../../Custom-Script/Components/Shared/LayerDock.js';
import PartPanel from '../../Custom-Script/Components/Shared/PartPanel.js';
import PartNotes, { brief, pushKey } from '../../Custom-Script/Components/Shared/PartNotes.js';
import FaultFinder from '../../Custom-Script/Components/Shared/FaultFinder.js';
import Modal from '../../Custom-Script/Components/Shared/Modal.js';
import Tooltip, { placeTip } from '../../Custom-Script/Components/Shared/Tooltip.js';
import KeyboardShortcuts, { machineShortcuts } from '../../Custom-Script/Components/Shared/KeyboardShortcuts.js';
import { layerOf, partRows, layerList } from '../../Custom-Script/Components/Shared/Layers.js';

const machine = JSON.parse(readFileSync(new URL('Machines/alternator.json', MACHINE_DATA), 'utf8'));

let dom;
let lifecycle;
let $host;
before(() => { dom = createDom('<!doctype html><body><div id="host"></div></body>'); });
after(() => dom.close());
beforeEach(() => {
  dom.setNarrow(false);
  dom.$('body').empty().append('<div id="host"></div>');
  $host = dom.$('#host');
  lifecycle = new Lifecycle();
});
const key = (target, name, init = {}) => {
  const event = new dom.window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};

test('a machine page opens collapsed: only the machine and Start show, and one button opens the panels', () => {
  const calls = [];
  const shell = new MachineShell({ $host, lifecycle, machine, start: { label: 'Start the machine', onToggle: (running) => calls.push(running) } });
  assert.equal(shell.isOpen(), false);
  assert.equal(shell.$sheet.prop('hidden'), true);
  assert.equal(shell.$startButton.text(), 'Start the machine');
  ['$stage', '$toolbar', '$operate', '$panels', '$dock', '$guide', '$status'].forEach((slot) => assert.ok(shell[slot].length === 1, slot));
  shell.$partsButton.trigger('click');
  assert.equal(shell.isOpen(), true);
  assert.equal(shell.$sheet.prop('hidden'), false);
  assert.equal(shell.$partsButton.attr('aria-expanded'), 'true');
  shell.$sheet.find('.machine-panels-close').trigger('click');
  assert.equal(shell.isOpen(), false);
  shell.$startButton.trigger('click');
  assert.deepEqual(calls, [true]);
  assert.equal(shell.$startButton.text(), 'Stop the machine');
  lifecycle.destroy();
  assert.equal($host.children().length, 0);
});

test('the layout changes to the phone layout when the screen gets narrow', () => {
  const shell = new MachineShell({ $host, lifecycle, machine });
  assert.equal(shell.$root.attr('data-layout'), 'wide');
  dom.setNarrow(true);
  assert.equal(shell.isPhone(), true);
  assert.ok(shell.$root.hasClass('machine-shell--phone'));
  dom.setNarrow(false);
  assert.equal(shell.$root.attr('data-layout'), 'wide');
  lifecycle.destroy();
  assert.equal(lifecycle.listenerCount(), 0);
});

test('the opening slider snaps to the named stops and refuses bad values', () => {
  const seen = [];
  const teardown = new TeardownControls({ $host, lifecycle, onChange: (value) => seen.push(value) });
  assert.deepEqual(teardown.$stops.children().toArray().map((node) => node.textContent), ['Assembled', 'Head open', 'Inside', 'Exploded']);
  assert.equal(teardown.change(Number.NaN), false);
  assert.equal(teardown.change(101), false);
  assert.equal(teardown.change(-1), false);
  assert.equal(teardown.change(Infinity), false);
  assert.deepEqual(seen, []);
  assert.equal(teardown.getOpening(), 0);
  teardown.change(34);
  assert.equal(teardown.getOpening(), 35);
  assert.equal(teardown.$stage.text(), 'Head open');
  teardown.change(50);
  assert.equal(teardown.getOpening(), 50);
  assert.equal(teardown.$percent.text(), '50%');
  assert.deepEqual(seen, [35, 50]);
  assert.equal(snapOpening(99.2), 100);
  assert.equal(snapOpening('5'), null);
  assert.equal(stageName(80), 'Inside');
});

test('stop buttons and PageUp / PageDown move the opening, and the page can set it without an echo', () => {
  const seen = [];
  const teardown = new TeardownControls({ $host, lifecycle, onChange: (value) => seen.push(value) });
  teardown.$stops.find('[data-stop="70"]').trigger('click');
  assert.equal(teardown.getOpening(), 70);
  assert.equal(teardown.$stops.find('[data-stop="70"]').attr('aria-pressed'), 'true');
  key(teardown.$slider.get(0), 'PageUp');
  assert.equal(teardown.getOpening(), 100);
  key(teardown.$slider.get(0), 'PageDown');
  assert.equal(teardown.getOpening(), 70);
  assert.equal(teardown.setOpening(0), true);
  assert.equal(teardown.setOpening(Number.NaN), false);
  assert.equal(teardown.getOpening(), 0);
  assert.deepEqual(seen, [70, 100, 70]);
});

test('the layer dock is folded at first, and each layer can be hidden and shown again', () => {
  const seen = [];
  const dock = new LayerDock({ $host, lifecycle, onChange: (hidden) => seen.push(hidden) });
  assert.equal(dock.$body.prop('hidden'), true);
  dock.$toggle.trigger('click');
  assert.equal(dock.$body.prop('hidden'), false);
  assert.equal(dock.$toggle.attr('aria-expanded'), 'true');
  dock.$body.find('[data-layer="2"]').trigger('click');
  dock.$body.find('[data-layer="1"]').trigger('click');
  assert.deepEqual(seen.at(-1), [1, 2]);
  assert.equal(dock.$body.find('[data-layer="2"]').attr('aria-pressed'), 'false');
  dock.$body.find('[data-layer="2"]').trigger('click');
  assert.deepEqual(seen.at(-1), [1]);
  dock.$inside.trigger('click');
  assert.deepEqual(seen.at(-1), [0, 1]);
  assert.equal(dock.$inside.text(), 'Hide inside');
  assert.equal(dock.toggleLayer(9), false);
  assert.equal(dock.setHidden([7]), false);
  assert.equal(seen.length, 4);
});

test('layers come from the machine data and the parts panel lists them under their groups', () => {
  assert.equal(layerOf('alternator', 'frame'), 0);
  assert.equal(layerOf('alternator', 'rotor'), 3);
  assert.equal(layerOf('new-machine', 'x', 'Electromagnetics'), 2);
  const { rows } = partRows('alternator', machine.parts);
  assert.equal(rows.length, machine.parts.length);
  assert.ok(rows.every((row) => row.layer >= 0 && row.layer <= 3));
  assert.ok(layerList('alternator', machine.parts).length >= 3);
});

test('choosing a part shows its detail, and the scene can select and hover too', () => {
  const picked = [];
  const hovered = [];
  const panel = new PartPanel({ $host, lifecycle, machine, onSelect: (id) => picked.push(id), onHover: (id) => hovered.push(id) });
  const groups = panel.$list.find('.part-group h3').toArray().map((node) => node.textContent);
  assert.deepEqual(groups, [...new Set(machine.parts.map((part) => part.group))]);
  panel.$list.find('[data-part="rotor"]').trigger('click');
  const rotor = machine.parts.find((part) => part.id === 'rotor');
  assert.deepEqual(picked, ['rotor']);
  assert.equal(panel.$list.find('[data-part="rotor"]').attr('aria-pressed'), 'true');
  assert.ok(panel.$detail.text().includes(rotor.body));
  assert.ok(panel.$detail.text().includes(rotor.why));
  assert.ok(panel.$detail.text().includes(rotor.motion));
  assert.equal(panel.setSelected('stator'), true);
  assert.equal(panel.$list.find('[data-part="rotor"]').attr('aria-pressed'), 'false');
  assert.equal(panel.setSelected('nope'), false);
  assert.equal(panel.getSelected(), 'stator');
  assert.deepEqual(picked, ['rotor']);
  panel.setHovered('shaft');
  assert.ok(panel.$list.find('[data-part="shaft"]').hasClass('is-hover'));
  panel.$list.find('[data-part="frame"]').trigger('mouseover');
  assert.deepEqual(hovered, ['frame']);
  panel.$detail.find('[data-close]').trigger('click');
  assert.equal(panel.getSelected(), null);
  assert.deepEqual(picked, ['rotor', null]);
});

test('at most three notes show, the newest first, and each goes away after its time', async () => {
  const notes = new PartNotes({ $host, lifecycle, ms: 40 });
  ['a', 'b', 'c', 'd'].forEach((id) => notes.pushNote(id, { title: `Part ${id}`, text: 'It does one thing. It also does another thing.' }));
  assert.deepEqual(notes.keys(), ['d', 'c', 'b']);
  assert.equal($host.find('.part-note').length, 3);
  notes.pushNote('b', { title: 'Part b' });
  assert.deepEqual(notes.keys(), ['b', 'd', 'c']);
  assert.equal(notes.pushNote('', { title: 'x' }), false);
  $host.find('[data-note="d"] [data-dismiss]').trigger('click');
  assert.deepEqual(notes.keys(), ['b', 'c']);
  await new Promise((resolve) => setTimeout(resolve, 90));
  assert.equal($host.find('.part-note').length, 0);
  assert.deepEqual(pushKey(['x', 'y'], 'y'), ['y', 'x']);
  assert.ok(brief('One. Two. Three is a longer sentence than the others.', 10).length <= 10);
  lifecycle.destroy();
});

test('reading a note pauses its clock', async () => {
  const notes = new PartNotes({ $host, lifecycle, ms: 60 });
  notes.pushNote('a', { title: 'Rotor' });
  $host.find('[data-note="a"]').trigger('mouseover');
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.deepEqual(notes.keys(), ['a']);
  $host.find('[data-note="a"]').trigger('mouseout');
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.deepEqual(notes.keys(), []);
  lifecycle.destroy();
});

test('the fault finder lists the data faults, reports the choice and clears with Escape', () => {
  const seen = [];
  const finder = new FaultFinder({ $host, lifecycle, faults: machine.faults, onChange: (id, fault) => seen.push([id, fault?.parts ?? null]) });
  assert.equal(finder.$select.find('option').length, machine.faults.length + 1);
  const fault = machine.faults[0];
  finder.$select.val(fault.id).trigger('change');
  assert.deepEqual(seen, [[fault.id, fault.parts]]);
  assert.equal(finder.$card.prop('hidden'), false);
  assert.ok(finder.$card.text().includes(fault.cause));
  assert.ok(finder.$card.text().includes(fault.check));
  key(finder.$select.get(0), 'Escape');
  assert.deepEqual(seen.at(-1), [null, null]);
  assert.equal(finder.$card.prop('hidden'), true);
  assert.equal(finder.$select.val(), '');
  assert.equal(finder.choose('made-up'), false);
  assert.equal(seen.length, 2);
});

test('a dialog traps focus, closes with Escape and gives focus back', () => {
  const opener = dom.$('<button id="opener">Open</button>').appendTo('body');
  opener.get(0).focus();
  let closed = 0;
  const modal = Modal.open({ title: 'Safety', body: 'Isolate the machine first.', actions: [{ label: 'Got it', primary: true }], onClose: () => { closed += 1; } });
  const dialog = dom.$('[role="dialog"]');
  assert.equal(dialog.attr('aria-modal'), 'true');
  assert.equal(dom.$(`#${dialog.attr('aria-labelledby')}`).text(), 'Safety');
  assert.ok(dialog.get(0).contains(dom.window.document.activeElement));
  const buttons = dialog.find('button').toArray();
  buttons.at(-1).focus();
  const forward = key(buttons.at(-1), 'Tab');
  assert.equal(forward.defaultPrevented, true);
  assert.equal(dom.window.document.activeElement, buttons[0]);
  const backward = key(buttons[0], 'Tab', { shiftKey: true });
  assert.equal(backward.defaultPrevented, true);
  assert.equal(dom.window.document.activeElement, buttons.at(-1));
  key(dom.window.document.activeElement, 'Escape');
  assert.equal(modal.isOpen, false);
  assert.equal(dom.$('[role="dialog"]').length, 0);
  assert.equal(dom.window.document.activeElement, opener.get(0));
  assert.equal(closed, 1);
});

test('a tooltip shows on hover and focus, hides on Escape and stays inside its container', () => {
  const $box = dom.$('<div><button id="t">Part</button></div>').appendTo($host);
  const tips = new Tooltip({ $container: $box, lifecycle });
  tips.attach(dom.$('#t'), 'The rotor turns.');
  dom.$('#t').trigger('mouseenter');
  assert.equal(tips.isVisible(), true);
  assert.equal(dom.$('#t').attr('aria-describedby'), $box.find('[role="tooltip"]').attr('id'));
  key(dom.window.document.body, 'Escape');
  assert.equal(tips.isVisible(), false);
  dom.$('#t').trigger('focusin');
  assert.equal(tips.isVisible(), true);
  dom.$('#t').trigger('focusout');
  assert.equal(tips.isVisible(), false);
  const spot = placeTip({ left: 290, right: 310, top: 10, bottom: 30, width: 20 }, { width: 100, height: 20 }, { left: 0, right: 300, top: 0, bottom: 200 });
  assert.ok(spot.left + 100 <= 300 && spot.left >= 0);
  const above = placeTip({ left: 10, right: 30, top: 170, bottom: 190, width: 20 }, { width: 100, height: 30 }, { left: 0, right: 300, top: 0, bottom: 200 });
  assert.equal(above.above, true);
});

test('shortcuts run their actions, ignore typing in fields, and leave no listener after destroy', () => {
  const log = [];
  let opening = 0;
  const shortcuts = new KeyboardShortcuts({
    lifecycle,
    table: machineShortcuts({ getOpening: () => opening, setOpening: (value) => { opening = value; log.push(`open ${value}`); }, reset: () => log.push('reset'), toggleParts: () => log.push('parts'), escape: () => { log.push('escape'); } }),
  });
  assert.equal(lifecycle.listenerCount(), 1);
  const input = dom.$('<input id="field">').appendTo($host).get(0);
  key(dom.window.document.body, 'ArrowUp');
  key(dom.window.document.body, 'ArrowUp');
  key(dom.window.document.body, 'ArrowDown');
  key(dom.window.document.body, 'End');
  key(dom.window.document.body, 'Home');
  key(dom.window.document.body, 'R');
  key(dom.window.document.body, 'f');
  key(dom.window.document.body, 'Escape');
  assert.deepEqual(log, ['open 5', 'open 10', 'open 5', 'open 100', 'open 0', 'reset', 'parts', 'escape']);
  log.length = 0;
  key(input, 'r');
  key(dom.window.document.body, 'r', { ctrlKey: true });
  assert.deepEqual(log, []);
  shortcuts.unbind();
  assert.equal(lifecycle.listenerCount(), 0);
  key(dom.window.document.body, 'r');
  assert.deepEqual(log, []);
});

test('an action that returns false leaves the key alone', () => {
  const shortcuts = new KeyboardShortcuts({ lifecycle, table: { Escape: () => false } });
  assert.equal(key(dom.window.document.body, 'Escape').defaultPrevented, false);
  shortcuts.destroy();
  lifecycle.destroy();
  assert.equal(lifecycle.listenerCount(), 0);
});

test('destroying the lifecycle removes every control and listener', () => {
  const shell = new MachineShell({ $host, lifecycle, machine });
  new TeardownControls({ $host: shell.$teardown, lifecycle });
  new LayerDock({ $host: shell.$dock, lifecycle });
  new PartPanel({ $host: shell.$panels, lifecycle, machine });
  new FaultFinder({ $host: shell.$panels, lifecycle, faults: machine.faults });
  new PartNotes({ $host: shell.$stage, lifecycle });
  new KeyboardShortcuts({ lifecycle, table: { r: () => {} } });
  assert.ok(lifecycle.listenerCount() > 5);
  lifecycle.destroy();
  assert.equal(lifecycle.listenerCount(), 0);
  assert.equal($host.children().length, 0);
});
