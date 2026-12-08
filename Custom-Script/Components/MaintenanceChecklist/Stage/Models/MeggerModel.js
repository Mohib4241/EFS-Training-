import * as CONFIG from '../../../Megger/MeggerConfig.js';
import { buildScene } from '../../../Megger/MeggerScene.js';
import { createInitialMegger } from '../../../Megger/MeggerState.js';
import { defineModel } from './InspectionModel.js';

// Insulation tester: the same calls as the single-phase motor (a "next part" glow, an amber marker, the xray switch).
export default defineModel({
  id: 'megger',
  camera: CONFIG.CAMERA,
  bounds: CONFIG.CAMERA.bounds,
  inside: CONFIG.INSIDE_PARTS,
  build: (THREE, options) => buildScene(THREE, { ...options, config: CONFIG }),
  initialState: createInitialMegger,
  state: (base, { seeThrough }) => ({ ...base, xray: seeThrough }),
  paint(scene, { target, concern }) {
    scene.highlight({ next: target ? [target] : [] });
    scene.setMarker(concern);
  },
  focus: (scene, part) => scene.focusOf(part),
  update: (scene, state, dt, { reduced }) => scene.update(state, dt, { reduced }),
});
