import { POLES, REFERENCE_FLUX_PU, REFERENCE_SPEED_RPM, TRACE } from './AlternatorConfig.js';

/**
 * The teaching maths of the alternator, pure and free of DOM and 3D code.
 *   f = p n / 120 with four poles.   E / Eref = (n / 1500 rpm) (flux / 1 pu), open circuit, no AVR, no load.
 * The numbers are per-unit against an arbitrary reference. They are not terminal volts and not a manufacturer rating.
 */
export const frequencyHz = (speedRpm, poles = POLES) => (poles * speedRpm) / 120;

export const emfPerUnit = (speedRpm, fluxPu) => (speedRpm / REFERENCE_SPEED_RPM) * (fluxPu / REFERENCE_FLUX_PU);

const fixed = (value, digits) => value.toFixed(digits);

/** Everything the page shows for one pair of inputs. Throws RangeError for numbers that are not usable. */
export function calculate({ speed, flux }) {
  if (!Number.isFinite(speed) || speed <= 0 || !Number.isFinite(flux) || flux < 0) {
    throw new RangeError('speed must be above 0 and flux must not be negative');
  }
  const frequency = frequencyHz(speed);
  const emf = emfPerUnit(speed, flux);
  return {
    speed,
    frequency,
    emf,
    display: `${fixed(frequency, 1)} Hz`,
    explanation: `Four poles at ${speed} rpm give ${fixed(frequency, 1)} Hz. With assumed flux ${fixed(flux, 2)} pu, open-circuit EMF is ${fixed(emf, 2)} pu relative to the 1500 rpm, 1 pu flux reference. Excitation changes EMF; shaft speed sets frequency. No active AVR or loaded terminal-voltage model is included.`,
    readouts: [
      { label: 'Generated frequency', value: frequency, unit: 'Hz' },
      { label: 'Open-circuit EMF', value: emf, unit: 'pu', note: 'Relative to the teaching reference' },
      { label: 'Assumed shaft speed', value: speed, unit: 'rpm' },
    ],
  };
}

/** Three phase traces over a short window, for the chart. Each point is {x: milliseconds, y: per-unit EMF}. */
export function phaseTraces({ speed, flux }, { windowMs = TRACE.windowMs, samples = TRACE.samples } = {}) {
  const frequency = frequencyHz(speed);
  const emf = emfPerUnit(speed, flux);
  const names = ['Phase A', 'Phase B', 'Phase C'];
  return names.map((name, phase) => ({
    name,
    points: Array.from({ length: samples + 1 }, (_unused, n) => {
      const ms = (n / samples) * windowMs;
      const angle = (ms / 1000) * frequency * Math.PI * 2 - (phase * Math.PI * 2) / 3;
      return { x: Number(ms.toFixed(3)), y: Number((Math.sin(angle) * emf).toFixed(4)) };
    }),
  }));
}

/** Rotation speed of the on-screen shaft in radians per second, slowed so it can be followed. */
export const displaySpin = (speedRpm, scale) => (speedRpm / 60) * Math.PI * 2 * scale;
