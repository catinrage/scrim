/**
 * Weapon sounds, one character per gun (PLAN §3 "Shot": transient, body,
 * thump, tail), plus the knife, the pump / bolt cycle, dry fire, reload
 * keyframes and drawing a weapon. The wall echoes are added by the engine
 * (delayed copies of the whole shot); distance darkens and delays it.
 */
import type { WeaponId } from "../sim/types";
import type { AudioCore } from "./engine";
import { between, wobble, type Recipe } from "./synth-kit";

interface ShotVoice {
  /** The supersonic / muzzle crack: high-passed noise, a few ms. */
  crack: { freq: number; decay: number; gain: number; doubled?: boolean };
  /** The bang: band-passed noise sweeping down. */
  body: { freq: number; to: number; q: number; decay: number; gain: number };
  /** The low punch: a sine dropping in pitch. */
  thump: { f0: number; f1: number; decay: number; gain: number };
  /** Air and ground answering: low-passed brown noise. */
  tail: { freq: number; to: number; decay: number; gain: number };
  /** A second, later roll of the tail (the Longshot's thunder). */
  roll?: { at: number; freq: number; decay: number; gain: number };
  /** The action cycling right after the shot (bolt carrier, slide). */
  action?: { at: number; freq: number; gain: number };
}

/**
 * Carbine: mid, tight, quick; Scattergun: wide and low; Longshot: a whip crack
 * and rolling thunder; Sidearm: snappy and small. The body (band-passed noise,
 * 300 Hz – 2 kHz) carries each gun's character and most of its loudness; the
 * thump adds weight underneath without owning the peak, so a shot still punches
 * on small speakers (measured: tools/render-sounds.ts, docs/tracks/audio.md).
 */
const SHOTS: Readonly<Record<"carbine" | "scattergun" | "longshot" | "sidearm", ShotVoice>> = {
  carbine: {
    crack: { freq: 2600, decay: 0.012, gain: 0.9 },
    body: { freq: 1250, to: 480, q: 0.8, decay: 0.1, gain: 2.4 },
    thump: { f0: 125, f1: 50, decay: 0.1, gain: 0.6 },
    tail: { freq: 950, to: 240, decay: 0.45, gain: 0.3 },
    action: { at: 0.032, freq: 3300, gain: 0.1 },
  },
  scattergun: {
    crack: { freq: 1800, decay: 0.02, gain: 0.8, doubled: true },
    body: { freq: 600, to: 240, q: 0.6, decay: 0.24, gain: 2.6 },
    thump: { f0: 92, f1: 36, decay: 0.22, gain: 0.8 },
    tail: { freq: 700, to: 170, decay: 0.95, gain: 0.42 },
  },
  longshot: {
    crack: { freq: 4200, decay: 0.008, gain: 1.7 },
    body: { freq: 950, to: 340, q: 0.7, decay: 0.16, gain: 2.1 },
    thump: { f0: 80, f1: 32, decay: 0.22, gain: 0.9 },
    tail: { freq: 620, to: 150, decay: 1.25, gain: 0.46 },
    roll: { at: 0.28, freq: 420, decay: 1.05, gain: 0.22 },
  },
  sidearm: {
    crack: { freq: 3100, decay: 0.009, gain: 0.8 },
    body: { freq: 1900, to: 800, q: 0.9, decay: 0.065, gain: 2.0 },
    thump: { f0: 190, f1: 90, decay: 0.05, gain: 0.3 },
    tail: { freq: 1400, to: 380, decay: 0.28, gain: 0.2 },
    action: { at: 0.026, freq: 3900, gain: 0.1 },
  },
};

function shotLayers(c: AudioCore, out: AudioNode, t: number, v: ShotVoice, level: number): void {
  const w = wobble(0.04);
  c.burst(out, t, { type: "highpass", freq: v.crack.freq * w, q: 0.7, attack: 0.0005, decay: v.crack.decay, gain: v.crack.gain * level });
  if (v.crack.doubled) {
    c.burst(out, t + 0.0035, { type: "highpass", freq: v.crack.freq * 1.2 * w, q: 0.7, attack: 0.0005, decay: v.crack.decay, gain: v.crack.gain * 0.6 * level });
  }
  c.burst(out, t, { freq: v.body.freq * w, freq1: v.body.to, q: v.body.q, attack: 0.001, decay: v.body.decay, gain: v.body.gain * level });
  c.tone(out, t, { f0: v.thump.f0 * w, f1: v.thump.f1, glide: v.thump.decay * 0.7, attack: 0.001, decay: v.thump.decay, gain: v.thump.gain * level });
  c.burst(out, t + 0.008, { type: "lowpass", freq: v.tail.freq, freq1: v.tail.to, q: 0.6, attack: 0.02, decay: v.tail.decay, gain: v.tail.gain * level, brown: true });
  if (v.roll) {
    c.burst(out, t + v.roll.at, { type: "lowpass", freq: v.roll.freq, freq1: 120, q: 0.5, attack: 0.12, decay: v.roll.decay, gain: v.roll.gain * level, brown: true });
  }
  if (v.action) c.click(out, t + v.action.at, v.action.freq * w, v.action.gain * level);
}

export const shot: Recipe = (c, out, t, cue) => {
  const id = cue.weapon;
  if (id === "carbine" || id === "scattergun" || id === "longshot" || id === "sidearm") shotLayers(c, out, t, SHOTS[id], cue.gain);
};

/** Knife: a slash is a quick bright whoosh, a stab a heavier, lower lunge. */
export const melee: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  if (cue.variant === "stab") {
    c.burst(out, t, { freq: 380 * wobble(), freq1: 1500, q: 1.1, attack: 0.07, decay: 0.2, gain: 0.45 * g });
    c.tone(out, t + 0.04, { f0: 140, f1: 85, decay: 0.1, gain: 0.14 * g });
    return;
  }
  c.burst(out, t, { freq: 700 * wobble(), freq1: 2700, q: 1.4, attack: 0.05, decay: 0.15, gain: 0.36 * g });
  c.burst(out, t + 0.03, { type: "highpass", freq: 4500, q: 0.8, attack: 0.03, decay: 0.08, gain: 0.05 * g });
};

/** The Scattergun's pump (chk-chk) and the Longshot's bolt (up, back, forward, down). */
function cycleSound(c: AudioCore, out: AudioNode, t: number, weapon: WeaponId | null, g: number): void {
  if (weapon === "scattergun") {
    c.burst(out, t, { freq: 1500, q: 2, attack: 0.003, decay: 0.045, gain: 0.34 * g });
    c.click(out, t + 0.012, 2800, 0.22 * g);
    c.burst(out, t + 0.15, { freq: 1900, q: 2, attack: 0.003, decay: 0.04, gain: 0.38 * g });
    c.tone(out, t + 0.155, { f0: 190, f1: 120, decay: 0.05, gain: 0.2 * g });
    c.click(out, t + 0.16, 3300, 0.25 * g);
    return;
  }
  c.click(out, t, 2400, 0.22 * g);
  c.burst(out, t + 0.05, { freq: 1400, freq1: 1100, q: 3, attack: 0.01, decay: 0.07, gain: 0.14 * g });
  c.burst(out, t + 0.17, { freq: 1500, freq1: 1800, q: 3, attack: 0.01, decay: 0.06, gain: 0.14 * g });
  c.click(out, t + 0.26, 3000, 0.3 * g);
  c.tone(out, t + 0.262, { f0: 520, f1: 380, decay: 0.04, gain: 0.14 * g });
}

export const cycle: Recipe = (c, out, t, cue) => cycleSound(c, out, t, cue.weapon, cue.gain);

/** The hammer falling on nothing. */
export const dryfire: Recipe = (c, out, t, cue) => {
  c.click(out, t, 3600 * wobble(0.03), 0.34 * cue.gain, 0.006, 3);
  c.tone(out, t, { f0: 900, f1: 700, decay: 0.02, gain: 0.08 * cue.gain });
};

const pistolish = (w: WeaponId | null): boolean => w === "sidearm";

/** Reload keyframes: start (a rustle), magOut, magIn, shell, bolt (charging handle, slide, bolt, pump). */
export const reload: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const light = pistolish(cue.weapon) ? 1.35 : 1;
  switch (cue.variant) {
    case "start":
      c.burst(out, t, { type: "lowpass", freq: 1800, q: 0.5, attack: 0.03, decay: 0.14, gain: 0.08 * g });
      return;
    case "magOut":
      c.click(out, t, 2600 * light, 0.26 * g);
      c.burst(out, t + 0.02, { freq: 1300 * light, freq1: 900 * light, q: 2.5, attack: 0.01, decay: 0.09, gain: 0.14 * g });
      return;
    case "magIn":
      c.burst(out, t, { freq: 1100 * light, freq1: 1500 * light, q: 2.5, attack: 0.01, decay: 0.05, gain: 0.12 * g });
      c.click(out, t + 0.06, 2200 * light, 0.42 * g, 0.02);
      c.tone(out, t + 0.06, { f0: 430 * light, f1: 300, decay: 0.05, gain: 0.24 * g });
      return;
    case "shell":
      c.burst(out, t, { freq: 1300, freq1: 1700, q: 2, attack: 0.008, decay: 0.04, gain: 0.1 * g });
      c.click(out, t + 0.045, 1900, 0.22 * g, 0.015, 3);
      c.tone(out, t + 0.045, { f0: 360, f1: 260, decay: 0.04, gain: 0.18 * g });
      return;
    case "bolt":
      boltSound(c, out, t, cue.weapon, g);
      return;
  }
};

function boltSound(c: AudioCore, out: AudioNode, t: number, weapon: WeaponId | null, g: number): void {
  if (weapon === "scattergun" || weapon === "longshot") {
    cycleSound(c, out, t, weapon, g);
    return;
  }
  if (weapon === "sidearm") {
    // Slide release: one sharp clack.
    c.click(out, t, 3500, 0.5 * g, 0.015);
    c.tone(out, t, { f0: 720, f1: 520, decay: 0.04, gain: 0.2 * g });
    return;
  }
  // Carbine charging handle: pull, then the bolt slams home with a spring ring.
  c.click(out, t, 2800, 0.3 * g);
  c.burst(out, t + 0.01, { freq: 1600, q: 3, attack: 0.01, decay: 0.05, gain: 0.12 * g });
  c.click(out, t + 0.13, 3200, 0.48 * g, 0.018);
  c.tone(out, t + 0.13, { f0: 610, f1: 430, decay: 0.07, gain: 0.2 * g });
  c.ring(out, t + 0.13, 2400, [1, 2.7], 0.16, 0.05 * g);
}

/** Drawing a weapon: sling and rattle for a rifle, holster leather for the pistol, a steel shing for the knife. */
export const draw: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const w = cue.weapon;
  if (w === "knife") {
    c.burst(out, t, { type: "highpass", freq: 4800, freq1: 7000, q: 1, attack: 0.03, decay: 0.2, gain: 0.18 * g });
    c.ring(out, t + 0.05, 3100 * wobble(0.02), [1, 2.4, 3.9], 0.4, 0.05 * g);
    return;
  }
  if (w === "sidearm") {
    c.burst(out, t, { freq: 900, freq1: 1400, q: 1.2, attack: 0.04, decay: 0.12, gain: 0.2 * g });
    c.click(out, t + 0.15, 3000, 0.35 * g);
    return;
  }
  if (w === "he" || w === "flash" || w === "smoke") {
    c.burst(out, t, { type: "lowpass", freq: 1500, q: 0.6, attack: 0.03, decay: 0.1, gain: 0.08 * g });
    c.ring(out, t + 0.08, 2600, [1, 2.2], 0.1, 0.06 * g);
    return;
  }
  c.burst(out, t, { type: "lowpass", freq: 1700, q: 0.5, attack: 0.04, decay: 0.16, gain: 0.1 * g });
  for (let i = 0; i < 3; i++) c.click(out, t + 0.04 + i * between(0.03, 0.05), between(2000, 3000), 0.08 * g);
  c.click(out, t + 0.22, 2500, 0.3 * g, 0.018);
  c.tone(out, t + 0.22, { f0: 480, f1: 360, decay: 0.05, gain: 0.14 * g });
};
