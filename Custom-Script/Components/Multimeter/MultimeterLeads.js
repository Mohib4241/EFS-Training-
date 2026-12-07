import { COLORS, CIRCUIT, COM_X, LEADS, RED_X } from './MultimeterConfig.js';
import { connectionIssue } from './MultimeterModel.js';

const world = (post) => [CIRCUIT.at[0] + CIRCUIT.posts[post], CIRCUIT.postY, CIRCUIT.at[2]];

/** Where each lead ends for this state: resting on the bench, across the resistor, or in place of the link (current). */
export function leadTargets(state) {
  if (!state.connected) {
    return { black: [...LEADS.parked.black], red: [...LEADS.parked.red] };
  }
  const way = state.inputs.function === 'A' ? LEADS.series : LEADS.across;
  return { black: world(way.black), red: world(way.red) };
}

/** A key that changes exactly when the leads must be drawn again. */
export const leadKey = (state) => `${state.inputs.jack}|${state.connected ? state.inputs.function : '-'}`;

/** True when the red lead sits in the wrong jack for the function (the display flags it and the plug is tinted amber). */
export const wrongJack = (state) => connectionIssue({ ...state.inputs, isolated: true }) !== null;

/**
 * The leads of the multimeter: two insulated leads from the sockets to their clips, a dashed guide line along each, and a few dots
 * that travel along the lines while a measurement is on. The leads group is rebuilt when the jack or the connection changes, and
 * the old tubes are freed at once. Dots are made once and reused.
 */
export function createLeads(kit, { tracker, onRebuilt = () => {} }) {
  const { THREE, groups } = kit;
  const g = groups.get('leads');
  let curves = [];
  let lines = [];
  let key = null;
  const dotGeometry = new THREE.SphereGeometry(0.04, 8, 6);
  const dotMaterial = new THREE.MeshBasicMaterial({ color: COLORS.flow });
  tracker.track(dotGeometry);
  tracker.track(dotMaterial);
  const dots = [];
  for (let n = 0; n < LEADS.dots * 2; n += 1) {
    const dot = new THREE.Mesh(dotGeometry, dotMaterial);
    dot.visible = false;
    g.add(dot);
    dots.push({ dot, lead: n % 2, phase: Math.floor(n / 2) / LEADS.dots });
  }

  function clear() {
    [...g.children].filter((child) => !child.userData.keep && !dots.some((entry) => entry.dot === child)).forEach((child) => {
      g.remove(child);
      child.traverse((node) => {
        tracker.release(node.geometry);
        [node.material].flat().forEach((material) => tracker.release(material));
        tracker.release(node);
      });
    });
    for (let index = kit.pickables.length - 1; index >= 0; index -= 1) {
      if (kit.pickables[index].userData.part === 'leads' && !kit.pickables[index].parent) {
        kit.pickables.splice(index, 1);
      }
    }
  }

  function rebuild(state) {
    clear();
    const targets = leadTargets(state);
    const amber = wrongJack(state) && state.connected;
    const colours = { black: COLORS.black, red: amber ? COLORS.amber : COLORS.red };
    const starts = { black: COM_X, red: RED_X[state.inputs.jack] };
    const bends = { black: 0.3, red: -0.1 };
    curves = [];
    lines = [];
    ['black', 'red'].forEach((name) => {
      const x = starts[name];
      const target = targets[name];
      const { curve } = kit.pipe(g, [
        [x, LEADS.socketY, LEADS.socketZ],
        [x - 0.1, 0.16, 0.95],
        [(x + target[0]) / 2 + bends[name], 0.08, 1.3],
        target,
      ], colours[name], LEADS.radius);
      curves.push(curve);
      kit.cyl(g, 0.052, 0.26, colours[name], [target[0], target[1] + 0.08, target[2]], 'y');
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(curve.getPoints(60)),
        new THREE.LineDashedMaterial({
          color: COLORS.flow, dashSize: 0.06, gapSize: 0.05, transparent: true, opacity: 0.9, depthTest: false,
        }),
      );
      line.computeLineDistances();
      line.renderOrder = 3;
      line.visible = false;
      g.add(line);
      lines.push(line);
    });
    tracker.track(g);
    key = leadKey(state);
    onRebuilt(g);
  }

  /** Redraw when the jack or the connection changed. Returns true when it did. */
  function sync(state) {
    if (leadKey(state) === key) {
      return false;
    }
    rebuild(state);
    return true;
  }

  /** Show or hide the guide lines and the travelling dots, and move the dots on. Returns true while dots move. */
  function flow({ guides, travelling, dt, reduced }) {
    lines.forEach((line) => {
      line.visible = guides;
    });
    dots.forEach((entry) => {
      entry.dot.visible = travelling;
      if (travelling) {
        if (!reduced && dt > 0) {
          entry.phase = (entry.phase + dt * 0.18) % 1;
        }
        // Current runs out along the red lead and back along the black one.
        entry.dot.position.copy(curves[entry.lead].getPointAt(entry.lead === 1 ? entry.phase : 1 - entry.phase));
      }
    });
    return travelling && !reduced;
  }

  rebuild({ connected: false, inputs: { jack: 'VΩ', function: 'V', isolated: false } });
  return { sync, flow, rebuild, get curves() { return curves; }, get key() { return key; } };
}
