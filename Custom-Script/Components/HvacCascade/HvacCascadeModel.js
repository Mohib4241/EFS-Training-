import {
  CHART, RUN_HOURS, STAGE_KW, STRATEGIES, UNIT_COUNT, WATER_CP,
} from './HvacCascadeConfig.js';

/**
 * The teaching maths of the cascade, pure and free of DOM and 3D code.
 *   Nrequested = ceil(Qdemand / 40 kW), limited to the available units, and none at all without proved flow.
 *   Qdelivered = min(Qdemand, Nrequested x 40 kW)      Qunmet = Qdemand - Qdelivered      m = Qdelivered / (cp dT)
 * Units are numbered 0 to 2 here (unit 1 is index 0). No proprietary sequence, timer, hysteresis or minimum on/off time is predicted.
 */

/** The available units in the order the controller requests them. `unavailable` is 0 (all available) or a unit number 1 to 3. */
export function requestOrder({ strategy, unavailable }) {
  if (!STRATEGIES.includes(strategy)) {
    throw new RangeError('strategy must be "fixed" or "hours"');
  }
  if (!Number.isInteger(unavailable) || unavailable < 0 || unavailable > UNIT_COUNT) {
    throw new RangeError('unavailable must be 0, 1, 2 or 3');
  }
  const available = Array.from({ length: UNIT_COUNT }, (_unused, n) => n).filter((n) => n + 1 !== unavailable);
  if (strategy === 'hours') {
    available.sort((a, b) => RUN_HOURS[a] - RUN_HOURS[b] || a - b);
  }
  return available;
}

const fixed = (value, digits) => value.toFixed(digits);

/** Everything the page shows for one set of inputs. Throws RangeError for inputs that are not usable. */
export function calculate({
  demand, deltaT, strategy, unavailable, flowProved,
}) {
  if (!Number.isFinite(demand) || demand < 0) {
    throw new RangeError('demand must be a number of kW, zero or more');
  }
  if (!Number.isFinite(deltaT) || deltaT <= 0) {
    throw new RangeError('deltaT must be above 0');
  }
  if (typeof flowProved !== 'boolean') {
    throw new RangeError('flowProved must be true or false');
  }
  const available = requestOrder({ strategy, unavailable });
  const wanted = Math.ceil(demand / STAGE_KW);
  const requested = flowProved ? available.slice(0, wanted) : [];
  const capacity = requested.length * STAGE_KW;
  const delivered = Math.min(demand, capacity);
  const unmet = demand - delivered;
  const massFlow = delivered / (WATER_CP * deltaT);
  const order = requested.map((n) => n + 1).join(' → ');

  let explanation;
  if (!flowProved) {
    explanation = 'Flow proof is absent. The teaching controller inhibits every heat-source request, so no stage can run and the whole demand is unmet. Never bypass a real flow interlock.';
  } else {
    const sequence = strategy === 'hours'
      ? 'Example run-hours are 120, 70 and 95 h, so the least-used available unit leads.'
      : 'The available units follow a fixed numerical order.';
    const outcome = unmet > 0
      ? `${fixed(unmet, 0)} kW stays unmet: changing the order cannot create capacity.`
      : `The enabled stages share the duty and serve ${fixed(delivered, 0)} kW.`;
    explanation = `${fixed(demand, 0)} kW demand asks for ${requested.length} available stage${requested.length === 1 ? '' : 's'}${order ? `, in the order ${order}` : ''}. ${sequence} ${outcome} The water flow assumes a ${fixed(deltaT, 1)} K difference; it does not select a pump.`;
  }

  return {
    requested,
    available,
    wanted,
    capacity,
    delivered,
    unmet,
    massFlow,
    modulation: capacity > 0 ? delivered / capacity : 0,
    canRun: flowProved,
    order,
    display: `${requested.length} / ${UNIT_COUNT}`,
    explanation,
    readouts: [
      { label: 'Requested stages', value: requested.length, unit: `of ${UNIT_COUNT}` },
      { label: 'Request order', value: order === '' ? null : order },
      { label: 'Heat served', value: delivered, unit: 'kW' },
      { label: 'Unmet demand', value: unmet, unit: 'kW' },
      { label: 'Water mass flow', value: massFlow, unit: 'kg/s', note: 'Thermal balance, not a pump selection' },
      { label: 'Stage utilisation', value: capacity > 0 ? (delivered / capacity) * 100 : 0, unit: '%' },
    ],
  };
}

/** Heat served and demand over the whole demand axis, for the chart, with the other inputs held as they are. */
export function servedCurve(inputs, { step = CHART.step, max = CHART.max } = {}) {
  const served = [];
  const demand = [];
  for (let kw = 0; kw <= max; kw += step) {
    served.push({ x: kw, y: Number(calculate({ ...inputs, demand: kw }).delivered.toFixed(3)) });
    demand.push({ x: kw, y: kw });
  }
  return [{ name: 'Heat served', points: served }, { name: 'Demand', points: demand }];
}
