/** A tiny repeatable texture built from raw pixels (no canvas, no image file), so it also works where there is no browser. */
function pixelTexture(THREE, size, paint, repeat) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const [r, g, b] = paint(x, y);
      data.set([r, g, b, 255], (y * size + x) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(...repeat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * The floor the machine works on: a hard floor of tiles, or a short-pile carpet for the dry tool's soft-floor setting.
 * setMode('hard' | 'soft') swaps the texture and the roughness. The floor is a plain disc under the machine.
 */
export function buildFloor(THREE, tracker) {
  const tiles = tracker.track(pixelTexture(THREE, 64, (x, y) => {
    const edge = x < 2 || y < 2;
    const shade = ((x >> 5) + (y >> 5)) % 2 ? 0 : 6;
    return edge ? [180, 197, 187] : [227 + shade, 233 + shade, 223 + shade];
  }, [8, 6]));
  let seed = 7;
  const carpet = tracker.track(pixelTexture(THREE, 64, (_x, y) => {
    seed = (seed * 16807) % 2147483647;
    const noise = (seed % 41) - 20;
    const row = y % 8 === 0 ? -10 : 0;
    return [104 + noise + row, 116 + noise + row, 138 + noise + row];
  }, [5, 4]));
  const material = tracker.track(new THREE.MeshStandardMaterial({ map: tiles, roughness: 0.82, color: '#ffffff' }));
  const mesh = new THREE.Mesh(tracker.track(new THREE.CircleGeometry(1, 96)), material);
  mesh.name = 'floor';
  mesh.scale.set(2.9, 2.25, 1);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0.4, -0.007, 0.65);
  mesh.receiveShadow = true;
  let mode = 'hard';
  return {
    mesh,
    get mode() {
      return mode;
    },
    setMode(next) {
      if (next !== 'hard' && next !== 'soft') {
        throw new RangeError('Floor mode must be hard or soft');
      }
      mode = next;
      material.map = next === 'soft' ? carpet : tiles;
      material.roughness = next === 'soft' ? 1 : 0.82;
      material.needsUpdate = true;
    },
  };
}
