import { COLOURS, DUST, FLOW } from './Junior103Config.js';

/** Floor, virtual dust, airflow dots and the dust stream. All textures are made from raw pixels, so this also builds in Node. */

function tileTexture(THREE) {
  const size = 192;
  const data = new Uint8Array(size * size * 4);
  const cell = size / 6;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const gx = x % cell;
      const gy = y % cell;
      const grout = gx < 1.5 || gy < 1.5 || gx > cell - 1.5 || gy > cell - 1.5;
      const odd = (Math.floor(x / cell) + Math.floor(y / cell)) % 2;
      const at = (y * size + x) * 4;
      const rgb = grout ? [180, 197, 187] : odd ? [227, 233, 223] : [233, 237, 229];
      data.set([...rgb, 255], at);
    }
  }
  return finishTexture(THREE, new THREE.DataTexture(data, size, size, THREE.RGBAFormat));
}

function carpetTexture(THREE) {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  let seed = 7;
  for (let i = 0; i < size * size; i += 1) {
    seed = (seed * 16807) % 2147483647;
    const noise = (seed % 41) - 20;
    const row = Math.floor(i / size) % 6 < 1 ? -10 : 0;
    data.set([104 + noise + row, 116 + noise + row, 138 + noise + row, 255], i * 4);
  }
  const texture = finishTexture(THREE, new THREE.DataTexture(data, size, size, THREE.RGBAFormat));
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(5, 4);
  return texture;
}

function finishTexture(THREE, texture) {
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** Position of the point on the curve (as 0..1 of its length) that is closest to `point`. */
function nearestU(THREE, curve, point) {
  let best = 0;
  let bestDistance = Infinity;
  for (let i = 0; i <= 400; i += 1) {
    const distance = curve.getPointAt(i / 400).distanceToSquared(point);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i / 400;
    }
  }
  return best;
}

export function buildEffects(THREE, root, air, hoseMid) {
  // ---- floor ----
  const tiles = tileTexture(THREE);
  const carpet = carpetTexture(THREE);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(1, 96), new THREE.MeshStandardMaterial({ map: tiles, roughness: 0.82 }));
  floor.name = 'floor';
  floor.scale.set(2.9, 2.25, 1);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0.4, -0.007, 0.65);
  floor.receiveShadow = true;
  root.add(floor);
  let floorKind = 'hard';
  const showFloor = (kind) => {
    if (kind !== floorKind) {
      floorKind = kind;
      floor.material.map = kind === 'soft' ? carpet : tiles;
      floor.material.roughness = kind === 'soft' ? 1 : 0.82;
      floor.material.needsUpdate = true;
    }
  };

  // ---- virtual dust ----
  const dustGeometry = new THREE.DodecahedronGeometry(0.032, 0);
  const paperGeometry = new THREE.BoxGeometry(0.055, 0.008, 0.044);
  const dustMaterial = new THREE.MeshStandardMaterial({ color: COLOURS.dust, roughness: 1 });
  const paperMaterial = new THREE.MeshStandardMaterial({ color: COLOURS.paper, roughness: 1 });
  const markers = Array.from({ length: DUST.count }, (_unused, index) => {
    const marker = new THREE.Mesh(index % 5 === 0 ? paperGeometry : dustGeometry, index % 5 === 0 ? paperMaterial : dustMaterial);
    marker.name = `dust-${index}`;
    marker.rotation.y = index * 0.7;
    marker.scale.setScalar(0.8 + (index % 4) * 0.15);
    root.add(marker);
    return marker;
  });
  const syncDust = (dust) => markers.forEach((marker, index) => {
    const point = dust[index];
    if (point) {
      marker.position.set(point.x, index % 5 === 0 ? 0.012 : 0.025, point.z);
      marker.visible = !point.collected;
    } else {
      marker.visible = false;
    }
  });

  // ---- airflow ----
  const flowGroup = new THREE.Group();
  flowGroup.name = 'airflow';
  root.add(flowGroup);
  const dotGeometry = new THREE.SphereGeometry(0.045, 8, 6);
  const dotMaterial = new THREE.MeshBasicMaterial({ color: COLOURS.flow });
  const dots = Array.from({ length: FLOW.dots }, () => {
    const dot = new THREE.Mesh(dotGeometry, dotMaterial);
    flowGroup.add(dot);
    return dot;
  });
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(air.flow.getPoints(110)),
    new THREE.LineDashedMaterial({ color: 0x119a92, dashSize: 0.06, gapSize: 0.045, transparent: true, opacity: 0.75, depthTest: false }),
  );
  line.computeLineDistances();
  flowGroup.add(line);
  const marker = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.035, 8, 28), new THREE.MeshBasicMaterial({ color: COLOURS.restriction }));
  marker.name = 'restriction';
  marker.position.copy(hoseMid);
  marker.visible = false;
  flowGroup.add(marker);
  const landmarks = {
    hoseEnd: nearestU(THREE, air.flow, new THREE.Vector3(0.5, 1.02, 0.66)),
    filter: nearestU(THREE, air.flow, new THREE.Vector3(0, 1.46, 0)),
  };
  let phase = 0;
  let lastOffset = 0;

  function keeps(condition, u, index) {
    const every = FLOW.keepEvery[condition] ?? 1;
    if (every === 1 || index % every === 0) {
      return true;
    }
    return condition === 'hose' ? u < landmarks.hoseEnd : u < landmarks.filter;
  }

  /** shown: air path visible; running: dots move; reduced: dots stand still. Returns true while something moves. */
  function updateFlow({ shown, running, condition, dt, reduced, offset }) {
    flowGroup.visible = shown;
    if (!shown) {
      return false;
    }
    if (Math.abs(offset - lastOffset) > 1e-5) {
      lastOffset = offset;
      // update in place: a new attribute each frame would leave old GPU buffers behind
      const position = line.geometry.attributes.position;
      air.flow.getPoints(110).forEach((point, index) => position.setXYZ(index, point.x, point.y, point.z));
      position.needsUpdate = true;
    }
    if (running && !reduced) {
      phase = (phase + dt * (FLOW.speed[condition] ?? FLOW.speed.clear)) % 1;
    }
    dots.forEach((dot, index) => {
      const u = (index / dots.length + phase) % 1;
      dot.visible = running && keeps(condition, u, index);
      if (dot.visible) {
        dot.position.copy(air.flow.getPointAt(u));
      }
    });
    marker.visible = condition === 'hose';
    marker.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), air.hoseTangent(0.55));
    return running && !reduced;
  }

  // ---- the dust travelling up the hose ----
  const grainMaterial = new THREE.MeshBasicMaterial({ color: COLOURS.dustStream, depthTest: false, transparent: true });
  const grainGeometry = new THREE.DodecahedronGeometry(0.03, 0);
  const grains = Array.from({ length: 26 }, (_unused, index) => {
    const grain = new THREE.Mesh(grainGeometry, grainMaterial);
    grain.renderOrder = 6;
    grain.visible = false;
    grain.scale.setScalar(0.7 + (index % 3) * 0.25);
    root.add(grain);
    return grain;
  });
  let streamPhase = 0;
  function updateStream(sucking, dt, reduced) {
    if (sucking && !reduced) {
      streamPhase = (streamPhase + dt * 0.55) % 1;
    }
    grains.forEach((grain, index) => {
      grain.visible = sucking;
      if (sucking) {
        grain.position.copy(air.dust.getPointAt((index / grains.length + streamPhase) % 1));
      }
    });
    return sucking && !reduced;
  }

  return { floor, showFloor, syncDust, updateFlow, updateStream, landmarks, markers, textures: [tiles, carpet] };
}
