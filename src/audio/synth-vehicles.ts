/**
 * The vehicles' one-shots (docs/tracks/vehicles.md "Sounds"; cues in audio/cues.ts): a round ringing off a hull, a
 * crash, fire catching in an engine, and a vehicle going up — the deep boom and the rain of metal under the blast's own
 * bang (its `explode` plays that); a starter cranking as an engine is switched on (a look with a `starter`), and an
 * engine dying as it is switched off. Their loops — the engine, a skid, the horn — are audio/vehicle-loops.ts.
 */
import { VEHICLE_LOOKS } from "../client/looks/vehicle-looks";
import { between, type Recipe } from "./synth-kit";

/** A round on a hull: a hard tick, a bright ping of sheet or plate (the amount: 1 armour, 0 sheet metal), a rattle. */
export const clang: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const plate = cue.amount;
  c.click(out, t, between(3200, 4600), 0.45 * g, 0.006, 2);
  const f = between(1300, 1900) * (plate > 0.5 ? 0.7 : 1);
  c.ring(out, t + 0.001, f, [1, 2.76, 5.4], plate > 0.5 ? 0.22 : 0.12, 0.16 * g);
  c.burst(out, t, { type: "bandpass", freq: plate > 0.5 ? 900 : 1700, q: 1.4, attack: 0.001, decay: 0.08, gain: 0.35 * g });
};

/** A crash: a crunch of metal and a thump by how hard (the amount: m/s), glass and parts rattling after it. */
export const crash: Recipe = (c, out, t, cue) => {
  const k = Math.min(1, cue.amount / 14);
  const g = cue.gain * (0.35 + 0.65 * k);
  c.tone(out, t, { f0: 90, f1: 38, glide: 0.25, attack: 0.003, decay: 0.35, gain: 0.9 * g });
  c.burst(out, t, { type: "lowpass", freq: 1800, freq1: 300, q: 0.8, attack: 0.002, decay: 0.28, gain: 1.1 * g });
  c.burst(out, t, { type: "bandpass", freq: 2600, freq1: 900, q: 1.2, attack: 0.002, decay: 0.18, gain: 0.7 * g });
  const n = Math.round(3 + 7 * k);
  for (let i = 0; i < n; i++) {
    const at = t + between(0.03, 0.4) * (0.5 + k);
    c.click(out, at, between(1800, 5200), 0.12 * g, between(0.01, 0.03), 3);
    if (Math.random() < 0.35) c.ring(out, at, between(800, 1500), [1, 2.3], 0.07, 0.05 * g);
  }
};

/** Fire catching in an engine: a soft whump and a rising roar of flame. */
export const ignite: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  c.tone(out, t, { f0: 70, f1: 45, glide: 0.3, attack: 0.02, decay: 0.4, gain: 0.5 * g });
  c.burst(out, t, { type: "lowpass", freq: 300, freq1: 1400, q: 0.7, attack: 0.25, decay: 1.2, gain: 0.55 * g, brown: true });
  c.burst(out, t + 0.1, { type: "bandpass", freq: 900, freq1: 2400, q: 0.9, attack: 0.3, decay: 1.0, gain: 0.2 * g });
};

/** A vehicle going up (under its blast's own bang): a deep second boom as its tank goes, and a rain of metal. */
export const wreck: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  c.tone(out, t + 0.08, { f0: 48, f1: 22, glide: 1.1, attack: 0.02, decay: 1.8, gain: 1.2 * g });
  c.burst(out, t + 0.06, { type: "lowpass", freq: 520, freq1: 90, q: 0.5, attack: 0.08, decay: 3.4, gain: 0.9 * g, brown: true });
  c.burst(out, t + 0.12, { type: "bandpass", freq: 700, freq1: 260, q: 0.6, attack: 0.04, decay: 1.4, gain: 0.5 * g });
  for (let i = 0; i < 14; i++) {
    const at = t + 0.5 + Math.pow(Math.random(), 1.4) * 2.2;
    c.click(out, at, between(1500, 4200), 0.09 * g, between(0.01, 0.04), 3);
    if (Math.random() < 0.5) c.ring(out, at, between(500, 1300), [1, 2.6, 4.1], 0.12, 0.05 * g);
  }
};

/** How many strokes a second a starter cranks the engine over at, and how soon it catches after the last (s). */
const CRANK = { strokes: 9, catch: 0.03 } as const;

/**
 * A starter (cue.weapon: the vehicle's id — its look's `starter`): its motor whirring the engine over, a stroke at a
 * time against the compression, for its `crank` s; then the engine catching — a stutter of pops and a blip of revs —
 * before its loop takes over.
 */
export const starter: Recipe = (c, out, t, cue) => {
  const voice = cue.weapon ? VEHICLE_LOOKS.find(cue.weapon)?.starter : undefined;
  if (!voice) return;
  const g = cue.gain * voice.gain;
  const strokes = Math.max(2, Math.round(voice.crank * CRANK.strokes));
  for (let i = 0; i < strokes; i++) {
    const at = t + i / CRANK.strokes + between(-0.006, 0.006);
    // Each stroke: the motor's whine sagging under the load and picking up, a gear's grind, the engine's chuff.
    c.tone(out, at, { type: "sawtooth", f0: voice.whine * 1.04, f1: voice.whine * 0.86, glide: 0.08, attack: 0.008, decay: 0.09, gain: 0.11 * g });
    c.burst(out, at, { type: "bandpass", freq: voice.whine * 3.2, q: 3, attack: 0.004, decay: 0.07, gain: 0.08 * g });
    c.burst(out, at + 0.03, { type: "lowpass", freq: 420, q: 0.7, attack: 0.01, decay: 0.06, gain: 0.22 * g, brown: true });
  }
  // It catches: a stutter of firing pops, then the revs blip up and settle into the idle.
  const lit = t + strokes / CRANK.strokes + CRANK.catch;
  for (let i = 0; i < 4; i++) c.tone(out, lit + i * between(0.03, 0.045), { type: "square", f0: between(95, 120), f1: 55, glide: 0.05, attack: 0.002, decay: 0.05, gain: 0.3 * g });
  c.tone(out, lit + 0.12, { type: "sawtooth", f0: 70, f1: 210, glide: 0.18, attack: 0.02, decay: 0.42, gain: 0.2 * g });
  c.burst(out, lit + 0.12, { type: "bandpass", freq: 700, freq1: 1800, q: 1.4, attack: 0.03, decay: 0.35, gain: 0.12 * g });
};

/**
 * An engine switched off (cue.weapon: the vehicle's id — its look's engine voice): its firing note sagging from idle to
 * nothing as it runs down, the exhaust's last few chuffs further and further apart, a shudder as it stops.
 */
export const shutdown: Recipe = (c, out, t, cue) => {
  const voice = cue.weapon ? VEHICLE_LOOKS.find(cue.weapon)?.engine : undefined;
  const idle = voice?.idle ?? 28;
  const g = cue.gain * (voice?.gain ?? 0.55);
  // The note running down: a sawtooth from its idle's firing to a stop, darkening.
  c.tone(out, t, { type: "sawtooth", f0: idle * 2, f1: idle * 0.6, glide: 0.45, attack: 0.005, decay: 0.5, gain: 0.32 * g });
  c.burst(out, t, { type: "lowpass", freq: 520, freq1: 120, q: 0.8, attack: 0.01, decay: 0.45, gain: 0.4 * g, brown: true });
  // Its last chuffs, each further from the one before.
  let at = t + 0.05;
  for (let i = 0; i < 4; i++) {
    c.burst(out, at, { type: "lowpass", freq: 380, q: 0.7, attack: 0.006, decay: 0.07, gain: (0.3 - i * 0.05) * g, brown: true });
    at += 0.07 + i * 0.05;
  }
  // The shudder as it stops: a low thump, the body settling.
  c.tone(out, at, { f0: 52, f1: 34, glide: 0.12, attack: 0.004, decay: 0.18, gain: 0.35 * g });
};
