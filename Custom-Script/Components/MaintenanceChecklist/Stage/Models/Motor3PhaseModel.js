import * as CONFIG from '../../../Motor3Phase/Motor3PhaseConfig.js';
import { buildScene } from '../../../Motor3Phase/Motor3PhaseScene.js';
import { createInitialState } from '../../../Motor3Phase/Motor3PhaseState.js';
import { defineModel } from './InspectionModel.js';

// Three-phase motor: one glow list per tone ("next" for the part to look at, "fault" for the concern); the cutaway is `cutaway`.
export default defineModel({
  id: 'motor-3ph',
  camera: CONFIG.CAMERA,
  inside: CONFIG.INSIDE_PARTS,
  build: (THREE, options) => buildScene(THREE, { ...options, config: CONFIG }),
  initialState: createInitialState,
  state: (base, { seeThrough }) => ({ ...base, cutaway: seeThrough }),
  paint(scene, { target, concern }) {
    scene.highlight(target ? [target] : [], 'next');
    scene.highlight(concern ? [concern] : [], 'fault');
  },
  focus: (scene, part) => scene.centerOf(part),
  update: (scene, state, dt, { reduced }) => scene.update(state, dt, { snap: reduced, still: reduced }),
});
