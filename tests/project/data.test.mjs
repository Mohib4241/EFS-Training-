import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setTransport } from '../../Custom-Script/Services/AjaxService.js';
import * as DataService from '../../Custom-Script/Services/DataService.js';
import { ContractError, assertGuide, assertMachine, assertMaintenance, assertNavigation } from '../../Custom-Script/Services/Contracts.js';
import * as Api from '../../Custom-Script/Services/ApiService.js';
import { MACHINE_IDS, MACHINES } from '../../Custom-Script/Utils/Constants.js';

const requests = [];
before(() => setTransport(async (options) => {
  requests.push(options.url);
  try {
    return JSON.parse(await readFile(new URL(`../..${options.url}`, import.meta.url), 'utf8'));
  } catch {
    throw { status: 404 };
  }
}));
after(() => setTransport(null));

test('the machine list has the nine required machines, in order, split 3 Soft and 6 Hard', async () => {
  const { machines } = await DataService.getMachines();
  assert.deepEqual(machines.map((machine) => machine.id), MACHINE_IDS);
  assert.equal((await DataService.getMachinesFor('soft')).length, 3);
  assert.equal((await DataService.getMachinesFor('hard')).length, 6);
  assert.ok(machines.some((machine) => machine.id === 'alternator'));
  machines.forEach((machine, index) => assert.equal(machine.department, MACHINES[index].department));
});

test('every machine, its guide and its maintenance pass the DTO contracts through the data service', async () => {
  for (const id of MACHINE_IDS) {
    const machine = await DataService.getMachine(id);
    assert.equal(machine.id, id);
    assert.ok(machine.parts.length >= 10, `${id} has its parts`);
    assert.ok(machine.faults.length >= 3, `${id} has its faults`);
    assert.ok(machine.sources.length >= 1, `${id} names its sources`);
    assert.equal((await DataService.getMaintenance(id)).machineId, id);
    assert.deepEqual((await DataService.getGuide(id)).languages, ['english', 'hinglish']);
  }
  assertNavigation(await DataService.getNavigation());
});

test('Hard Services machines each have three checklists; every part a checklist or fault names exists', async () => {
  for (const { id } of MACHINES.filter((machine) => machine.department === 'hard')) {
    const machine = await DataService.getMachine(id);
    const { tasks } = await DataService.getMaintenance(id);
    assert.equal(tasks.length, 3, id);
    const parts = new Set(machine.parts.map((part) => part.id));
    tasks.forEach((task) => task.checks.forEach((check) => assert.ok(parts.has(check.part), `${id}: ${check.part}`)));
  }
});

test('repeat requests are answered from memory; a missing machine fails with a not-found error', async () => {
  requests.length = 0;
  await DataService.getMachine('megger');
  await DataService.getMachine('megger');
  assert.equal(requests.filter((url) => url.endsWith('megger.json')).length, 0, 'already cached by the earlier tests');
  await assert.rejects(DataService.getMachine('no-such-machine'), { code: 'not-found' });
  await assert.rejects(DataService.getMachine('no-such-machine'), { code: 'not-found' });
  assert.equal(requests.filter((url) => url.includes('no-such-machine')).length, 2, 'a failure is not cached');
});

test('the contracts reject malformed data with clear problems', () => {
  assert.throws(() => assertMachine({ id: 'Bad Id' }), ContractError);
  assert.throws(() => assertMachine({ id: 'x', department: 'soft', name: 'n', intro: 'i', parts: [{ id: 'a', name: 'A', body: 'b' }, { id: 'a', name: 'A', body: 'b' }], faults: [], sources: [] }), /duplicate part id/);
  assert.throws(() => assertMachine({ id: 'x', department: 'soft', name: 'n', intro: 'i', parts: [{ id: 'a', name: 'A', body: 'b' }], faults: [{ id: 'f', label: 'l', parts: ['zzz'], cause: 'c', check: 'k' }], sources: [] }), /unknown part/);
  assert.throws(() => assertMaintenance({ machineId: 'x', tasks: [] }), ContractError);
  assert.throws(() => assertGuide({ machineId: 'x', languages: ['english'], frames: { guide: {}, page: {}, machine: {} } }), ContractError);
  assert.throws(() => assertNavigation({ departments: [] }), ContractError);
  assert.throws(() => assertNavigation(null), ContractError);
  const withTag = (tag) => ({ departments: [{ id: 'd', label: 'D', children: [{ id: 'm', label: 'M', route: '#/d/m', machineId: 'm', tag }] }] });
  assertNavigation(withTag('Wet & dry'));
  assert.throws(() => assertNavigation(withTag('')), /tag/);
  assert.throws(() => assertNavigation(withTag(7)), /tag/);
});

test('the API service and the fixture source expose the same methods (so the backend can replace fixtures)', async () => {
  const Fixtures = await import('../../Custom-Script/Services/FixtureSource.js');
  assert.deepEqual(Object.keys(Api).sort(), Object.keys(Fixtures).sort());
  for (const key of Object.keys(Api)) {
    assert.equal(typeof Api[key], 'function', key);
  }
});
