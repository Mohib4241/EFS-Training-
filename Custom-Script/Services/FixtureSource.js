import AppConfig from '../Config/AppConfig.js';
import { ajaxRequest } from './AjaxService.js';

/**
 * Phase 2 development data: JSON files in /Data, read through the same AJAX service as the real API. Same method names and
 * the same DTOs as ApiService.js. It is chosen only by AppConfig.dataSource; no component imports it directly.
 */
const url = (path) => `${AppConfig.fixtureBaseUrl}${path}`;

export const getNavigation = () => ajaxRequest({ url: url('/Navigation/navigation.json') });
export const getMachines = () => ajaxRequest({ url: url('/Machines/index.json') });
export const getMachine = (machineId) => ajaxRequest({ url: url(`/Machines/${machineId}.json`) });
export const getMaintenance = (machineId) => ajaxRequest({ url: url(`/Maintenance/${machineId}.json`) });
export const getGuide = (machineId) => ajaxRequest({ url: url(`/Guide/${machineId}.json`) });
export const getAudioIndex = () => ajaxRequest({ url: url('/Guide/audio-index.json') });
