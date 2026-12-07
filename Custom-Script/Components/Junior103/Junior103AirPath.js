import { TOOL } from './Junior103Config.js';

/**
 * The air path: hose inlet, flexible hose (a tube along a curve with ribs), extension tube and the combination floor tool.
 * The hose end follows the tool, so the whole path is rebuilt when the tool moves along the floor.
 * Also builds the two curves the air and the dust travel along.
 */
const HOSE_POINTS = [[0.5, 1.02, 0.66], [0.93, 1.02, 0.9], [1.4, 0.55, 0.65], [1.93, 0.45, -0.02], [2.0, 1.4, -0.25], [1.66, 1.6, 0.15], [1.42, 1.15, 0.75]];
const FLOW_POINTS = [[1.29, 0.16, 1.53], [1.3, 0.5, 1.14], [1.42, 1.15, 0.75], [1.66, 1.6, 0.15], [2, 1.4, -0.25], [1.93, 0.45, -0.02], [1.4, 0.55, 0.65], [0.5, 1.02, 0.66], [0, 0.95, 0.2], [0, 1.46, 0], [0, 1.85, 0], [0, 2.0, -0.5]];
const DUST_POINTS = [[1.29, 0.04, 1.53], [1.29, 0.16, 1.53], [1.3, 0.5, 1.14], [1.42, 1.15, 0.75], [1.66, 1.6, 0.15], [2, 1.4, -0.25], [1.93, 0.45, -0.02], [1.4, 0.55, 0.65], [0.5, 1.02, 0.66], [0.22, 0.92, 0.38], [0, 0.74, 0.1], [0, 0.64, 0]];
// Which curve points move with the tool along z: [index, resting z]
const FLOW_MOVING = [[0, 1.53], [1, 1.14], [2, 0.75]];
const DUST_MOVING = [[0, 1.53], [1, 1.53], [2, 1.14], [3, 0.75]];

export function buildAirPath(kit) {
  const { THREE, base: m, part, box, cyl, mesh, tube } = kit;
  const { dark, edge, metal, orange, rubber } = m;

  const inlet = part('inlet', [0.49, 1.02, 0.5], [0.17, 0.2, 0.18]);
  cyl(inlet, 0.13, 0.13, 0.23, dark, [0, 0, 0], [Math.PI / 2, 0, -Math.PI / 4]);
  kit.ring(inlet, 0.125, 0.018, metal, [0, 0, 0.13], [0, 0, 0]);

  const hose = part('hose', [0, 0, 0], [0.67, 0.32, 0]);
  const hoseTube = tube(hose, HOSE_POINTS, 0.088, rubber, 120);
  const hosePath = hoseTube.curve;
  hoseTube.mesh.frustumCulled = false;
  const ribGeometry = new THREE.TorusGeometry(0.093, 0.013, 5, 14);
  const forward = new THREE.Vector3(0, 0, 1);
  const ribs = [];
  const RIBS = 96;
  for (let i = 0; i < RIBS; i += 1) {
    const rib = mesh(hose, ribGeometry, edge);
    rib.frustumCulled = false;
    ribs.push(rib);
  }
  const placeRibs = () => ribs.forEach((rib, index) => {
    rib.position.copy(hosePath.getPointAt(index / (RIBS - 1)));
    rib.quaternion.setFromUnitVectors(forward, hosePath.getTangentAt(index / (RIBS - 1)).normalize());
  });
  placeRibs();

  const wand = part('wand', [1.42, 1.12, 0.8], [1, 0.32, 0.1]);
  box(wand, [0.13, 0.22, 0.13], dark, [0, 0, 0], 0.04);
  tube(wand, [[0, 0, 0], [-0.08, -0.2, 0.12], [-0.13, -0.68, 0.43], [-0.14, -0.9, 0.61]], 0.035, metal, 22);

  const tool = part('tool', [TOOL.restX, 0.11, TOOL.restZ], [TOOL.restX, 0, 0.25]);
  box(tool, [0.65, 0.15, 0.28], dark, [0, 0, 0], 0.055);
  box(tool, [0.65, 0.02, 0.3], edge, [0, -0.07, 0], 0.008);
  cyl(tool, 0.07, 0.07, 0.13, dark, [0, 0.1, -0.05], [0.45, 0, 0]);
  const rocker = box(tool, [0.18, 0.035, 0.14], orange, [0.17, 0.1, 0], 0.008);
  rocker.userData.floorSwitch = true;   // a click on the orange rocker changes the floor setting
  const bristles = new THREE.Group();
  bristles.userData.part = 'tool';
  tool.add(bristles);
  for (let n = 0; n < 24; n += 1) {
    box(bristles, [0.014, 0.065, 0.025], rubber, [(n - 11.5) * 0.025, -0.07, 0.12], 0.002);
  }

  const flow = new THREE.CatmullRomCurve3(FLOW_POINTS.map((p) => new THREE.Vector3(...p)));
  const dust = new THREE.CatmullRomCurve3(DUST_POINTS.map((p) => new THREE.Vector3(...p)));
  let lastOffset = 0;

  /** Move the tool end of the hose, the air and the dust curves along the floor by `dz` (scene units). */
  function setToolOffset(dz) {
    if (!Number.isFinite(dz) || Math.abs(dz - lastOffset) < 1e-5) {
      return false;
    }
    lastOffset = dz;
    hosePath.points[6].z = 0.75 + dz;
    hosePath.updateArcLengths();
    const shape = new THREE.TubeGeometry(hosePath, 120, 0.088, 9, false);
    const attributes = hoseTube.mesh.geometry.attributes;
    attributes.position.copy(shape.attributes.position);
    attributes.position.needsUpdate = true;
    attributes.normal.copy(shape.attributes.normal);
    attributes.normal.needsUpdate = true;
    shape.dispose();
    FLOW_MOVING.forEach(([i, z]) => { flow.points[i].z = z + dz; });
    DUST_MOVING.forEach(([i, z]) => { dust.points[i].z = z + dz; });
    flow.updateArcLengths();
    dust.updateArcLengths();
    placeRibs();
    return true;
  }
  return {
    rocker, bristles, flow, dust, setToolOffset, hoseTube,
    hosePoint: (t) => hosePath.getPointAt(t),
    hoseTangent: (t) => hosePath.getTangentAt(t).normalize(),
  };
}
