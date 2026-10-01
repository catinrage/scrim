/**
 * Pings (sim/pings.ts): a short, clean chime per kind — its look's notes (client/looks/ping-looks.ts): two falling for
 * an enemy, two rising for "Go here", three quick for danger, a rising three for help … — each a struck tone with a
 * soft octave over it and a tick on its front; "too many pings" a soft low double blip (`variant` "refused").
 */
import { pingLookOf, REFUSED_SOUND, type PingSound } from "../client/looks/ping-looks";
import { wobble, type Recipe } from "./synth-kit";

/** Seconds each note rings. */
const NOTE_DECAY = 0.3;

export const ping: Recipe = (c, out, t, cue) => {
  const refused = cue.variant === "refused";
  const sound: PingSound = refused ? REFUSED_SOUND : pingLookOf(cue.variant).sound;
  const g = cue.gain * (refused ? 0.5 : 1);
  const w = wobble(0.006);
  sound.notes.forEach((f, i) => {
    const at = t + i * sound.gap;
    c.tone(out, at, { type: sound.wave, f0: f * w, attack: 0.003, decay: refused ? 0.12 : NOTE_DECAY, gain: 0.13 * g });
    c.tone(out, at, { f0: f * 2 * w, attack: 0.002, decay: NOTE_DECAY * 0.4, gain: 0.035 * g });
    if (!refused) c.click(out, at, Math.min(7000, f * 3), 0.05 * g, 0.006);
  });
};
