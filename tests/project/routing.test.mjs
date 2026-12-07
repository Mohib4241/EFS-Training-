import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { allMachineRoutes, parseHash } from '../../Custom-Script/Components/Navigation/Router.js';
import { findTrail } from '../../Custom-Script/Components/Navigation/Navigation.js';
import { MACHINES, MACHINE_IDS, ROUTES } from '../../Custom-Script/Utils/Constants.js';
import { PAGES } from '../../Custom-Script/Config/Routes.js';
import { MACHINE_MODULES } from '../../Custom-Script/Config/MachineRegistry.js';

const readJson = async (path) => JSON.parse(await readFile(new URL(`../../Data/${path}`, import.meta.url), 'utf8'));

test('the empty address and #/home open Home', () => {
  assert.equal(parseHash('').name, 'home');
  assert.equal(parseHash('#').name, 'home');
  assert.equal(parseHash('#/home/').name, 'home');
});

test('every department and machine route resolves to its page', () => {
  assert.equal(parseHash(ROUTES.SOFT).name, 'soft-services');
  assert.equal(parseHash(ROUTES.HARD).name, 'hard-services');
  assert.equal(parseHash(ROUTES.softMaintenance()).name, 'soft-maintenance');
  assert.equal(parseHash(ROUTES.hardMaintenance()).name, 'hard-maintenance');
  const machines = MACHINES.map((machine) => ({ id: machine.id, department: machine.department }));
  for (const hash of allMachineRoutes(machines)) {
    const route = parseHash(hash);
    assert.notEqual(route.name, 'not-found', hash);
    assert.ok(PAGES[route.name], `${hash} has a page definition`);
    assert.ok(route.params.id, `${hash} carries the machine id`);
  }
});

test('unknown routes and a machine under the wrong department are not found', () => {
  for (const hash of ['#/nope', '#/soft-services/equipment/motor-1ph', '#/hard-services/equipment/junior-103', '#/soft-services/equipment/', '#/soft-services/equipment/x y', '#/hard-services/maintenance/junior-429']) {
    assert.equal(parseHash(hash).name, 'not-found', hash);
  }
});

test('every route name has a page with markup, styles and a loader; every machine has its own module', () => {
  for (const [name, page] of Object.entries(PAGES)) {
    assert.ok(page.html.endsWith('.html') && page.styles.length > 0 && typeof page.load === 'function', name);
  }
  assert.deepEqual(Object.keys(MACHINE_MODULES).sort(), [...MACHINE_IDS].sort());
  for (const [id, entry] of Object.entries(MACHINE_MODULES)) {
    assert.equal(entry.styles.length, 1, id);
  }
});

test('every link in the navigation data opens a real page, and each machine appears exactly once', async () => {
  const navigation = await readJson('Navigation/navigation.json');
  const routes = [];
  const walk = (nodes) => nodes.forEach((node) => {
    if (node.route) {
      routes.push(node.route);
    }
    walk(node.children ?? []);
  });
  walk(navigation.departments);
  routes.forEach((hash) => assert.notEqual(parseHash(hash).name, 'not-found', hash));
  const machines = (await readJson('Machines/index.json')).machines;
  machines.forEach((machine) => assert.equal(routes.filter((hash) => hash === machine.route).length, 1, machine.id));
});

test('the breadcrumb trail follows the navigation hierarchy', async () => {
  const navigation = await readJson('Navigation/navigation.json');
  assert.deepEqual(findTrail(navigation.departments, '#/hard-services/equipment/megger'), ['Hard Services', 'Equipment', 'Instruments', 'Megger']);
  assert.deepEqual(findTrail(navigation.departments, '#/soft-services/equipment/junior-429'), ['Soft Services', 'Equipment', 'Vacuum Cleaner', 'Wet', 'CleanTech', 'Junior 429']);
  assert.equal(findTrail(navigation.departments, '#/missing'), null);
});
