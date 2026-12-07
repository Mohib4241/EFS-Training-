import { HOSE_POINTS, PLUG } from './Junior429Config.js';

const CABLE_RADIUS = 0.025;
const HOSE_RADIUS = 0.088;
const HOSE_SEGMENTS = 120;
const RIBS = 64;

/** Copy the positions and normals of a freshly built tube into the tube already in the scene (no new GPU buffers). */
function refill(target, fresh) {
  target.attributes.position.array.set(fresh.attributes.position.array);
  target.attributes.position.needsUpdate = true;
  target.attributes.normal.array.set(fresh.attributes.normal.array);
  target.attributes.normal.needsUpdate = true;
  fresh.dispose();
}

/**
 * The air-path accessories and the supply: hose inlet, flexible hose with ribs, extension tube, the two floor tools (wide wet squeegee
 * and the dry combination tool), power cable and plug, and the wall socket. The hose end and the cable follow what they connect to.
 */
export function buildTools(THREE, kit, parent) {
  const {
    part, sub, box, cyl, ring, mesh, tube,
  } = kit;

  const inlet = part('inlet', parent);
  const mouth = sub(inlet, 'mouth');
  mouth.rotation.y = Math.PI / 4;
  cyl(mouth, 0.13, 0.13, 0.23, 'dark', [0, 0, 0], [Math.PI / 2, 0, 0]);
  ring(mouth, 0.125, 0.018, 'metal', [0, 0, 0.13], [0, 0, 0]);

  const hose = part('hose', parent);
  const hoseCurve = new THREE.CatmullRomCurve3(HOSE_POINTS.map((p) => new THREE.Vector3(...p)));
  const hoseMesh = mesh(hose, new THREE.TubeGeometry(hoseCurve, HOSE_SEGMENTS, HOSE_RADIUS, 9, false), 'rubber');
  hoseMesh.frustumCulled = false;
  const ribs = new THREE.InstancedMesh(kit.track(new THREE.TorusGeometry(0.093, 0.013, 5, 14)), kit.materialFor('hose', 'edge'), RIBS);
  ribs.userData.part = 'hose';
  ribs.frustumCulled = false;
  ribs.castShadow = true;
  hose.add(ribs);
  const helper = new THREE.Object3D();
  const along = new THREE.Vector3(0, 0, 1);
  function placeRibs() {
    for (let i = 0; i < RIBS; i += 1) {
      const t = i / (RIBS - 1);
      helper.position.copy(hoseCurve.getPointAt(t));
      helper.quaternion.setFromUnitVectors(along, hoseCurve.getTangentAt(t).normalize());
      helper.updateMatrix();
      ribs.setMatrixAt(i, helper.matrix);
    }
    ribs.instanceMatrix.needsUpdate = true;
  }
  placeRibs();
  let hoseOffset = 0;
  /** The hose end rides on the floor tool: move it by the tool's sweep (scene units along z). Returns true when it changed. */
  function moveHose(offset) {
    if (Math.abs(offset - hoseOffset) < 1e-5) {
      return false;
    }
    hoseOffset = offset;
    hoseCurve.points[HOSE_POINTS.length - 1].z = HOSE_POINTS[HOSE_POINTS.length - 1][2] + offset;
    hoseCurve.updateArcLengths();
    refill(hoseMesh.geometry, new THREE.TubeGeometry(hoseCurve, HOSE_SEGMENTS, HOSE_RADIUS, 9, false));
    placeRibs();
    return true;
  }

  const wand = part('wand', parent);
  box(wand, [0.13, 0.22, 0.13], 'dark', [0, 0, 0], 0.04);
  tube(wand, [[0, 0, 0], [-0.08, -0.2, 0.12], [-0.13, -0.68, 0.43], [-0.14, -0.9, 0.61]], 0.035, 'metal', 22);

  const tool = part('tool', parent);
  const dryTool = sub(tool, 'dry-tool');
  box(dryTool, [0.65, 0.15, 0.28], 'dark', [0, 0, 0], 0.055);
  box(dryTool, [0.65, 0.02, 0.3], 'edge', [0, -0.07, 0], 0.008);
  cyl(dryTool, 0.07, 0.07, 0.13, 'dark', [0, 0.1, -0.05], [0.45, 0, 0], 24);
  const floorRocker = box(dryTool, [0.18, 0.035, 0.14], 'orange', [0.17, 0.1, 0], 0.008);
  const brushStrip = sub(dryTool, 'brush-strip');
  for (let n = 0; n < 24; n += 1) {
    box(brushStrip, [0.014, 0.065, 0.025], 'rubber', [(n - 11.5) * 0.025, -0.07, 0.12], 0.002);
  }
  const wetTool = sub(tool, 'wet-tool');
  box(wetTool, [1.02, 0.12, 0.2], 'dark', [0, 0, 0], 0.025);
  [-0.11, 0.11].forEach((z) => box(wetTool, [1.03, 0.085, 0.014], 'rubber', [0, -0.075, z], 0.003));
  cyl(wetTool, 0.075, 0.075, 0.16, 'dark', [0, 0.1, 0], [0.45, 0, 0], 24);
  [-0.41, 0, 0.41].forEach((x) => cyl(wetTool, 0.018, 0.018, 0.008, 'metal', [x, 0.065, 0], [0, 0, 0], 12));

  // power: the cable runs from the back of the motor head to the plug; the plug travels into the wall socket
  const cable = part('cable', parent);
  const cableCurve = new THREE.CatmullRomCurve3([[0, 1.93, -0.63], [-0.7, 0.08, -0.6], [-1.6, 0.04, 0.65], [-2, 0.2, 0.5]].map((p) => new THREE.Vector3(...p)));
  // a cable lying on the ground rests ON it: sample the curve and hold it at its own radius above the floor
  const grounded = () => new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(cableCurve.getPoints(90).map((p) => new THREE.Vector3(p.x, Math.max(p.y, CABLE_RADIUS + 0.012), p.z)), false, 'centripetal'), 72, CABLE_RADIUS, 8, false,
  );
  const wire = mesh(cable, grounded(), 'orange');
  wire.frustumCulled = false;
  const plug = part('plug', parent);
  box(plug, [0.18, 0.2, 0.1], 'dark', [0, 0, 0], 0.025);
  [[0, 0.06], [-0.045, -0.025], [0.045, -0.025]].forEach(([x, y]) => box(plug, [0.018, 0.035, 0.075], 'metal', [x, y, -0.075], 0.002));
  const away = new THREE.Vector3(...PLUG.away);
  const socketAt = new THREE.Vector3(...PLUG.socket);
  /** Place the plug (0 = lying on the floor, 1 = in the socket) and re-draw the cable between the motor head and the plug. */
  function movePlug(amount, coverY) {
    plug.position.lerpVectors(away, socketAt, amount);
    plug.userData.base.copy(plug.position);
    cableCurve.points[0].set(PLUG.cableStart[0], coverY + PLUG.cableStart[1], PLUG.cableStart[2]);
    cableCurve.points[3].copy(plug.position).add(new THREE.Vector3(0, -0.09, 0.02));
    refill(wire.geometry, grounded());
  }

  // the wall and its socket are scenery (not parts of the machine)
  const scenery = new THREE.Group();
  scenery.name = 'scenery';
  const solid = (geometry, color, position) => {
    const item = new THREE.Mesh(kit.track(geometry), kit.track(new THREE.MeshStandardMaterial({ color, roughness: 0.7 })));
    item.position.set(...position);
    item.castShadow = true;
    item.receiveShadow = true;
    scenery.add(item);
    return item;
  };
  solid(new THREE.BoxGeometry(0.8, 1.18, 0.16), '#d1dcd7', [-2.15, 0.57, -0.61]);
  solid(new THREE.BoxGeometry(0.44, 0.48, 0.07), '#f1f4f8', PLUG.socketBody);
  solid(new THREE.BoxGeometry(0.075, 0.12, 0.016), '#f67a25', [-2.02, 0.88, -0.436]);
  [[0, 0.06], [-0.045, -0.025], [0.045, -0.025]].forEach(([x, y]) => solid(new THREE.BoxGeometry(0.021, 0.035, 0.008), '#15191c', [PLUG.socketBody[0] + x, PLUG.socketBody[1] + y, -0.441]));
  parent.add(scenery);

  return {
    moveHose, movePlug, scenery, hoseCurve, plug, dryTool, wetTool, floorRocker, brushStrip,
  };
}
