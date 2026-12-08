import { CAMERA, HIDDEN_PARTS } from '../../../Hyper2000B/Hyper2000BConfig.js';
import { buildScene } from '../../../Hyper2000B/Hyper2000BScene.js';
import { createInitialState } from '../../../Hyper2000B/Hyper2000BState.js';
import { defineModel } from './InspectionModel.js';

// Scrubber dryer: no "next part" tone, so the part to look at uses the strongest non-fault glow (hover); the concern is the
// scene's amber pulse (it stops under reduced motion). The cutaway is `seeInside`.
export default defineModel({
  id: 'hyper-2000b',
  camera: CAMERA,
  inside: HIDDEN_PARTS,
  build: (THREE, options) => buildScene(THREE, options),
  initialState: () => createInitialState(),
  state: (base, { seeThrough }) => ({ ...base, seeInside: seeThrough }),
  paint(scene, { target, concern }) {
    scene.setHover(target);
    scene.highlight(concern ? [concern] : []);
  },
  focus: (scene, part) => scene.centreOf(part),
  update: (scene, state, dt, { reduced }) => scene.update(state, dt, { reduced }),
});
