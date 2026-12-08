import * as CONFIG from '../../../Motor1Phase/Motor1PhaseConfig.js';
import { buildScene } from '../../../Motor1Phase/Motor1PhaseScene.js';
import { createInitialMotor1Phase } from '../../../Motor1Phase/Motor1PhaseState.js';
import { defineModel } from './InspectionModel.js';

// Single-phase motor: the scene has a "next part" glow and its own amber concern marker; the cutaway is the xray switch.
export default defineModel({
  id: 'motor-1ph',
  camera: CONFIG.CAMERA,
  bounds: CONFIG.CAMERA.bounds,
  inside: CONFIG.INSIDE_PARTS,
  build: (THREE, options) => buildScene(THREE, { ...options, config: CONFIG }),
  initialState: createInitialMotor1Phase,
  state: (base, { seeThrough }) => ({ ...base, xray: seeThrough }),
  paint(scene, { target, concern }) {
    scene.highlight({ next: target ? [target] : [] });
    scene.setMarker(concern);
  },
  focus: (scene, part) => scene.focusOf(part),
  update: (scene, state, dt, { reduced }) => scene.update(state, dt, { reduced }),
});
