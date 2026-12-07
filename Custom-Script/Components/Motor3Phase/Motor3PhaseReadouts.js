import { calculateMotor, statusOf } from './Motor3PhaseState.js';

/** What the experiment shows for the current state: the result list, the explanation and the chart. */
export function readoutsFor(state) {
  const calc = calculateMotor(state.inputs);
  const ok = calc.canRun;
  return [
    { label: 'State', value: statusOf(state) },
    { label: 'Synchronous field speed', value: calc.synchronous, unit: 'rpm', note: 'ns = 120 f / p' },
    { label: 'Selected steady rotor speed', value: ok ? calc.speed : null, unit: 'rpm', note: ok ? '' : 'No steady result: inhibited' },
    { label: 'Slip speed', value: calc.slipSpeed, unit: 'rpm', note: 'Field speed minus rotor speed' },
    { label: 'Rotor current frequency', value: ok ? calc.rotorFrequency : null, unit: 'Hz', note: 'fr = s f' },
    { label: 'Rotor copper loss', value: ok ? calc.copper : null, unit: 'W', note: 's x air-gap power' },
    { label: 'Converted mechanical power', value: ok ? calc.converted : null, unit: 'W', note: 'Before friction and windage' },
    { label: 'Direction', value: calc.direction > 0 ? 'Forward (ABC)' : 'Backward (ACB)' },
  ];
}

export const explanationFor = (state) => calculateMotor(state.inputs).explanation;

/** A bar chart: the field speed next to the selected rotor speed. */
export function chartFor(state) {
  const calc = calculateMotor(state.inputs);
  return {
    type: 'bar',
    title: calc.canRun ? 'Field speed and selected rotor speed' : 'No steady rotor speed while protection has tripped',
    yLabel: 'Speed (rpm)',
    points: [
      { x: 'Synchronous field', y: calc.synchronous },
      { x: 'Selected rotor', y: calc.speed },
    ],
  };
}
