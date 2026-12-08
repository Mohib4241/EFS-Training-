import * as CONFIG from '../../../HvacCascade/HvacCascadeConfig.js';
import { buildScene } from '../../../HvacCascade/HvacCascadeScene.js';
import { createInitialState } from '../../../HvacCascade/HvacCascadeState.js';
import { defineModel } from './InspectionModel.js';

// HVAC cascade: like the alternator. Every part of the plant is in plain view, so nothing needs the shell made see-through.
export default defineModel({
  id: 'cascade',
  camera: CONFIG.CAMERA,
  bounds: CONFIG.SHADOW_BOUNDS,
  build: (THREE, options) => buildScene(THREE, { ...options, config: CONFIG }),
  initialState: createInitialState,
  state: (base, { target, seeThrough }) => ({ ...base, cutaway: seeThrough, inspect: { on: true, target: target ?? 'overview', done: false } }),
  paint: (scene, { concern }) => scene.highlight(concern ? [concern] : []),
  focus: (scene, part) => scene.centerOf(part),
  update: (scene, state, dt, { reduced, time }) => scene.update(state, dt, { reduced, time }),
});
