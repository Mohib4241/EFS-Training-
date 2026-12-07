import { COLORS, MOTION, UNIT_COUNT } from './HvacCascadeConfig.js';

const DOTS_PER_PATH = 8;
const LINK_COLOUR = { on: COLORS.linkOn, idle: COLORS.linkIdle, away: COLORS.linkAway };

/**
 * The moving water in the cascade, and the controller's request links.
 *
 *   water: a dashed line (shown with "Show water paths") and a few dots along each path. The dots move only while the cascade runs, the
 *          flow is proved and the machine is assembled: one path per requested unit, one to the heating circuit, one back.
 *   links: a thin line from the controller to each heat pump. Teal for a unit that is requested, amber for one that is unavailable,
 *          grey otherwise. Drawn while the virtual supply is connected.
 */
export function createFlow(THREE, { root, curves }) {
  const paths = [];
  const dots = [];

  function addPath(curve, color, role, unit = null) {
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(curve.getPoints(80)),
      new THREE.LineDashedMaterial({
        color, dashSize: 0.07, gapSize: 0.05, transparent: true, opacity: 0.85, depthTest: false,
      }),
    );
    line.computeLineDistances();
    line.visible = false;
    line.renderOrder = 3;
    root.add(line);
    paths.push(line);
    for (let n = 0; n < DOTS_PER_PATH; n += 1) {
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), new THREE.MeshBasicMaterial({ color }));
      dot.visible = false;
      root.add(dot);
      dots.push({
        dot, curve, role, unit, phase: n / DOTS_PER_PATH,
      });
    }
  }

  curves.supply.forEach((curve, unit) => addPath(curve, COLORS.flowSupply, 'supply', unit));
  addPath(curves.load, COLORS.flowLoad, 'load');
  addPath(curves.back, COLORS.flowReturn, 'back');

  const linkGeometry = new THREE.BufferGeometry();
  linkGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(UNIT_COUNT * 6), 3));
  linkGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(UNIT_COUNT * 6), 3));
  const links = new THREE.LineSegments(linkGeometry, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false }));
  links.frustumCulled = false;
  links.renderOrder = 4;
  links.visible = false;
  root.add(links);
  const colour = new THREE.Color();

  /**
   * Move the dots and show or hide the lines.
   * `flowing` is true while water really moves (running, flow proved, assembled). `speed` scales the dots with the heat served (0 to 1).
   * Returns true while the dots still move.
   */
  function updateWater({
    showPaths, flowing, requested, delivered, speed, step, reduced,
  }) {
    paths.forEach((line) => {
      line.visible = Boolean(showPaths);
    });
    let moving = false;
    dots.forEach((entry) => {
      const live = flowing && (entry.role === 'supply' ? requested.includes(entry.unit) : delivered > 0);
      entry.dot.visible = live;
      if (live) {
        if (!reduced && step > 0) {
          entry.phase = (entry.phase + step * MOTION.flowSpeed * (0.5 + speed)) % 1;
          moving = true;
        }
        entry.dot.position.copy(entry.curve.getPointAt(entry.phase));
      }
    });
    return moving;
  }

  /**
   * Draw the request links between points. `from` is the controller centre, `centres` the three heat pump centres (world space),
   * `kinds` is 'on' | 'idle' | 'away' for each unit.
   */
  function updateLinks({
    show, from, centres, kinds,
  }) {
    links.visible = Boolean(show);
    if (!show) {
      return;
    }
    const position = linkGeometry.attributes.position.array;
    const color = linkGeometry.attributes.color.array;
    centres.forEach((centre, index) => {
      position.set([from.x, from.y, from.z, centre.x, centre.y, centre.z], index * 6);
      colour.set(LINK_COLOUR[kinds[index]] ?? LINK_COLOUR.idle);
      color.set([colour.r, colour.g, colour.b, colour.r, colour.g, colour.b], index * 6);
    });
    linkGeometry.attributes.position.needsUpdate = true;
    linkGeometry.attributes.color.needsUpdate = true;
  }

  return {
    paths, dots, links, updateWater, updateLinks,
  };
}
