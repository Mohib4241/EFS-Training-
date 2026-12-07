import AppConfig from '../Config/AppConfig.js';
import { ajaxRequest } from './AjaxService.js';

/**
 * The production data source: the endpoints of the ASP.NET Core MVC backend (Phase 3). Nothing here knows about fixtures.
 * Every method returns the same DTO as FixtureSource.js, which is what lets the two be swapped by configuration.
 */
const url = (path) => `${AppConfig.apiBaseUrl}${path}`;
const id = encodeURIComponent;

export const getNavigation = () => ajaxRequest({ url: url('/navigation') });
export const getMachines = () => ajaxRequest({ url: url('/machines') });
export const getMachine = (machineId) => ajaxRequest({ url: url(`/machines/${id(machineId)}`) });
export const getMaintenance = (machineId) => ajaxRequest({ url: url(`/machines/${id(machineId)}/maintenance`) });
export const getGuide = (machineId) => ajaxRequest({ url: url(`/machines/${id(machineId)}/guide`) });
export const getAudioIndex = () => ajaxRequest({ url: url('/guide/audio-index') });
