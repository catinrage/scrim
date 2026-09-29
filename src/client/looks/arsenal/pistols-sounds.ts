/**
 * The pistols' shots (PLAN §3 "Shot": crack, body, thump, tail; played by
 * audio/synth-guns.ts), one voice each, and what else they sound like:
 * 9 mm snaps (the Glock, the CZ's quick tight crack for its bursts, the
 * Tec-9's buzzy crackle and loud bolt), .357 SIG barks (the P2000 bright,
 * the P250 punchier), the USP's .45 thud, and through its can a cough — a
 * hiss, a low "pff", the slide's clack the loudest part of it —, the
 * Five-SeveN's high whip-crack, the Desert Eagle's boom rolling away, the R8's
 * double-cracked magnum (the cylinder gap) ringing on.
 *
 * The body (band-passed noise) carries each gun's character and loudness,
 * the thump its weight (the Sidearm's balance: docs/tracks/audio.md). Levels
 * by tools/render-sounds.ts (`level-<id>`: 10 m in the yard).
 */
import type { ShotVoice, SoundLook } from "../types";

export const GLOCK_SHOT: ShotVoice = {
  crack: { freq: 3300, decay: 0.009, gain: 0.85 },
  body: { freq: 1800, to: 760, q: 0.95, decay: 0.07, gain: 2.1 },
  thump: { f0: 175, f1: 85, decay: 0.055, gain: 0.34 },
  tail: { freq: 1300, to: 360, decay: 0.3, gain: 0.21 },
  action: { at: 0.024, freq: 4000, gain: 0.1 },
};

/** Through the can: a gas hiss, a low short "pff", hardly any tail — and the slide cycling, clearly heard. */
export const USP_SUPPRESSED_SHOT: ShotVoice = {
  crack: { freq: 4800, decay: 0.016, gain: 0.08 },
  body: { freq: 640, to: 250, q: 1.3, decay: 0.04, gain: 0.62 },
  thump: { f0: 120, f1: 60, decay: 0.035, gain: 0.14 },
  tail: { freq: 700, to: 240, decay: 0.1, gain: 0.03 },
  action: { at: 0.016, freq: 3000, gain: 0.26 },
};

/** The .45 bare: rounder and lower than a 9 mm. */
export const USP_BARE_SHOT: ShotVoice = {
  crack: { freq: 2700, decay: 0.01, gain: 0.8 },
  body: { freq: 1450, to: 560, q: 0.85, decay: 0.085, gain: 2.2 },
  thump: { f0: 150, f1: 62, decay: 0.075, gain: 0.48 },
  tail: { freq: 1100, to: 300, decay: 0.36, gain: 0.24 },
  action: { at: 0.028, freq: 3600, gain: 0.1 },
};

export const P2000_SHOT: ShotVoice = {
  crack: { freq: 3800, decay: 0.009, gain: 1.0 },
  body: { freq: 2000, to: 850, q: 1.0, decay: 0.07, gain: 2.25 },
  thump: { f0: 185, f1: 88, decay: 0.05, gain: 0.32 },
  tail: { freq: 1500, to: 400, decay: 0.3, gain: 0.22 },
  action: { at: 0.025, freq: 4100, gain: 0.11 },
};

export const P250_SHOT: ShotVoice = {
  crack: { freq: 3400, decay: 0.01, gain: 0.95 },
  body: { freq: 1650, to: 690, q: 0.9, decay: 0.08, gain: 2.35 },
  thump: { f0: 165, f1: 72, decay: 0.065, gain: 0.42 },
  tail: { freq: 1250, to: 330, decay: 0.34, gain: 0.24 },
  action: { at: 0.026, freq: 3700, gain: 0.1 },
};

/** The 5.7's whip: a high supersonic crack over a thin, bright body. */
export const FIVE_SEVEN_SHOT: ShotVoice = {
  crack: { freq: 5400, decay: 0.006, gain: 1.7 },
  body: { freq: 2500, to: 1050, q: 1.0, decay: 0.055, gain: 2.1 },
  thump: { f0: 230, f1: 115, decay: 0.03, gain: 0.18 },
  tail: { freq: 2200, to: 700, decay: 0.24, gain: 0.14 },
  action: { at: 0.022, freq: 4500, gain: 0.09 },
};

/** The Tec-9's crackle: a doubled crack, a narrow nasal body, its bolt slamming. */
export const TEC9_SHOT: ShotVoice = {
  crack: { freq: 2900, decay: 0.014, gain: 0.9, doubled: true },
  body: { freq: 1600, to: 900, q: 1.6, decay: 0.075, gain: 2.0 },
  thump: { f0: 160, f1: 80, decay: 0.045, gain: 0.3 },
  tail: { freq: 1300, to: 420, decay: 0.24, gain: 0.2 },
  action: { at: 0.02, freq: 2600, gain: 0.18 },
};

/** Tight and quick, so ten a second stay ten shots. */
export const CZ75_SHOT: ShotVoice = {
  crack: { freq: 3500, decay: 0.008, gain: 0.8 },
  body: { freq: 2100, to: 900, q: 1.0, decay: 0.055, gain: 2.0 },
  thump: { f0: 190, f1: 95, decay: 0.045, gain: 0.3 },
  tail: { freq: 1500, to: 420, decay: 0.22, gain: 0.17 },
  action: { at: 0.02, freq: 4200, gain: 0.1 },
};

/** The .50 AE: a boom, the heavy slide, a roll off the walls. */
export const DEAGLE_SHOT: ShotVoice = {
  crack: { freq: 2400, decay: 0.014, gain: 1.45 },
  body: { freq: 900, to: 300, q: 0.7, decay: 0.16, gain: 2.7 },
  thump: { f0: 95, f1: 36, decay: 0.18, gain: 1.0 },
  tail: { freq: 760, to: 180, decay: 0.95, gain: 0.46 },
  roll: { at: 0.22, freq: 480, decay: 0.8, gain: 0.2 },
  action: { at: 0.04, freq: 2800, gain: 0.12 },
};

/** The .44 Magnum: the cylinder gap's second crack, a deep body, a long ring and roll; no slide. */
export const R8_SHOT: ShotVoice = {
  crack: { freq: 3000, decay: 0.012, gain: 1.35, doubled: true },
  body: { freq: 820, to: 260, q: 0.65, decay: 0.18, gain: 2.6 },
  thump: { f0: 88, f1: 34, decay: 0.2, gain: 0.95 },
  tail: { freq: 700, to: 160, decay: 1.05, gain: 0.45 },
  roll: { at: 0.26, freq: 420, decay: 0.9, gain: 0.22 },
};

/** A pistol's foley: brass landing, a pistol's small parts clicking higher, its slide let go, drawn from a holster. */
export const PISTOL_SOUND: Omit<SoundLook, "shot"> = {
  casing: "brass",
  casingDelay: 0.3,
  reload: { light: 1.35, bolt: "slide" },
  draw: "pistol",
  clatter: 0.6,
};
