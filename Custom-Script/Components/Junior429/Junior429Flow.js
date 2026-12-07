import { AIR_PATH, COLORS, LOAD_PATH, MARKERS } from './Junior429Config.js';

const DOTS = 28;
const GRAINS = 26;
const LINE_POINTS = 110;
/** Path points that move with the floor tool (the first three: the tool, the foot of the tube and the top of the tube). */
const FOLLOW = [0, 1, 2];
const SEPARATED_FROM = 9;   // from this path point on, the air has left the liquid (wet) or the bag (dry)

const curveOf = (THREE, points) => new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));

/**
 * What moves through the machine: the air path (teal dots and a dashed line), the liquid or dust the suction carries from the floor
 * tool to the tank or bag, and the virtual pickup markers on the floor. Wet mode shows the liquid path to the tank and the separated
 * air going on to the suction head; dry mode shows the dust path to the bag and the air passing the dry filter.
 */
export function buildFlow(THREE, kit, parent) {
  const group = new THREE.Group();
  group.name = 'flow';
  parent.add(group);
  const curves = {
    air: { wet: curveOf(THREE, AIR_PATH.wet), dry: curveOf(THREE, AIR_PATH.dry) },
    load: { wet: curveOf(THREE, LOAD_PATH.wet), dry: curveOf(THREE, LOAD_PATH.dry) },
  };
  let mode = 'wet';
  let offset = 0;
  const own = (item) => kit.track(item);

  const dummy = new THREE.Object3D();
  const instanced = (geometry, material, count) => {
    const item = new THREE.InstancedMesh(own(geometry), own(material), count);
    item.frustumCulled = false;
    group.add(item);
    return item;
  };
  const dots = instanced(new THREE.SphereGeometry(0.033, 8, 6), new THREE.MeshBasicMaterial({ color: COLORS.flowAir }), DOTS);
  const grains = instanced(new THREE.DodecahedronGeometry(0.03, 0), new THREE.MeshBasicMaterial({ color: COLORS.dust, depthTest: false, transparent: true }), GRAINS);
  grains.renderOrder = 6;

  const lineMaterial = (color, opacity) => own(new THREE.LineDashedMaterial({
    color, dashSize: 0.06, gapSize: 0.045, transparent: true, opacity, depthTest: false,
  }));
  const airLine = new THREE.Line(own(new THREE.BufferGeometry()), lineMaterial(COLORS.flowAir, 0.8));
  const loadLine = new THREE.Line(own(new THREE.BufferGeometry()), lineMaterial(COLORS.water, 0.85));
  [airLine, loadLine].forEach((line) => {
    line.frustumCulled = false;
    line.renderOrder = 4;
    group.add(line);
  });

  // every redraw writes the same number of points, so the line's buffer never has to grow
  const sample = (curve, from = 0) => Array.from({ length: LINE_POINTS + 1 }, (_unused, i) => curve.getPoint(from + ((1 - from) * i) / LINE_POINTS));

  function redrawLines() {
    // wet: the blue liquid line runs the whole way and the teal line shows only the separated air; dry: one teal line
    const from = mode === 'wet' ? SEPARATED_FROM / (AIR_PATH.wet.length - 1) : 0;
    airLine.geometry.setFromPoints(sample(curves.air[mode], from));
    airLine.computeLineDistances();
    loadLine.geometry.setFromPoints(sample(curves.load[mode]));
    loadLine.computeLineDistances();
    grains.material.color.set(mode === 'wet' ? COLORS.water : COLORS.dust);
  }

  /** Switch between the wet and the dry paths. */
  function setMode(next) {
    mode = next;
    redrawLines();
  }

  /** The tool end of every path rides on the floor tool as it sweeps. Returns true if the paths moved. */
  function follow(next) {
    if (Math.abs(next - offset) < 1e-5) {
      return false;
    }
    offset = next;
    ['air', 'load'].forEach((kind) => ['wet', 'dry'].forEach((which) => {
      const source = kind === 'air' ? AIR_PATH[which] : LOAD_PATH[which];
      FOLLOW.forEach((index) => {
        curves[kind][which].points[index].z = source[index][2] + next;
      });
      curves[kind][which].updateArcLengths();
    }));
    redrawLines();
    return true;
  }

  /** Spread the dots and grains along their paths. phase.air and phase.load (0..1) move them on. */
  function place(phase, { dotsOn, grainsOn }) {
    dots.visible = dotsOn;
    grains.visible = grainsOn;
    if (dotsOn) {
      const air = curves.air[mode];
      for (let i = 0; i < DOTS; i += 1) {
        dummy.position.copy(air.getPointAt(((i / DOTS) + phase.air) % 1));
        dummy.updateMatrix();
        dots.setMatrixAt(i, dummy.matrix);
      }
      dots.instanceMatrix.needsUpdate = true;
    }
    if (grainsOn) {
      const load = curves.load[mode];
      for (let i = 0; i < GRAINS; i += 1) {
        dummy.position.copy(load.getPointAt(((i / GRAINS) + phase.load) % 1));
        dummy.scale.setScalar(0.7 + (i % 3) * 0.25);
        dummy.updateMatrix();
        grains.setMatrixAt(i, dummy.matrix);
      }
      dummy.scale.setScalar(1);
      grains.instanceMatrix.needsUpdate = true;
    }
  }

  /** The dashed path lines (the wet liquid line shows only in wet mode). */
  function showLines(on) {
    airLine.visible = on;
    loadLine.visible = on && mode === 'wet';
  }

  // ---- the virtual markers on the floor ----
  const markerMaterial = own(new THREE.MeshStandardMaterial({ color: COLORS.dust, roughness: 1 }));
  const markerMesh = new THREE.InstancedMesh(own(new THREE.DodecahedronGeometry(0.032, 0)), markerMaterial, MARKERS.count);
  markerMesh.frustumCulled = false;
  group.add(markerMesh);
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  /** Show the markers: dust bits when dry, flat liquid patches when wet. Collected ones disappear. */
  function showMarkers(markers, pickupMode) {
    const wet = pickupMode === 'wet';
    markerMaterial.color.set(wet ? '#55b7c5' : '#8c6845');
    markerMaterial.roughness = wet ? 0.15 : 1;
    markers.forEach((marker, index) => {
      if (marker.collected) {
        markerMesh.setMatrixAt(index, hidden);
        return;
      }
      const size = 0.8 + (index % 4) * 0.15;
      dummy.position.set(marker.x, wet ? 0.006 : 0.025, marker.z);
      dummy.rotation.set(0, index * 0.7, 0);
      dummy.scale.set(wet ? 2 : size, wet ? 0.18 : size, wet ? 2 : size);
      dummy.updateMatrix();
      markerMesh.setMatrixAt(index, dummy.matrix);
    });
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    markerMesh.instanceMatrix.needsUpdate = true;
  }

  setMode('wet');
  return {
    group, curves, setMode, follow, place, showLines, showMarkers, markerMesh, dots, grains, airLine, loadLine,
  };
}
