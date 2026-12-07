import { JACK_FOR, CURVE_POINTS } from './MultimeterConfig.js';

/**
 * The reading maths of the ideal example: a DC source across one resistor, and an ideal meter. Pure functions of the inputs
 * { sourceVoltage (V), loadResistance (ohm), function ('V' | 'A' | 'Ω'), jack ('VΩ' | 'A'), isolated (boolean) }.
 * It is a teaching model: real input impedance, burden voltage, accuracy and circuit safety are outside it.
 */
const UNITS = Object.freeze({ V: 'V', A: 'mA', 'Ω': 'Ω' });

export const unitOf = (fn) => UNITS[fn];

/** The jack the red lead must use for this function. */
export const jackFor = (fn) => JACK_FOR[fn];

/** The reading the meter would give with a correct set-up (ignores the jack check). */
export function idealValue(inputs) {
  const { function: fn, sourceVoltage, loadResistance, isolated } = inputs;
  if (fn === 'V') {
    return isolated ? 0 : sourceVoltage;
  }
  if (fn === 'A') {
    return isolated ? 0 : (1000 * sourceVoltage) / loadResistance;
  }
  return loadResistance;
}

/** Why the meter will not give a reading, or null. A wrong jack is flagged first; resistance needs the source isolated. */
export function connectionIssue(inputs) {
  if (inputs.jack !== jackFor(inputs.function)) {
    return 'The red lead is in the wrong jack for this function. Move it to the right input before measuring.';
  }
  if (inputs.function === 'Ω' && !inputs.isolated) {
    return 'Resistance needs the circuit isolated. The reading is withheld while the source is on.';
  }
  return null;
}

/** Text on the display. */
export function displayText(inputs, running) {
  if (connectionIssue(inputs)) {
    return 'CHECK';
  }
  if (!running) {
    return 'OFF';
  }
  const value = idealValue(inputs);
  return `${value.toFixed(inputs.function === 'A' ? 1 : 0)} ${unitOf(inputs.function)}`;
}

const HOW = Object.freeze({
  V: 'The voltmeter is connected in parallel, across the resistor.',
  A: 'The current path is opened and the meter is put in series, through the A input.',
  'Ω': 'The source is isolated and the meter uses its own ideal resistance test.',
});

/** Everything the page shows about the current set-up. */
export function calculate(inputs) {
  const issue = connectionIssue(inputs);
  const canRun = issue === null;
  const unit = unitOf(inputs.function);
  const value = canRun ? idealValue(inputs) : null;
  const sourceOff = inputs.isolated && inputs.function !== 'Ω';
  const why = sourceOff
    ? 'The source is off, so the ideal DC voltage and current are zero.'
    : `Ohm's law links the assumed ${inputs.sourceVoltage} V source and ${inputs.loadResistance} Ω load.`;
  return {
    canRun,
    issue,
    value,
    unit,
    jackNeeded: jackFor(inputs.function),
    explanation: issue ?? `${HOW[inputs.function]} ${why} Real input impedance, burden voltage, accuracy and circuit safety are outside this example.`,
    readouts: [
      { label: 'Ideal meter reading', value, unit },
      { label: 'Source in the circuit', value: inputs.isolated ? 0 : inputs.sourceVoltage, unit: 'V' },
      { label: 'Assumed load', value: inputs.loadResistance, unit: 'Ω' },
      { label: 'Connection check', value: canRun ? 'Function and jack agree' : 'Needs attention' },
    ],
  };
}

/**
 * The curve for the chart: the reading against the one input it depends on (source voltage for volts, load resistance for current
 * and resistance), with the current set-up marked. `inputSpecs` is the machine's input list, for the ranges.
 */
export function readingCurve(inputs, inputSpecs) {
  const spec = (key) => inputSpecs.find((input) => input.key === key);
  const along = inputs.function === 'V' ? 'sourceVoltage' : 'loadResistance';
  const { min, max } = spec(along);
  const points = Array.from({ length: CURVE_POINTS }, (_unused, index) => {
    const x = min + ((max - min) * index) / (CURVE_POINTS - 1);
    return { x, y: idealValue({ ...inputs, [along]: x, jack: jackFor(inputs.function) }) };
  });
  const issue = connectionIssue(inputs);
  return {
    points,
    along,
    xLabel: along === 'sourceVoltage' ? 'Source voltage (V)' : 'Load resistance (Ω)',
    yLabel: `Reading (${unitOf(inputs.function)})`,
    marker: issue ? null : { x: inputs[along], y: idealValue(inputs), label: 'Now' },
  };
}
