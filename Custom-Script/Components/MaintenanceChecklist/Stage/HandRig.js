/**
 * The animated hand: a skinned mesh built from code (no model file). It is a teaching hand that shows a maintenance step.
 *
 * Hand-local space: the wrist is the origin, +y runs along the fingers, +x toward the thumb and +z out of the palm (a right hand).
 * A left hand uses a mirrored rig (z negated), so no mirrored scale is ever needed. Poses are 21 landmarks (63 numbers).
 * This file never imports Three.js: every function that builds objects takes the THREE module first.
 */
export const REST = Object.freeze([
  [0, 0, 0],
  [0.026, 0.018, 0.004], [0.047, 0.047, 0.01], [0.061, 0.075, 0.014], [0.07, 0.099, 0.016],
  [0.036, 0.094, 0], [0.039, 0.137, 0], [0.04, 0.163, 0], [0.04, 0.185, 0],
  [0.012, 0.1, 0], [0.013, 0.147, 0], [0.013, 0.176, 0], [0.013, 0.2, 0],
  [-0.012, 0.095, 0], [-0.013, 0.138, 0], [-0.013, 0.165, 0], [-0.013, 0.187, 0],
  [-0.036, 0.088, 0], [-0.038, 0.121, 0], [-0.038, 0.142, 0], [-0.038, 0.16, 0],
]);
export const FINGER_NAMES = Object.freeze(['thumb', 'index', 'middle', 'ring', 'pinky']);
export const CHAINS = Object.freeze({
  thumb: [1, 2, 3, 4], index: [5, 6, 7, 8], middle: [9, 10, 11, 12], ring: [13, 14, 15, 16], pinky: [17, 18, 19, 20],
});

/** One bone per phalanx: the joint sits at landmark `a` and points at landmark `b`. Bone 0 is the wrist. */
export const BONES = [{ name: 'wrist', a: 0, b: 9, parent: -1 }];
FINGER_NAMES.forEach((finger) => {
  CHAINS[finger].slice(0, 3).forEach((a, i) => {
    BONES.push({ name: `${finger}${i + 1}`, a, b: CHAINS[finger][i + 1], parent: i === 0 ? 0 : BONES.length - 1, finger });
  });
});
Object.freeze(BONES);

const RADII = {
  thumb: [0.0112, 0.0078], index: [0.0098, 0.0072], middle: [0.0102, 0.0074], ring: [0.0094, 0.0068], pinky: [0.0084, 0.006],
};
const COLORS = { skin: '#d8a486', skinTip: '#d99a82', nail: '#f1d3c8', sleeve: '#1c4a52', cuff: '#e9efec' };
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
const clamp01 = (t) => Math.min(1, Math.max(0, t));
const boneOfJoint = new Map(BONES.map((bone, i) => [bone.a, i]));
const SEGMENTS = 3;

/** Rings of vertices around a polyline, skinned across joints with smooth blends so fingers bend without creasing. */
function buildGeometry(THREE, sign) {
  const pos = [];
  const col = [];
  const skinIndex = [];
  const skinWeight = [];
  const index = [];
  const skin = new THREE.Color(COLORS.skin);
  const skinTip = new THREE.Color(COLORS.skinTip);
  const nail = new THREE.Color(COLORS.nail);
  const sleeve = new THREE.Color(COLORS.sleeve);
  const cuff = new THREE.Color(COLORS.cuff);
  const rest = REST.map(([x, y, z]) => new THREE.Vector3(x, y, z * sign));
  const tmp = new THREE.Vector3();

  const push = (p, color, bones, alpha = 1) => {
    pos.push(p.x, p.y, p.z);
    col.push(color.r, color.g, color.b, alpha);
    const four = [...bones].sort((a, b) => b[1] - a[1]).slice(0, 4);
    while (four.length < 4) {
      four.push([0, 0]);
    }
    const total = four.reduce((sum, bone) => sum + bone[1], 0) || 1;
    four.forEach(([bone, weight]) => {
      skinIndex.push(bone);
      skinWeight.push(weight / total);
    });
    return pos.length / 3 - 1;
  };

  /** Tube through ring centres with radii (rx across, rz through). Rings run in +y so the winding faces outward. */
  function tube(rings, colorOf, radial = 12, { capStart = false, capEnd = false } = {}) {
    const base = pos.length / 3;
    rings.forEach((ring) => {
      for (let k = 0; k < radial; k += 1) {
        const t = (k / radial) * Math.PI * 2;
        tmp.set(ring.c.x + Math.cos(t) * ring.rx, ring.c.y, ring.c.z + Math.sin(t) * ring.rz * sign);
        push(tmp, colorOf(ring, t), ring.w, ring.alpha);
      }
    });
    for (let i = 0; i < rings.length - 1; i += 1) {
      for (let k = 0; k < radial; k += 1) {
        const a = base + i * radial + k;
        const b = base + i * radial + ((k + 1) % radial);
        const c = a + radial;
        const d = b + radial;
        if (sign > 0) {
          index.push(a, c, b, b, c, d);
        } else {
          index.push(a, b, c, b, d, c);
        }
      }
    }
    const cap = (ring, first, outward) => {
      const middle = push(tmp.set(ring.c.x, ring.c.y, ring.c.z), colorOf(ring, 0), ring.w, ring.alpha);
      for (let k = 0; k < radial; k += 1) {
        const a = base + first + k;
        const b = base + first + ((k + 1) % radial);
        if ((sign > 0) === outward) {
          index.push(middle, b, a);
        } else {
          index.push(middle, a, b);
        }
      }
    };
    if (capEnd) {
      cap(rings[rings.length - 1], (rings.length - 1) * radial, true);
    }
    if (capStart) {
      cap(rings[0], 0, false);
    }
  }

  FINGER_NAMES.forEach((finger) => {
    const chain = CHAINS[finger];
    const joints = chain.map((i) => rest[i]);
    const [rBase, rTip] = RADII[finger];
    const bonesOf = [0, 1, 2].map((i) => boneOfJoint.get(chain[i]));
    const rings = [];
    // Start inside the palm so the first knuckle ring blends from the wrist bone into the proximal phalanx.
    const dir0 = joints[1].clone().sub(joints[0]).normalize();
    rings.push({ c: joints[0].clone().addScaledVector(dir0, -0.016), rx: rBase * 1.08, rz: rBase * 0.95, w: [[0, 1]], part: 'palm', u: 0 });
    const total = joints[0].distanceTo(joints[3]);
    let length = 0;
    for (let s = 0; s < SEGMENTS; s += 1) {
      for (let k = 0; k < 3; k += 1) {
        const t = k / 3;
        const c = joints[s].clone().lerp(joints[s + 1], t);
        const u = (length + joints[s].distanceTo(c)) / total;
        const blendIn = s > 0 ? smooth(clamp01(t / 0.45)) : 1;
        const blendOut = s < 2 && t > 0.55 ? smooth(clamp01((t - 0.55) / 0.45)) : 0;
        const w = [];
        if (s === 0) {
          const fromPalm = smooth(clamp01((u * total + 0.016) / (0.016 * 2.2)));
          w.push([0, 1 - fromPalm], [bonesOf[0], fromPalm * (1 - blendOut)]);
          if (blendOut > 0) {
            w.push([bonesOf[1], blendOut]);
          }
        } else {
          const prev = 1 - blendIn;
          w.push([bonesOf[s - 1], prev * 0.5], [bonesOf[s], blendIn * (1 - blendOut) + prev * 0.5]);
          if (blendOut > 0) {
            w.push([bonesOf[s + 1], blendOut]);
          }
        }
        const knuckle = 1 + 0.1 * Math.exp(-((t * 6) ** 2)) * (s > 0 ? 1 : 0.6);
        const r = lerp(rBase, rTip, u ** 0.85) * knuckle;
        rings.push({ c, rx: r, rz: r * 0.88, w, part: 'finger', u });
      }
      length += joints[s].distanceTo(joints[s + 1]);
    }
    // A rounded fingertip.
    const dirEnd = joints[3].clone().sub(joints[2]).normalize();
    for (let k = 0; k < 4; k += 1) {
      const a = (k / 3) * (Math.PI / 2);
      const r = rTip * Math.cos(a);
      rings.push({
        c: joints[3].clone().addScaledVector(dirEnd, rTip * Math.sin(a) * 0.9), rx: Math.max(r, 0.0004), rz: Math.max(r * 0.88, 0.0004), w: [[bonesOf[2], 1]], part: 'tip', u: 1,
      });
    }
    tube(rings, (ring, angle) => {
      const tipness = ring.part === 'tip' ? 1 : clamp01((ring.u - 0.82) / 0.18);
      const back = Math.sin(angle) * sign < -0.55;
      const base = skin.clone().lerp(skinTip, tipness * 0.7);
      return back && ring.u > 0.78 ? nail.clone().lerp(base, 0.12) : base;
    });
  });

  // Palm: lofted ring sections from the wrist to the knuckles.
  const palmRings = [[0, 0.031, 0.0175], [0.022, 0.037, 0.0165], [0.05, 0.0425, 0.0155], [0.078, 0.0455, 0.0148], [0.097, 0.0455, 0.0138]]
    .map(([y, rx, rz]) => ({ c: new THREE.Vector3(y > 0.05 ? 0 : 0.002, y, 0), rx, rz, w: [[0, 1]] }));
  tube(palmRings, () => skin, 16, { capEnd: true });

  // Thenar pad: the bulge at the thumb base, so the thumb does not sprout from a flat palm.
  const thenar = [];
  for (let i = 0; i < 6; i += 1) {
    const t = i / 5;
    const r = Math.sin(t * Math.PI) * 0.016;
    thenar.push({
      c: new THREE.Vector3(lerp(0.024, 0.04, t), lerp(0.012, 0.062, t), 0.011 * sign),
      rx: Math.max(r, 0.0005), rz: Math.max(r * 0.85, 0.0005), w: [[0, 0.6], [boneOfJoint.get(1), 0.4]],
    });
  }
  tube(thenar, () => skin, 10, { capStart: true, capEnd: true });

  // Forearm and a short cuffed sleeve that fades to nothing, so the hand reads as reaching in from below the frame.
  const spans = [[-0.34, 0.04, 0.036, 0], [-0.27, 0.039, 0.035, 0.28], [-0.2, 0.038, 0.034, 0.62], [-0.14, 0.037, 0.033, 0.9], [-0.09, 0.036, 0.032, 1],
    [-0.0535, 0.0355, 0.0315, 1], [-0.053, 0.0335, 0.0285, 1], [-0.0265, 0.0325, 0.0255, 1], [-0.026, 0.0322, 0.025, 1], [0, 0.031, 0.0175, 1]];
  const arm = spans.map(([y, rx, rz, alpha]) => ({ c: new THREE.Vector3(0, y, 0), rx, rz, w: [[0, 1]], alpha }));
  tube(arm, (ring) => (ring.c.y > -0.0262 ? skin : ring.c.y > -0.0532 ? cuff : sleeve), 16, { capStart: true });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  geometry.boundingSphere.radius = 0.45;
  return geometry;
}

export const handMaterial = (THREE) => new THREE.MeshStandardMaterial({
  vertexColors: true, transparent: true, roughness: 0.62, metalness: 0,
});

/**
 * createHandRig(THREE, 'left' | 'right', material)
 * -> { object, mesh, geometry, chirality, bones, restLength, pose(landmarks), place(position, quaternion, scale), jointPosition(index, out) }
 * pose() takes 63 numbers in the RIGHT-hand convention; the left rig mirrors them itself, so callers never branch on the side.
 * place() takes a position [x, y, z], a quaternion [x, y, z, w] and a size factor.
 */
export function createHandRig(THREE, chirality = 'right', material = handMaterial(THREE)) {
  const sign = chirality === 'left' ? -1 : 1;
  const geometry = buildGeometry(THREE, sign);
  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const target = new THREE.Vector3();
  const mat = new THREE.Matrix4();
  const qa = new THREE.Quaternion();
  const qb = new THREE.Quaternion();
  const qc = new THREE.Quaternion();
  const axisX = new THREE.Vector3(1, 0, 0);
  const axisZ = new THREE.Vector3(0, 0, 1);

  /** Orientation whose +y is `dir` and whose roll keeps +x as close to the across-palm axis as possible. */
  const basisQuaternion = (dir, out) => {
    va.copy(axisX).addScaledVector(dir, -axisX.dot(dir));
    if (va.lengthSq() < 0.05) {
      va.copy(axisZ).addScaledVector(dir, -axisZ.dot(dir));
    }
    va.normalize();
    vb.crossVectors(va, dir);
    mat.makeBasis(va, dir, vb);
    return out.setFromRotationMatrix(mat);
  };

  const restDir = BONES.map((bone) => new THREE.Vector3(REST[bone.b][0] - REST[bone.a][0], REST[bone.b][1] - REST[bone.a][1], (REST[bone.b][2] - REST[bone.a][2]) * sign).normalize());
  const restQuat = restDir.map((dir) => basisQuaternion(dir, new THREE.Quaternion()).clone());
  const bones = BONES.map((bone) => {
    const b = new THREE.Bone();
    b.name = bone.name;
    return b;
  });
  const worldRest = REST.map(([x, y, z]) => new THREE.Vector3(x, y, z * sign));
  BONES.forEach((bone, i) => {
    if (bone.parent >= 0) {
      bones[bone.parent].add(bones[i]);
      bones[i].position.copy(worldRest[bone.a]).sub(worldRest[BONES[bone.parent].a]);
    }
  });
  const skeleton = new THREE.Skeleton(bones);
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.add(bones[0]);
  mesh.updateMatrixWorld(true);
  mesh.bind(skeleton);
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  const root = new THREE.Group();
  root.add(mesh);
  const world = BONES.map(() => new THREE.Quaternion());

  return {
    object: root,
    mesh,
    geometry,
    chirality,
    bones,
    restLength: Math.hypot(...REST[9]),
    pose(landmarks) {
      for (let i = 1; i < BONES.length; i += 1) {
        const bone = BONES[i];
        target.set(
          landmarks[bone.b * 3] - landmarks[bone.a * 3],
          landmarks[bone.b * 3 + 1] - landmarks[bone.a * 3 + 1],
          (landmarks[bone.b * 3 + 2] - landmarks[bone.a * 3 + 2]) * sign,
        );
        if (target.lengthSq() >= 1e-10) {
          target.normalize();
          basisQuaternion(target, qa);
          qb.copy(restQuat[i]).invert();
          world[i].copy(qa).multiply(qb);
          if (bone.parent > 0) {
            qc.copy(world[bone.parent]).invert();
            bones[i].quaternion.copy(qc).multiply(world[i]);
          } else {
            bones[i].quaternion.copy(world[i]);
          }
        }
      }
    },
    place(position, quaternion, scale = 1) {
      root.position.set(position[0], position[1], position[2]);
      root.quaternion.set(quaternion[0], quaternion[1], quaternion[2], quaternion[3]);
      root.scale.setScalar(scale);
    },
    /** World position of a landmark under the current pose (joints are bone origins; tips extend the last phalanx). */
    jointPosition(landmark, out = new THREE.Vector3()) {
      root.updateMatrixWorld(true);
      const owner = BONES.findIndex((bone) => bone.a === landmark);
      if (owner >= 0) {
        return bones[owner].getWorldPosition(out);
      }
      const last = BONES.findIndex((bone) => bone.b === landmark);
      bones[last].getWorldPosition(out);
      const length = Math.hypot(...REST[landmark].map((value, k) => value - REST[BONES[last].a][k]));
      bones[last].getWorldQuaternion(qc);
      root.getWorldScale(va);
      return out.addScaledVector(vb.copy(restDir[last]).applyQuaternion(qc), length * va.x);
    },
  };
}
