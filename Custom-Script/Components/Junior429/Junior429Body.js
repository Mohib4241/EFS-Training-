import { COLORS } from './Junior429Config.js';

/**
 * The machine body of the Junior 429: base, wheels, tall recovery tank, motor head (cover, handle, switches, two motors, two fans),
 * retaining clips, and the setup parts that depend on wet or dry (dry filter and bag, wet float guard).
 * The shapes are schematic teaching geometry, not a service drawing. Returns the moving pieces the scene animates.
 */
export function buildBody(THREE, kit, parent) {
  const {
    part, sub, box, cyl, ring, lathe, mesh,
  } = kit;
  const moving = { rockers: [], rotors: [], blades: [] };

  const base = part('base', parent);
  cyl(base, 0.82, 0.78, 0.22, 'dark', [0, 0, 0], [0, 0, 0], 56);
  ring(base, 0.79, 0.04, 'rubber', [0, 0.03, 0]);
  cyl(base, 0.7, 0.74, 0.07, 'edge', [0, 0.15, 0], [0, 0, 0], 56);

  const wheels = part('wheels', parent);
  [[-0.61, 0.45], [0.61, 0.45], [-0.61, -0.45], [0.61, -0.45]].forEach(([x, z]) => {
    box(wheels, [0.09, 0.2, 0.13], 'metal', [x, 0.06, z]);
    cyl(wheels, 0.13, 0.13, 0.1, 'rubber', [x, 0, z], [0, 0, Math.PI / 2], 28);
    cyl(wheels, 0.065, 0.065, 0.105, 'edge', [x, 0, z], [0, 0, Math.PI / 2], 24);
  });

  const tank = part('tank', parent);
  lathe(tank, [[0, 0], [0.65, 0], [0.7, 0.06], [0.72, 1.3], [0.7, 1.45], [0.665, 1.45], [0.665, 0.12], [0, 0.12]], 'dark');
  ring(tank, 0.7, 0.027, 'metal', [0, 1.45, 0]);
  ring(tank, 0.68, 0.022, 'edge', [0, 0.04, 0]);
  mesh(tank, new THREE.CylinderGeometry(0.726, 0.726, 0.26, 56, 1, true), 'cream', [0, 0.8, 0]);
  [0.66, 0.94].forEach((y) => ring(tank, 0.728, 0.012, 'teal', [0, y, 0]));

  const clips = part('clips', parent);
  [-1, 1].forEach((side) => {
    box(clips, [0.085, 0.26, 0.14], 'metal', [side * 0.73, 0, 0], 0.015);
    box(clips, [0.1, 0.04, 0.19], 'edge', [side * 0.75, 0.1, 0], 0.01);
  });

  // dry setup: a rigid cage with a white filter sleeve, and a see-through collection bag with a heap of dust that fills
  const filter = part('filter', parent);
  mesh(filter, new THREE.CylinderGeometry(0.4, 0.4, 0.47, 40, 1, true), 'white', [0, -0.24, 0]);
  mesh(filter, new THREE.CylinderGeometry(0.43, 0.43, 0.4, 40, 1, true), 'cream', [0, -0.26, 0]);
  [0, -0.48].forEach((y) => ring(filter, 0.42, 0.035, 'dark', [0, y, 0]));
  ring(filter, 0.5, 0.035, 'dark', [0, 0, 0]);
  for (let i = 0; i < 8; i += 1) {
    const angle = (i * Math.PI) / 4;
    box(filter, [0.025, 0.47, 0.045], 'dark', [Math.sin(angle) * 0.42, -0.24, Math.cos(angle) * 0.42], 0.005, [0, angle, 0]);
  }
  const collector = part('collector', parent);
  cyl(collector, 0.49, 0.34, 0.68, 'smoked');
  ring(collector, 0.49, 0.028, 'edge', [0, 0.34, 0]);
  const heapMaterial = kit.track(new THREE.MeshStandardMaterial({ color: '#6b4a2c', roughness: 1 }));
  const heap = new THREE.Mesh(kit.track(new THREE.ConeGeometry(0.4, 0.3, 28)), heapMaterial);
  heap.userData.part = 'collector';
  heap.visible = false;
  collector.add(heap);

  // wet setup: a float guard that rises with the liquid
  const float = part('float', parent);
  [0, -0.42].forEach((y) => ring(float, 0.26, 0.025, 'dark', [0, y, 0]));
  for (let i = 0; i < 6; i += 1) {
    const angle = (i * Math.PI) / 3;
    box(float, [0.025, 0.42, 0.025], 'dark', [Math.sin(angle) * 0.26, -0.21, Math.cos(angle) * 0.26], 0.005);
  }
  const floatBody = sub(float, 'float-body');
  cyl(floatBody, 0.18, 0.18, 0.22, 'orange', [0, -0.26, 0]);

  const cover = part('cover', parent);
  cyl(cover, 0.6, 0.77, 0.38, 'dark', [0, 0, 0], [0, 0, 0], 56);
  cyl(cover, 0.57, 0.6, 0.05, 'edge', [0, 0.21, 0], [0, 0, 0], 56);
  ring(cover, 0.745, 0.027, 'edge', [0, -0.16, 0]);
  for (let i = 0; i < 14; i += 1) {
    const angle = (i / 14) * Math.PI * 2;
    box(cover, [0.11, 0.025, 0.025], 'rubber', [Math.sin(angle) * 0.61, 0.08, Math.cos(angle) * 0.61], 0.004, [0, angle, 0]);
  }

  const handle = part('handle', parent);
  [-0.27, 0.27].forEach((x) => box(handle, [0.12, 0.3, 0.13], 'dark', [x, 0, 0]));
  box(handle, [0.65, 0.12, 0.14], 'dark', [0, 0.15, 0]);
  box(handle, [0.45, 0.035, 0.11], 'edge', [0, 0.21, 0], 0.01);

  const switches = part('switch', parent);
  [0, -0.24].forEach((x) => {
    moving.rockers.push(box(switches, [0.19, 0.065, 0.14], 'orange', [x, 0, 0], 0.015));
    box(switches, [0.012, 0.003, 0.05], 'white', [x, 0.035, 0], 0.002);
  });

  // two bypass motors and two fans, side by side, each with a turning rotor
  const motor = part('motor', parent);
  const fan = part('fan', parent);
  [-0.27, 0.27].forEach((x) => {
    cyl(motor, 0.2, 0.2, 0.3, 'metal', [x, 0, 0]);
    cyl(motor, 0.13, 0.15, 0.13, 'dark', [x, 0.2, 0]);
    const rotor = sub(motor, 'rotor');
    rotor.position.set(x, 0, 0);
    cyl(rotor, 0.07, 0.07, 0.36, 'teal');
    for (let i = 0; i < 8; i += 1) {
      const angle = (i * Math.PI) / 4;
      box(rotor, [0.035, 0.22, 0.06], 'orange', [Math.sin(angle) * 0.16, 0, Math.cos(angle) * 0.16], 0.008, [0, angle, 0]);
    }
    moving.rotors.push(rotor);
    cyl(fan, 0.25, 0.25, 0.045, 'metal', [x, 0, 0]);
    const blades = sub(fan, 'blades');
    blades.position.set(x, 0.045, 0);
    for (let i = 0; i < 8; i += 1) {
      const angle = (i * Math.PI) / 4;
      box(blades, [0.06, 0.055, 0.2], 'edge', [Math.sin(angle) * 0.15, 0, Math.cos(angle) * 0.15], 0.012, [0, angle + 0.35, 0]);
    }
    cyl(blades, 0.08, 0.08, 0.08, 'teal');
    moving.blades.push(blades);
  });

  // liquid in the tank follows the tank but stays solid when the shell turns see-through
  const water = new THREE.Mesh(
    kit.track(new THREE.CylinderGeometry(0.62, 0.62, 1, 40)),
    kit.track(new THREE.MeshStandardMaterial({ color: COLORS.water, roughness: 0.15, transparent: true, opacity: 0.78 })),
  );
  water.userData.part = 'tank';
  water.renderOrder = 2;
  water.visible = false;
  parent.add(water);

  return { ...moving, heap, floatBody, water };
}
