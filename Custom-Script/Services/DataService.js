import AppConfig from '../Config/AppConfig.js';
import * as Api from './ApiService.js';
import * as Fixtures from './FixtureSource.js';
import { assertAudioIndex, assertGuide, assertMachine, assertMachineList, assertMaintenance, assertNavigation } from './Contracts.js';

/**
 * What components call. It picks the source (fixtures or API) from configuration, checks every reply against the DTO
 * contracts, and keeps finished replies so a page that is opened twice does not ask twice.
 */
const sources = { fixtures: Fixtures, api: Api };
const cache = new Map();

const source = () => sources[AppConfig.dataSource] ?? Fixtures;

function cached(key, load, assertion) {
  if (!cache.has(key)) {
    const promise = load().then(assertion);
    cache.set(key, promise);
    promise.catch(() => cache.delete(key)); // a failed request can be retried
  }
  return cache.get(key);
}

export const getNavigation = () => cached('navigation', () => source().getNavigation(), assertNavigation);
export const getMachines = () => cached('machines', () => source().getMachines(), assertMachineList);
export const getMachine = (machineId) => cached(`machine:${machineId}`, () => source().getMachine(machineId), assertMachine);
export const getMaintenance = (machineId) => cached(`maintenance:${machineId}`, () => source().getMaintenance(machineId), assertMaintenance);
export const getGuide = (machineId) => cached(`guide:${machineId}`, () => source().getGuide(machineId), assertGuide);
export const getAudioIndex = () => cached('audio-index', () => source().getAudioIndex(), assertAudioIndex);

/** The machines of one department, from the list endpoint. */
export async function getMachinesFor(department) {
  const { machines } = await getMachines();
  return machines.filter((machine) => machine.department === department);
}

export const clearCache = () => cache.clear();

export default { getNavigation, getMachines, getMachine, getMaintenance, getGuide, getAudioIndex, getMachinesFor, clearCache };
