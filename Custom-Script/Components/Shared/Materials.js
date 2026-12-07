/**
 * Surface finishes for the teaching models. Every function that builds Three.js objects takes the THREE module first
 * (from ThreeLoader), so this file never imports the library itself. These are simple, honest finishes, not photographs.
 * There is no environment image (the page may not load images), so steel is only partly metallic to stay readable.
 */
export const FINISHES = {
  lacquer: { roughness: 0.35, metalness: 0.04, clearcoat: 0.6, clearcoatRoughness: 0.12 },
  glass: {
    roughness: 0.06, metalness: 0, transparent: true, opacity: 0.42, color: '#0b161c', clearcoat: 1, clearcoatRoughness: 0.04, depthWrite: false,
  },
  rubber: { roughness: 0.9, metalness: 0, color: '#15191c' },
  steel: { roughness: 0.4, metalness: 0.55 },
};

/**
 * A soft edge glow (fresnel rim) shared by every material that applies it: one uniform pair, so changing the amount
 * updates all of them at once without recompiling. amount 0 switches it off.
 */
export function createRim(THREE, { color = '#3de0ff', amount = 0 } = {}) {
  const uniforms = { uRimColor: { value: new THREE.Color(color) }, uRimAmount: { value: amount } };
  return {
    uniforms,
    set(next) {
      if (Number.isFinite(next)) {
        uniforms.uRimAmount.value = Math.max(0, next);
      }
    },
    apply(material) {
      material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 uRimColor;uniform float uRimAmount;')
          .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n{float rim=pow(1.0-clamp(dot(normalize(vNormal),normalize(vViewPosition)),0.0,1.0),2.6);gl_FragColor.rgb+=uRimColor*rim*uRimAmount;}');
      };
      material.customProgramCacheKey = () => 'academy-rim';
      return material;
    },
  };
}

/** kind: lacquer | glass | rubber | steel. The colour is the part's own; rubber and glass keep their own dark colour. */
export function finish(THREE, kind, color, { rim = null, ...extra } = {}) {
  if (!Object.hasOwn(FINISHES, kind)) {
    throw new Error(`Unknown finish "${kind}"`);
  }
  const spec = { ...FINISHES[kind] };
  if (color && kind !== 'rubber' && kind !== 'glass') {
    spec.color = color;
  }
  const material = new THREE.MeshPhysicalMaterial({ ...spec, ...extra });
  material.userData.finish = kind;
  material.userData.baseOpacity = material.opacity;
  material.userData.baseTransparent = material.transparent;
  material.userData.baseDepthWrite = material.depthWrite;
  return rim ? rim.apply(material) : material;
}

/** Each mesh gets its own copy of a finish so highlights stay per part. onBeforeCompile is not copied by clone(). */
export function cloneFinish(material, rim = null) {
  const copy = material.clone();
  copy.userData = { ...material.userData };
  return rim ? rim.apply(copy) : copy;
}

/**
 * Cutaway: turn a shell see-through (on) and back (off), remembering each material's own opacity so glass stays glass.
 * Ghosted parts stop casting shadows.
 */
export function ghost(object, on, opacity = 0.09) {
  object.traverse((node) => {
    if (!node.isMesh || !node.material?.isMeshStandardMaterial) {
      return;
    }
    const material = node.material;
    const saved = material.userData;
    if (saved.baseOpacity === undefined) {
      saved.baseOpacity = material.opacity;
      saved.baseTransparent = material.transparent;
      saved.baseDepthWrite = material.depthWrite;
    }
    material.transparent = on || saved.baseTransparent;
    material.opacity = on ? Math.min(saved.baseOpacity, opacity) : saved.baseOpacity;
    material.depthWrite = on ? false : saved.baseDepthWrite;
    node.castShadow = !on;
    material.needsUpdate = true;
  });
}

/**
 * A texture with a line of text, for a sprite or plane label. `aspect` (width / height) is stored in texture.userData
 * so the caller can size the plane. createCanvas can be injected for tests.
 */
export function labelTexture(THREE, text, options = {}) {
  const {
    width = 256, height = 64, font = '600 28px sans-serif', color = '#183f48', background = 'rgba(255,255,255,0.86)',
    createCanvas = () => globalThis.document.createElement('canvas'),
  } = options;
  const canvas = createCanvas();
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D is not available for the label');
  }
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = color;
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(text), width / 2, height / 2, width - 16);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.userData.aspect = width / height;
  return texture;
}
