/**
 * A bell heard (sound made visible; synthesized, as every sound in the game): the `bell` cue, by variant.
 *
 * - **toll** — a bronze hand bell struck once and left to ring: the clapper's knock on the lip, then the bell's own
 *   partials — its hum an octave under the note, the note, the minor third and the fifth over it that make a bell a
 *   bell, the octave and the high overtones that die first — each ringing down at its own rate, the low ones for
 *   seconds; a second, slightly sharp set under them so the ring beats slowly as a cast bell's does; a soft bloom of
 *   low air as the wave leaves, and its breath sweeping up and away after it.
 * - **echo** — where the wave found someone: a small clear note come back, and its own fainter repeat a moment later;
 *   `amount` picks its pitch off the bell's scale (0..4), so several echoes at once make a chord, not a cluster.
 */
import { wobble, type Recipe } from "./synth-kit";

/** The bell's note (Hz): its strike tone. */
export const BELL_NOTE = 587.3;
/** Its partials, as ratios of the note — hum, prime, tierce, quint, nominal, and three overtones — longest-lived first. */
export const BELL_PARTIALS = [0.5, 1, 1.19, 1.5, 2, 2.51, 3.01, 4.17] as const;
/** s its hum takes to ring down to nothing (it is heard for about half of that: the envelope falls off exponentially). */
export const BELL_RING = 4.2;
/** The echoes' notes, as ratios of the bell's: a pentatonic scale an octave up, so any of them agree. */
export const ECHO_SCALE = [2, 2.245, 2.52, 2.997, 3.364] as const;

export const bell: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  switch (cue.variant) {
    case "toll": {
      const w = wobble(0.006);
      const f = BELL_NOTE * w;
      // The clapper on the lip: a hard knock, bright and brief.
      c.click(out, t, 3400, 0.5 * g, 0.006, 1.2);
      c.burst(out, t, { type: "highpass", freq: 5200, q: 0.7, attack: 0.0006, decay: 0.03, gain: 0.22 * g });
      // The bell: its partials ringing down, and a sharp twin of the lowest three for the slow beat of cast bronze.
      c.ring(out, t, f, BELL_PARTIALS, BELL_RING, 0.36 * g);
      c.ring(out, t + 0.002, f * 1.0042, [0.5, 1, 2], BELL_RING * 0.85, 0.12 * g);
      // The weight under it, and the wave leaving: a bloom of low air, then its breath rising and thinning away.
      c.tone(out, t, { f0: 146, f1: 110, glide: 0.5, attack: 0.012, decay: 0.7, gain: 0.26 * g });
      c.burst(out, t + 0.02, { type: "lowpass", freq: 420, freq1: 180, q: 0.6, attack: 0.05, decay: 0.5, gain: 0.2 * g, brown: true });
      c.burst(out, t + 0.05, { freq: 700, freq1: 2600, q: 1.3, attack: 0.3, decay: 0.9, gain: 0.07 * g });
      return;
    }
    case "echo": {
      const note = ECHO_SCALE[Math.max(0, Math.min(ECHO_SCALE.length - 1, Math.round(cue.amount)))]!;
      const f = BELL_NOTE * note;
      // The note come back, and its own repeat: a pure tone with a glint of its octave.
      c.tone(out, t, { f0: f, attack: 0.004, decay: 0.42, gain: 0.2 * g });
      c.tone(out, t, { f0: f * 2.005, attack: 0.003, decay: 0.2, gain: 0.06 * g });
      c.tone(out, t + 0.16, { f0: f, attack: 0.006, decay: 0.34, gain: 0.08 * g });
      c.tone(out, t + 0.32, { f0: f, attack: 0.008, decay: 0.26, gain: 0.03 * g });
      return;
    }
  }
};
