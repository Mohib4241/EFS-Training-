/** The machine body: base, wheels, tank, collector, filter, cover, handle, switch, motor, fan and clips. Positions are scene units. */

/** A woven look from raw pixels (no canvas), so it also builds in Node. */
function fabricTexture(THREE) {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const thread = x % 4 === 0 || y % 4 === 0;
      const at = (y * size + x) * 4;
      data[at] = thread ? 105 : 172;
      data[at + 1] = thread ? 156 : 209;
      data[at + 2] = thread ? 167 : 216;
      data[at + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(5, 2);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** @returns {{rocker, rotor, blades, cloth, bagHeap}} the pieces the scene moves or recolours while running */
export function buildBody(kit) {
  const { THREE, base: m, part, box, cyl, ring, mesh } = kit;
  const { dark, edge, metal, orange, rubber, cream, smoked, teal, white } = m;

  const baseGroup = part('base', [0, 0.22, 0], [0, 0, 0]);
  cyl(baseGroup, 0.82, 0.78, 0.22, dark);
  ring(baseGroup, 0.79, 0.04, rubber, [0, 0.03, 0]);
  cyl(baseGroup, 0.7, 0.74, 0.07, edge, [0, 0.15, 0]);

  const wheels = part('wheels', [0, 0.13, 0], [0, -0.01, 0]);
  [[-0.61, 0.45], [0.61, 0.45], [-0.61, -0.45], [0.61, -0.45]].forEach(([x, z]) => {
    box(wheels, [0.09, 0.2, 0.13], metal, [x, 0.06, z]);
    cyl(wheels, 0.13, 0.13, 0.1, rubber, [x, 0, z], [0, 0, Math.PI / 2], 28);
    cyl(wheels, 0.065, 0.065, 0.105, edge, [x, 0, z], [0, 0, Math.PI / 2], 24);
  });

  const tank = part('tank', [0, 0.36, 0], [0, 0.26, 0]);
  const profile = [[0, 0], [0.65, 0], [0.7, 0.06], [0.72, 0.95], [0.7, 1.08], [0.665, 1.08], [0.665, 0.12], [0, 0.12]].map(([r, y]) => new THREE.Vector2(r, y));
  mesh(tank, new THREE.LatheGeometry(profile, 64), dark);
  ring(tank, 0.7, 0.027, metal, [0, 1.08, 0]);
  ring(tank, 0.68, 0.022, edge, [0, 0.04, 0]);
  // a plain colour band (no lettering) where a supplier label would be
  mesh(tank, new THREE.CylinderGeometry(0.724, 0.724, 0.25, 64, 1, true), cream, [0, 0.56, 0]);
  ring(tank, 0.726, 0.012, teal, [0, 0.69, 0]);
  ring(tank, 0.726, 0.012, teal, [0, 0.43, 0]);

  const collector = part('collector', [0, 0.92, 0], [0, 0.72, 0]);
  cyl(collector, 0.49, 0.34, 0.68, smoked);
  ring(collector, 0.49, 0.028, edge, [0, 0.34, 0]);
  const bagHeap = mesh(collector, new THREE.ConeGeometry(0.4, 0.3, 28), kit.base.matte, [0, -0.24, 0]);
  bagHeap.material.color.set('#6b4a2c');
  bagHeap.visible = false;

  const filter = part('filter', [0, 1.39, 0], [0, 1.08, 0]);
  const cloth = mesh(filter, new THREE.LatheGeometry([[0.28, -0.5], [0.4, -0.43], [0.49, -0.2], [0.55, 0]].map(([r, y]) => new THREE.Vector2(r, y)), 48), kit.base.white);
  cloth.material.map = fabricTexture(THREE);
  cloth.material.side = THREE.DoubleSide;
  cloth.material.clearcoat = 0;
  cloth.material.roughness = 0.95;
  cloth.material.color.set('#ffffff');
  mesh(filter, new THREE.CylinderGeometry(0.28, 0.28, 0.015, 40), kit.base.white, [0, -0.5, 0]);
  ring(filter, 0.55, 0.035, dark);

  const cover = part('cover', [0, 1.63, 0], [0, 1.92, 0]);
  cyl(cover, 0.6, 0.77, 0.38, dark);
  cyl(cover, 0.57, 0.6, 0.05, edge, [0, 0.21, 0]);
  ring(cover, 0.745, 0.027, edge, [0, -0.16, 0]);
  for (let i = 0; i < 14; i += 1) {
    const a = (i / 14) * Math.PI * 2;
    box(cover, [0.11, 0.025, 0.025], rubber, [Math.sin(a) * 0.61, 0.08, Math.cos(a) * 0.61], 0.004, [0, a, 0]);
  }

  const handle = part('handle', [0, 2.01, 0], [0, 2.2, 0]);
  box(handle, [0.12, 0.3, 0.13], dark, [-0.27, 0, 0]);
  box(handle, [0.12, 0.3, 0.13], dark, [0.27, 0, 0]);
  box(handle, [0.65, 0.12, 0.14], dark, [0, 0.15, 0]);
  box(handle, [0.45, 0.035, 0.11], edge, [0, 0.21, 0], 0.01);

  const switchGroup = part('switch', [0.36, 1.83, 0.35], [0.7, 1.88, 0.25]);
  const rocker = box(switchGroup, [0.19, 0.065, 0.14], orange, [0, 0, 0], 0.015);
  box(switchGroup, [0.012, 0.003, 0.05], white, [0, 0.035, 0], 0.002);

  const motor = part('motor', [0, 1.63, 0], [0, 1.58, 0]);
  cyl(motor, 0.245, 0.245, 0.33, metal);
  cyl(motor, 0.16, 0.18, 0.15, dark, [0, 0.23, 0]);
  const rotor = new THREE.Group();
  rotor.userData.part = 'motor';
  motor.add(rotor);
  cyl(rotor, 0.08, 0.08, 0.42, teal);
  for (let i = 0; i < 10; i += 1) {
    const a = (i * Math.PI) / 5;
    box(rotor, [0.035, 0.26, 0.065], orange, [Math.sin(a) * 0.215, 0, Math.cos(a) * 0.215], 0.008, [0, a, 0]);
  }

  const fan = part('fan', [0, 1.48, 0], [0, 1.28, 0]);
  cyl(fan, 0.37, 0.37, 0.045, metal);
  const blades = new THREE.Group();
  blades.userData.part = 'fan';
  fan.add(blades);
  for (let i = 0; i < 10; i += 1) {
    const a = (i * Math.PI) / 5;
    box(blades, [0.065, 0.06, 0.27], edge, [Math.sin(a) * 0.2, 0.045, Math.cos(a) * 0.2], 0.012, [0, a + 0.35, 0]);
  }
  cyl(blades, 0.09, 0.09, 0.09, teal, [0, 0.05, 0]);

  const clips = part('clips', [0, 1.43, 0], [0, 0.15, 0]);
  [-1, 1].forEach((s) => {
    box(clips, [0.085, 0.26, 0.14], metal, [s * 0.73, 0, 0], 0.015);
    box(clips, [0.1, 0.04, 0.19], edge, [s * 0.75, 0.1, 0], 0.01);
  });
  return { rocker, rotor, blades, cloth, bagHeap };
}
