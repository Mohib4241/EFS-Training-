import { createHandRig, handMaterial } from './HandRig.js';
import { placeAtContact } from './HandPlacement.js';

/**
 * The two animated hands of the lesson. They only ever show a step: they carry a part, press a clip, point at something. They are
 * drawn last with a fresh depth buffer, so the machine never hides them (they are in the same scene and the same render call:
 * an invisible marker clears the depth just before them).
 *
 *   createStageHands(THREE, { parent, tracker }) -> { group, rigs, apply(handStates), hide(), visible }
 *   handStates is the `hands` list of DemoSampler.sampleDemo: [{ side, target: [x, y, z], pose: [[name, weight], ...], visible }]
 */
const HAND_ORDER = 100;
const CLEAR_ORDER = 90;
const MIN_WEIGHT = 1e-4;

export function createStageHands(THREE, { parent, tracker }) {
  const group = new THREE.Group();
  group.name = 'stage-hands';
  const material = handMaterial(THREE);
  const rigs = { left: createHandRig(THREE, 'left', material), right: createHandRig(THREE, 'right', material) };
  Object.values(rigs).forEach((rig) => {
    rig.mesh.renderOrder = HAND_ORDER;
    rig.object.visible = false;
    group.add(rig.object);
  });
  // An invisible, zero-size marker drawn after the scene and before the hands. It only clears the depth buffer.
  const marker = new THREE.Mesh(
    new THREE.PlaneGeometry(0.001, 0.001),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }),
  );
  marker.renderOrder = CLEAR_ORDER;
  marker.frustumCulled = false;
  marker.visible = false;
  marker.onBeforeRender = (renderer) => renderer.clearDepth?.();
  group.add(marker);
  parent.add(group);
  tracker.track(group);
  Object.values(rigs).forEach((rig) => tracker.track(rig.mesh.skeleton));

  const hide = () => {
    Object.values(rigs).forEach((rig) => {
      rig.object.visible = false;
    });
    marker.visible = false;
  };

  return {
    group,
    rigs,
    hide,
    get visible() {
      return Object.entries(rigs).filter(([, rig]) => rig.object.visible).map(([side]) => side);
    },
    apply(handStates) {
      let any = false;
      (handStates ?? []).forEach((state) => {
        const rig = rigs[state.side];
        if (!rig) {
          return;
        }
        if (!state.visible) {
          rig.object.visible = false;
          return;
        }
        const strong = state.pose.filter(([, weight]) => weight > MIN_WEIGHT);
        placeAtContact(rig, { blend: strong.length > 0 ? strong : [state.pose[0]], target: state.target });
        rig.object.visible = true;
        any = true;
      });
      marker.visible = any;
    },
  };
}
