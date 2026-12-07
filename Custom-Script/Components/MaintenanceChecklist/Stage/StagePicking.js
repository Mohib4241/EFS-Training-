/** How close (in pixels) a pointer must be to a part's handle to pick it when it did not hit the part itself. */
export const PICK_RADIUS_PX = 30;

/**
 * What the practice interaction needs from the 3D world (see PracticeInteraction.js):
 *   pickPart({ x, y })       -> partId | null   (pixels relative to the canvas)
 *   pointAt({ x, y }, depth) -> [x, y, z] | null (where the pointer ray meets the plane at that depth)
 */
export function createWorld(THREE, { canvas, rig, scene, raycaster, ndc }) {
  const sizeOf = () => {
    const rect = canvas.getBoundingClientRect();
    return { width: rect.width || rig.size.width, height: rect.height || rig.size.height };
  };
  const aim = (pt, width, height) => raycaster.setFromCamera(ndc.set((pt.x / width) * 2 - 1, -(pt.y / height) * 2 + 1), rig.camera);
  return {
    pickPart(pt) {
      const { width, height } = sizeOf();
      if (!(width > 0) || !(height > 0)) {
        return null;
      }
      aim(pt, width, height);
      rig.scene.updateMatrixWorld(true);
      const hit = raycaster.intersectObjects(scene.pickables, true)[0];
      const direct = hit ? scene.partOf(hit.object) : null;
      if (direct) {
        return direct;
      }
      let best = null;
      let bestPx = PICK_RADIUS_PX;
      [...scene.carry, ...scene.press].forEach((id) => {
        const p = new THREE.Vector3(...scene.anchorNow(id)).project(rig.camera);
        const px = Math.hypot(((p.x + 1) / 2) * width - pt.x, ((1 - p.y) / 2) * height - pt.y);
        if (px < bestPx) {
          best = id;
          bestPx = px;
        }
      });
      return best;
    },
    pointAt(pt, depth) {
      const { width, height } = sizeOf();
      if (!(width > 0) || !(height > 0)) {
        return null;
      }
      aim(pt, width, height);
      const { origin, direction } = raycaster.ray;
      const t = Math.abs(direction.z) < 1e-6 ? -1 : (depth - origin.z) / direction.z;
      return t > 0 ? [origin.x + direction.x * t, origin.y + direction.y * t, depth] : null;
    },
  };
}
