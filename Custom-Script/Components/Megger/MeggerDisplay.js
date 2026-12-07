import { DISPLAY } from './MeggerConfig.js';

/**
 * The tester's screen. A 2D canvas is drawn with the reading and used as a texture on a flat plane. Where there is no 2D
 * canvas (tests, an old device) the plane is a plain pale panel and draw() does nothing, so the rest of the model still works.
 *
 *   createDisplay(THREE, { colors, createCanvas? }) -> { mesh, texture|null, draw({main, sub, mode}) }
 */
export function createDisplay(THREE, { colors, createCanvas } = {}) {
  const make = createCanvas ?? (typeof document === 'undefined' ? null : () => document.createElement('canvas'));
  let canvas = null;
  let context = null;
  try {
    canvas = make ? make() : null;
    if (canvas) {
      canvas.width = DISPLAY.width;
      canvas.height = DISPLAY.height;
      context = canvas.getContext('2d');
    }
  } catch {
    context = null;
  }
  let texture = null;
  let material;
  if (context) {
    texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    material = new THREE.MeshBasicMaterial({ map: texture });
  } else {
    material = new THREE.MeshBasicMaterial({ color: colors.lcd });
  }
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.03, 0.49), material);
  mesh.name = 'lcd';
  let last = '';

  function draw(reading) {
    const key = `${reading.main}|${reading.sub}|${reading.mode}`;
    if (!context || key === last) {
      return false;
    }
    last = key;
    const { width, height } = DISPLAY;
    context.fillStyle = colors.lcd;
    context.fillRect(0, 0, width, height);
    context.fillStyle = reading.mode === 'discharging' ? '#8a5a12' : colors.lcdInk;
    context.textBaseline = 'alphabetic';
    context.textAlign = 'right';
    context.font = 'bold 104px monospace';
    context.fillText(reading.main, width - 28, 130);
    context.textAlign = 'left';
    context.font = 'bold 34px monospace';
    context.fillText(reading.sub, 28, 192);
    context.font = 'bold 26px monospace';
    context.fillText(reading.mode === 'idle' ? 'INSULATION' : reading.mode === 'testing' ? 'TESTING' : 'RESIDUAL', 28, 52);
    texture.needsUpdate = true;
    return true;
  }

  return { mesh, texture, draw };
}
