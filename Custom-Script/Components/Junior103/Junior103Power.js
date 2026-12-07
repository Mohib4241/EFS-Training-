/**
 * Power: the cable, the plug, and the wall socket (the socket and wall are scenery, not parts).
 * The plug glides from the floor into the socket and the cable follows it. The cable's other end stays on the motor head,
 * so it rises with the cover when the machine opens.
 */
const CABLE_RADIUS = 0.025;
const PLUG_OUT = [-2, 0.12, 0.5];
const PLUG_IN = [-2.15, 0.76, -0.33];

export function buildPower(kit) {
  const { THREE, base: m, part, box, mesh, root } = kit;
  const { dark, metal, orange, rubber, white, matte } = m;

  const cable = part('cable', [0, 0, 0], [0, 0, 0]);
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 1.56, -0.63), new THREE.Vector3(-0.7, 0.08, -0.6), new THREE.Vector3(-1.6, 0.04, 0.65), new THREE.Vector3(-2.0, 0.2, 0.5)]);
  // The curve can dip under the floor where it turns from the steep drop to the flat run: sample it and hold it at the cable's radius
  // above the floor, so a cable lying on the ground rests ON it.
  const grounded = () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curve.getPoints(90).map((p) => new THREE.Vector3(p.x, Math.max(p.y, CABLE_RADIUS + 0.012), p.z)), false, 'centripetal'), 72, CABLE_RADIUS, 8, false);
  const wire = mesh(cable, grounded(), orange);
  wire.frustumCulled = false;

  const plug = part('plug', PLUG_OUT, [0, 0, 0]);
  box(plug, [0.18, 0.2, 0.1], dark, [0, 0, 0], 0.025);
  [[0, 0.06], [-0.045, -0.025], [0.045, -0.025]].forEach(([x, y]) => box(plug, [0.018, 0.035, 0.075], metal, [x, y, -0.075], 0.002));

  // scenery: wall plate with a socket
  const socket = new THREE.Group();
  socket.name = 'socket';
  socket.position.set(-2.15, 0.76, -0.48);
  root.add(socket);
  box(socket, [0.44, 0.48, 0.07], white, [0, 0, 0], 0.025);
  box(socket, [0.075, 0.12, 0.016], orange, [0.13, 0.12, 0.044], 0.008);
  [[0, 0.06], [-0.045, -0.025], [0.045, -0.025]].forEach(([x, y]) => box(socket, [0.021, 0.035, 0.008], rubber, [x, y, 0.041], 0.002));
  const wall = new THREE.Group();
  wall.name = 'wall';
  root.add(wall);
  box(wall, [0.8, 1.18, 0.16], matte, [-2.15, 0.57, -0.61], 0.07);

  let lastPlug = -1;
  let lastCoverY = Number.NaN;
  /**
   * @param {number} plugged 0 (on the floor) .. 1 (in the socket)
   * @param {number} coverY  height of the motor head, where the cable starts
   */
  function update(plugged, coverY) {
    plug.position.set(
      THREE.MathUtils.lerp(PLUG_OUT[0], PLUG_IN[0], plugged),
      THREE.MathUtils.lerp(PLUG_OUT[1], PLUG_IN[1], plugged),
      THREE.MathUtils.lerp(PLUG_OUT[2], PLUG_IN[2], plugged),
    );
    if (Math.abs(lastPlug - plugged) < 1e-5 && Math.abs(lastCoverY - coverY) < 1e-5) {
      return;
    }
    lastPlug = plugged;
    lastCoverY = coverY;
    curve.points[0].set(0, coverY - 0.07, -0.63);
    curve.points[3].copy(plug.position).add(new THREE.Vector3(0, -0.09, 0.02));
    const next = grounded();
    const attributes = wire.geometry.attributes;
    attributes.position.copy(next.attributes.position);
    attributes.position.needsUpdate = true;
    attributes.normal.copy(next.attributes.normal);
    attributes.normal.needsUpdate = true;
    next.dispose();
  }
  return { cable, plug, update };
}
