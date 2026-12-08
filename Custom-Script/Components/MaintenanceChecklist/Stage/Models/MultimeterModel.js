import * as CONFIG from '../../../Multimeter/MultimeterConfig.js';
import { buildScene } from '../../../Multimeter/MultimeterScene.js';
import { createInitialState } from '../../../Multimeter/MultimeterState.js';
import { defineModel } from './InspectionModel.js';

// Multimeter: like the alternator (inspection target in the state, amber emphasis for the concern). The leads stay off.
export default defineModel({
  id: 'multimeter',
  camera: CONFIG.CAMERA,
  inside: CONFIG.INSIDE_PARTS,
  build: (THREE, options) => buildScene(THREE, { ...options, config: CONFIG }),
  initialState: createInitialState,
  state: (base, { target, seeThrough }) => ({ ...base, cutaway: seeThrough, inspect: { on: true, target: target ?? 'overview', done: false } }),
  paint: (scene, { concern }) => scene.highlight(concern ? [concern] : []),
  focus: (scene, part) => scene.centerOf(part),
  update: (scene, state, dt, { reduced, time }) => scene.update(state, dt, { reduced, time }),
});
