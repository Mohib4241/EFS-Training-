import { createMachineStage } from '../Shared/MachineStage.js';
import * as DEFAULT_CONFIG from './AlternatorConfig.js';
import { buildScene } from './AlternatorScene.js';
import { createLabels } from './AlternatorLabels.js';

/**
 * Puts the alternator scene on a canvas (see Shared/MachineStage.js for the stage and its actions). Only the scene, the labels
 * and the camera numbers are the alternator's own.
 *
 *   const stage = await createAlternatorStage({ $stage, machine, lifecycle, onSelect(id), onHover(id, info) });
 * THREE, rigOptions and createCanvas can be injected for tests (fake renderer, no WebGL).
 */
export const createAlternatorStage = ({ config = DEFAULT_CONFIG, ...options }) => createMachineStage({
  ...options, config, buildScene, createLabels, classPrefix: 'alt',
});
