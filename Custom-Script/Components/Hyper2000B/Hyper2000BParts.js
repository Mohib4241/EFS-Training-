import { COLORS } from './Hyper2000BConfig.js';

/**
 * The sixteen parts of the HYPER 2000B, built from simple shapes. Each part is one group named by its id in the machine data.
 * The shapes are a teaching drawing of a walk-behind scrubber dryer: they are not a service drawing and carry no dimensions.
 * `kit` comes from Hyper2000BKit.js; `parent` is the group that moves when the machine drives; `machine` is the MachineDto.
 */
export function buildParts(THREE, kit, parent, machine) {
  const { group, box, cyl, ring, pipe, spin, fan, plate } = kit;
  const { steel, dark, white, teal } = COLORS;
  const body$ = machine.color ?? '#344e55';

  const body = group('body', parent);
  box(body, [1.32, 0.23, 2.0], body$, [0, 0, 0], 0.09);
  [-0.52, 0.52].forEach((x) => box(body, [0.12, 0.35, 0.4], steel, [x, 0.08, -0.65]));

  const solution = group('solution', parent);
  box(solution, [1.23, 0.95, 1.53], 'glass', [0, 0, 0], 0.18);
  cyl(solution, 0.13, 0.07, dark, [-0.39, 0.51, 0.28], 'y');
  plate(solution, machine.name, [0, 0.1, 0.79]);

  const recovery = group('recovery', parent);
  box(recovery, [1.24, 0.43, 1.47], COLORS.recoveryTank, [0, 0, 0], 0.15);
  box(recovery, [0.97, 0.055, 1.16], dark, [0, 0.245, 0], 0.12);
  ring(recovery, 0.14, 0.025, steel, [0.35, 0.287, -0.3], 'y');

  const handle = group('handle', parent);
  [-0.52, 0.52].forEach((x) => pipe(handle, [[x, -0.7, 0.25], [x, 0.55, -0.15], [x, 0.69, -0.3]], dark, 0.045));
  pipe(handle, [[-0.52, 0.69, -0.3], [0, 0.69, -0.3], [0.52, 0.69, -0.3]], dark, 0.063);

  const controls = group('controls', parent);
  const face = box(controls, [0.75, 0.22, 0.3], dark, [0, 0, 0], 0.045);
  face.rotation.x = -0.25;
  [-0.22, 0, 0.22].forEach((x) => cyl(controls, 0.054, 0.018, x === 0 ? '#7dba90' : '#e99442', [x, 0.12, 0], 'y'));

  const battery = group('battery', parent);
  [-0.27, 0.27].forEach((x) => {
    box(battery, [0.46, 0.45, 0.62], dark, [x, 0, 0], 0.035);
    box(battery, [0.49, 0.07, 0.65], '#b5c3b5', [x, 0.25, 0]);
    [-0.16, 0.16].forEach((z) => cyl(battery, 0.035, 0.045, z < 0 ? '#b95746' : steel, [x, 0.31, z], 'y'));
  });
  pipe(battery, [[-0.27, 0.33, 0.16], [0, 0.36, 0.1], [0.27, 0.33, -0.16]], '#c4593e', 0.018);

  const brush = group('brush', parent);
  const disc = spin(brush, 'y', 'brush');
  cyl(disc, 0.56, 0.08, COLORS.brushDisc, [0, 0, 0], 'y');
  for (let n = 0; n < 32; n += 1) {
    const angle = (n / 32) * Math.PI * 2;
    box(disc, [0.035, 0.09, 0.035], COLORS.bristle, [Math.sin(angle) * 0.51, -0.075, Math.cos(angle) * 0.51], 0.004);
  }
  cyl(disc, 0.14, 0.13, steel, [0, 0.1, 0], 'y');

  const brushMotor = group('brush-motor', parent);
  cyl(brushMotor, 0.2, 0.38, steel, [0, 0, 0], 'y');
  cyl(brushMotor, 0.23, 0.07, dark, [0, 0.22, 0], 'y');

  const solutionFilter = group('solution-filter', parent);
  cyl(solutionFilter, 0.085, 0.19, '#b6d6cc', [0, 0, 0], 'y');
  ring(solutionFilter, 0.08, 0.015, dark, [0, 0.1, 0], 'y');
  pipe(solutionFilter, [[0, 0.1, 0], [0, 0.22, -0.1]], '#55a9c2', 0.025);

  const valve = group('valve', parent);
  box(valve, [0.14, 0.17, 0.16], teal);
  pipe(valve, [[0, 0.1, -0.1], [0, -0.12, 0.1], [0.33, -0.12, 0.25]], '#59b8ce', 0.025);

  const squeegee = group('squeegee', parent);
  pipe(squeegee, [[-0.92, 0, 0.16], [0, 0, 0], [0.92, 0, 0.16]], steel, 0.055);
  [0, 0.08].forEach((z) => pipe(squeegee, [[-0.94, -0.065, 0.16 + z], [0, -0.065, z], [0.94, -0.065, 0.16 + z]], '#263a40', 0.025));
  [-0.6, 0.6].forEach((x) => cyl(squeegee, 0.075, 0.07, dark, [x, 0.02, 0.13], 'x'));

  const hose = group('recovery-hose', parent);
  pipe(hose, [[0, 0.22, -1.25], [0.55, 0.45, -1.15], [0.61, 1.21, -0.9], [0.38, 1.78, -0.45]], dark, 0.065);

  const vacuum = group('vacuum', parent);
  cyl(vacuum, 0.18, 0.32, steel, [0, 0, 0], 'y');
  fan(vacuum, [0, 0.17, 0], 0.24, 'suction');

  const filter = group('filter', parent);
  kit.mesh(filter, new THREE.CylinderGeometry(0.19, 0.19, 0.28, 32, 1, true), white, [0, 0, 0]);
  [-0.14, 0.14].forEach((y) => ring(filter, 0.2, 0.025, dark, [0, y, 0], 'y'));
  for (let n = 0; n < 8; n += 1) {
    const angle = (n * Math.PI) / 4;
    box(filter, [0.022, 0.3, 0.025], dark, [Math.sin(angle) * 0.2, 0, Math.cos(angle) * 0.2], 0.003);
  }

  const drain = group('drain', parent);
  pipe(drain, [[-0.55, 1.51, -0.6], [-0.69, 1.1, -0.98], [-0.68, 0.63, -1.05]], dark, 0.042);
  cyl(drain, 0.06, 0.07, '#e59148', [-0.68, 0.6, -1.05], 'y');

  const wheels = group('wheels', parent);
  [-0.7, 0.7].forEach((x) => {
    cyl(wheels, 0.25, 0.12, dark, [x, 0, 0], 'x');
    cyl(wheels, 0.12, 0.13, steel, [x, 0, 0], 'x');
  });
  [-0.45, 0.45].forEach((x) => cyl(wheels, 0.1, 0.08, dark, [x, -0.12, 0.93], 'x'));
}
