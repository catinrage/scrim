/** A pressure trace in crank space. One sample interval here represents a
 * fraction of a firing interval, independent of the audio device's clock. */
export const PULSE_SAMPLES = 256;
const CYCLES = 32;

// One side of a cross-plane V8 receives two consecutive pulses, then a gap.
// Both banks reach the listener, with different path lengths and attenuation.
const BANK = [1, -1, 1, -1, -1, 1, -1, 1];

export function combustion(cylinders: number, intake: boolean): Float32Array<ArrayBuffer> {
  const count = cylinders * CYCLES;
  const samples = new Float32Array(PULSE_SAMPLES * count);
  let seed = 0x73598 ^ cylinders;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2147483648 - 1;
  };

  // Each firing has a short pressure rise, rarefaction and a weaker return.
  // Summing modulo the trace's length includes the previous cycle's tail.
  const single = cylinders === 1;
  const v8 = cylinders === 8;
  const spread = single ? 0.41 : v8 ? 1.38 : 1;
  for (let pulse = 0; pulse < count; pulse++) {
    const cylinder = pulse % cylinders;
    const bank = v8 ? BANK[cylinder]! : 0;
    const offset = bank * 0.147 + (single ? 0.029 : 0.061) * random() + 0.024 * Math.sin(cylinder * 2.4);
    const start = Math.round((pulse + 1 + offset + (intake ? 0.43 : 0)) * PULSE_SAMPLES);
    const energy = (1 + 0.47 * bank + 0.16 * Math.cos(3.1 * cylinder)) * (1 + random() * 0.37);
    const width = spread * (1 + random() * 0.19) * (intake ? 1.31 : 1);
    let rough = 0;
    for (let i = 0; i < PULSE_SAMPLES * 2; i++) {
      const t = i / (PULSE_SAMPLES * width);
      const envelope = (1 - Math.exp(-t * 95)) * Math.exp(-t * 3.9);
      const pressure = intake ? -Math.sin(13 * t) : Math.cos(9 * t) + 0.28 * Math.sin(26 * t);
      rough = 0.69 * rough + 0.61 * random();
      const puff = envelope * (pressure + rough * (intake ? 1.6 : 0.72));
      const j = (start + i) % samples.length;
      samples[j] = samples[j]! + energy * puff;
    }
  }

  let sum = 0;
  for (const x of samples) sum += x;
  const dc = sum / samples.length;
  for (let i = 0; i < samples.length; i++) samples[i] = Math.tanh((samples[i]! - dc) * 1.78);
  // Remove any bias introduced by saturation, including at the loop point.
  sum = 0;
  for (const x of samples) sum += x;
  for (let i = 0; i < samples.length; i++) samples[i] = samples[i]! - sum / samples.length;
  return samples;
}
