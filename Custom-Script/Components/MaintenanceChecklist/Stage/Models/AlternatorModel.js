import * as CONFIG from '../../../Alternator/AlternatorConfig.js';
import { buildScene } from '../../../Alternator/AlternatorScene.js';
import { createInitialState } from '../../../Alternator/AlternatorState.js';
import { defineModel } from './InspectionModel.js';

// Alternator: the part to look at is the inspection target of the state; the concern is the scene's amber emphasis and marker.
export default defineModel({
  id: 'alternator',
  camera: CONFIG.CAMERA,
  inside: CONFIG.INSIDE_PARTS,
  build: (THREE, options) => buildScene(THREE, { ...options, config: CONFIG }),
  initialState: createInitialState,
  state: (base, { target, seeThrough }) => ({ ...base, cutaway: seeThrough, inspect: { on: true, target: target ?? 'overview', done: false } }),
  paint: (scene, { concern }) => scene.highlight(concern ? [concern] : []),
  focus: (scene, part) => scene.centerOf(part),
  update: (scene, state, dt, { reduced, time }) => scene.update(state, dt, { reduced, time }),
});
