/**
 * A whisper heard (sound: a decoy that speaks — synthesized, as every sound in the game): the `whisper` cue, by
 * variant. Its owner's side's alone to hear (audio/cues-sonic.ts): nobody else is told the stone is awake.
 *
 * - **wake** — it comes to rest and begins: a small stone's knock settling, then three breaths of a whisper — air
 *   through teeth, each shaped like a syllable (a band of hiss that opens and closes, a second band above it moving
 *   the other way: the mouth's two resonances), the last one drawn out —, and a thin glassy note under them.
 * - **fade** — it has said what it had to say: one long breath let go, falling, and a few dry ticks as it goes dead.
 */
import { between, wobble, type Recipe } from "./synth-kit";

/** One whispered syllable at `t`: `open` its vowel's lower resonance (Hz), `dur` its length (s). */
function syllable(c: Parameters<Recipe>[0], out: AudioNode, t: number, open: number, dur: number, gain: number): void {
  // The breath: two bands of hiss, the lower opening, the upper closing; a wisp of sibilance at its start.
  c.burst(out, t, { freq: open * 0.7, freq1: open * 1.25, q: 3.2, attack: dur * 0.3, decay: dur * 0.7, gain });
  c.burst(out, t, { freq: open * 2.9, freq1: open * 2.1, q: 4.5, attack: dur * 0.25, decay: dur * 0.6, gain: gain * 0.55 });
  c.burst(out, t, { type: "highpass", freq: 5200, q: 0.7, attack: 0.004, decay: Math.min(0.07, dur * 0.4), gain: gain * 0.3 });
}

export const whisper: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const w = wobble(0.06);
  if (cue.variant === "wake") {
    // The stone settling.
    c.click(out, t, 2300 * w, 0.3 * g, 0.012, 2);
    c.tone(out, t, { f0: 310 * w, f1: 190, glide: 0.05, attack: 0.002, decay: 0.07, gain: 0.2 * g });
    // Three breaths.
    syllable(c, out, t + 0.1, 620 * w, 0.16, 0.75 * g);
    syllable(c, out, t + 0.31, 880 * w, 0.14, 0.65 * g);
    syllable(c, out, t + 0.5, 520 * w, 0.42, 0.85 * g);
    // The glass under it.
    c.tone(out, t + 0.08, { f0: 2240 * w, f1: 2190 * w, glide: 0.8, attack: 0.2, decay: 0.75, gain: 0.035 * g, detune: 9 });
    return;
  }
  // Fade: one breath let go, and the ticks of it going dead.
  c.burst(out, t, { freq: 900 * w, freq1: 380, q: 2.6, attack: 0.08, decay: 0.55, gain: 0.8 * g });
  c.burst(out, t, { freq: 2500 * w, freq1: 1500, q: 4, attack: 0.06, decay: 0.4, gain: 0.4 * g });
  let at = t + 0.3;
  for (let i = 0; i < 4; i++) {
    c.click(out, at, between(1700, 3200), (0.26 - i * 0.05) * g, 0.008, 3);
    at += between(0.05, 0.11);
  }
};
