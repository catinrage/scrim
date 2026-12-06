/**
 * What bullets and bodies sound like when they meet the world (PLAN §3):
 * wall cracks by surface with an occasional ricochet whine, floor thuds, the
 * wet body hit, the training dummy's thwack, the local player's hit-marker
 * tick and hurt thud, the whizz of a near miss, deaths, footsteps by surface,
 * falling casings, picking up and dropping weapons, the scope and flashlight.
 * What a blow's item strikes with is its fire style's (a round's crack, a
 * blade's clink: client/looks strikeOf); a casing's and a clatter's are its
 * look's.
 */
import { lookOf, strikeOf } from "../client/looks";
import { casingSound, impactSound, stepSound } from "./surfaces";
import { bluntBody, bluntImpact } from "./synth-baton";
import { between, wobble, type Recipe } from "./synth-kit";

export const impact: Recipe = (c, out, t, cue) => {
  // A club's blow (a baton, a shield's bash): a clack, a clang, a knock or a thump by the surface.
  if (strikeOf(cue.weapon) === "blunt") return bluntImpact(c, out, t, cue);
  const g = cue.gain * (cue.variant === "floor" ? 0.8 : 1);
  const w = wobble(0.08);
  if (strikeOf(cue.weapon) === "blade") {
    c.burst(out, t, { freq: 2600, freq1: 1800, q: 3, attack: 0.002, decay: 0.05, gain: 0.2 * g });
    c.ring(out, t, 2400 * w, [1, 2.1], 0.16, 0.08 * g);
    return;
  }
  switch (impactSound(cue.surface ?? "stone")) {
    case "crack":
      c.burst(out, t, { type: "highpass", freq: 2000 * w, q: 0.7, attack: 0.0005, decay: 0.015, gain: 0.5 * g });
      c.burst(out, t, { freq: 2600 * w, q: 1.5, attack: 0.001, decay: 0.05, gain: 0.32 * g });
      c.tone(out, t, { f0: 190 * w, f1: 90, decay: 0.05, gain: 0.18 * g });
      for (let i = 0; i < 3; i++) c.click(out, t + between(0.02, 0.13), between(3500, 6000), between(0.04, 0.1) * g, 0.008);
      c.burst(out, t + 0.01, { type: "highpass", freq: 4000, q: 0.6, attack: 0.01, decay: 0.16, gain: 0.05 * g });
      return;
    case "thock":
      c.burst(out, t, { freq: 900 * w, q: 2, attack: 0.001, decay: 0.03, gain: 0.4 * g });
      c.ring(out, t, 420 * w, [1, 2.3], 0.09, 0.26 * g);
      c.click(out, t + between(0.01, 0.05), between(2500, 4000), 0.06 * g);
      return;
    case "ping":
      c.click(out, t, 4200, 0.4 * g, 0.008);
      c.ring(out, t, 1850 * w, [1, 1.58, 2.34, 3.1], 0.45, 0.17 * g);
      return;
    case "puff":
      c.burst(out, t, { type: "lowpass", freq: 600, q: 0.7, attack: 0.002, decay: 0.07, gain: 0.42 * g });
      c.tone(out, t, { f0: 110 * w, f1: 60, decay: 0.06, gain: 0.2 * g });
      c.burst(out, t + 0.005, { type: "highpass", freq: 3500, q: 0.6, attack: 0.008, decay: 0.18, gain: 0.1 * g });
      return;
  }
};

/** A glancing round whining off: a falling pitch with a noisy zing. */
export const ricochet: Recipe = (c, out, t, cue) => {
  const f = between(2200, 3200);
  const g = cue.gain;
  c.tone(out, t, { f0: f, f1: f * 0.42, glide: 0.45, attack: 0.008, decay: 0.45, gain: 0.1 * g });
  c.tone(out, t, { type: "triangle", f0: f * 1.5, f1: f * 0.6, glide: 0.4, attack: 0.01, decay: 0.3, gain: 0.03 * g });
  c.burst(out, t, { freq: 3000, freq1: 1400, q: 6, attack: 0.005, decay: 0.3, gain: 0.06 * g });
};

/** A round into a body: a wet, low slap (a club's blow: a thud, a clack on plates — audio/synth-baton.ts). */
export const bodyHit: Recipe = (c, out, t, cue) => {
  if (strikeOf(cue.weapon) === "blunt") return bluntBody(c, out, t, cue);
  const g = cue.gain;
  const w = wobble(0.06);
  c.burst(out, t, { type: "lowpass", freq: 420 * w, q: 0.8, attack: 0.001, decay: 0.07, gain: 0.55 * g });
  c.burst(out, t, { freq: 950 * w, freq1: 300, q: 1.3, attack: 0.003, decay: 0.06, gain: 0.3 * g });
  c.tone(out, t, { f0: 95 * w, f1: 55, decay: 0.08, gain: 0.34 * g });
  c.burst(out, t + 0.02, { type: "highpass", freq: 2500, q: 0.7, attack: 0.004, decay: 0.05, gain: 0.06 * g });
  if (strikeOf(cue.weapon) === "blade") c.tone(out, t, { f0: 70, f1: 40, decay: 0.12, gain: 0.3 * g });
  // Through the centre (a solid hit): a deeper thump under the slap.
  if (cue.variant === "solid") {
    c.tone(out, t, { f0: 62 * w, f1: 36, decay: 0.14, gain: 0.34 * g });
    c.burst(out, t, { type: "lowpass", freq: 260, q: 0.9, attack: 0.001, decay: 0.09, gain: 0.3 * g });
  }
};

/** The range dummy: canvas and straw on a wooden post. */
export const dummyHit: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  c.burst(out, t, { freq: 700 * wobble(), q: 1, attack: 0.001, decay: 0.05, gain: 0.45 * g });
  c.ring(out, t, 260 * wobble(0.04), [1, 2.2], 0.09, 0.2 * g);
  c.burst(out, t + 0.005, { type: "highpass", freq: 3000, q: 0.6, attack: 0.005, decay: 0.1, gain: 0.05 * g });
};

/** Your own hit: a crisp tick; a solid one (through the centre) a heavier tick with a knock under it; a kill ticks twice with a low dink. */
export const hitMarker: Recipe = (c, out, t, cue) => {
  c.tone(out, t, { f0: 2200, attack: 0.001, decay: 0.035, gain: 0.16 });
  c.tone(out, t, { f0: 4400, attack: 0.001, decay: 0.02, gain: 0.05 });
  if (cue.variant === "solid") {
    c.tone(out, t, { f0: 1650, attack: 0.001, decay: 0.05, gain: 0.12 });
    c.tone(out, t, { f0: 520, f1: 300, attack: 0.001, decay: 0.07, gain: 0.16 });
    return;
  }
  if (cue.variant !== "kill") return;
  c.tone(out, t + 0.06, { f0: 2900, attack: 0.001, decay: 0.04, gain: 0.14 });
  c.ring(out, t + 0.06, 1320, [1, 2.76], 0.25, 0.06);
};

/** You were hit: a dull thud in the chest, heavier with the damage. */
export const hurt: Recipe = (c, out, t, cue) => {
  const g = Math.min(1, 0.4 + cue.amount / 60) * cue.gain;
  c.tone(out, t, { f0: 80, f1: 45, decay: 0.18, gain: 0.3 * g });
  c.burst(out, t, { type: "lowpass", freq: 320, q: 0.7, attack: 0.002, decay: 0.12, gain: 0.22 * g });
};

/** A round passing close: a Doppler-falling hiss with a small supersonic snap. */
export const whizz: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  c.click(out, t, 5000, 0.1 * g, 0.004, 2);
  c.burst(out, t, { freq: 3200 * wobble(), freq1: 700, q: 3, attack: 0.02, decay: 0.16, gain: 0.34 * g });
  c.tone(out, t, { f0: 1800, f1: 900, glide: 0.12, attack: 0.01, decay: 0.12, gain: 0.04 * g });
};

/** A body hitting the floor, gear rattling. */
export const death: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const soft = cue.surface === "sand" || cue.surface === "earth";
  c.burst(out, t, { type: "lowpass", freq: soft ? 220 : 300, q: 0.7, attack: 0.005, decay: 0.16, gain: 0.5 * g });
  c.tone(out, t, { f0: 75, f1: 40, decay: 0.18, gain: 0.38 * g });
  if (soft) c.burst(out, t + 0.01, { type: "highpass", freq: 3500, q: 0.6, attack: 0.02, decay: 0.2, gain: 0.05 * g });
  else c.burst(out, t, { freq: 1200, q: 1, attack: 0.001, decay: 0.03, gain: 0.2 * g });
  for (let i = 0; i < 3; i++) c.click(out, t + between(0.03, 0.14), between(1800, 2600), 0.06 * g);
};

/** The dummy toppling (wood), and standing back up (a creak, then a thump). */
export const dummyFall: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  c.ring(out, t, 230 * wobble(0.04), [1, 2.4], 0.12, 0.24 * g);
  c.burst(out, t, { type: "lowpass", freq: 400, attack: 0.002, decay: 0.08, gain: 0.25 * g });
  c.ring(out, t + 0.14, 250, [1, 2.4], 0.08, 0.18 * g);
};

export const dummyUp: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  c.burst(out, t, { freq: 500, freq1: 820, q: 8, attack: 0.05, decay: 0.25, gain: 0.08 * g });
  c.ring(out, t + 0.26, 240, [1, 2.4], 0.1, 0.22 * g);
};

/** Footsteps by surface (running only; walking is silent). */
export const step: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const p = between(0.88, 1.12);
  const at = t + Math.random() * 0.008;
  switch (stepSound(cue.surface ?? "sand")) {
    case "sand":
      c.burst(out, at, { type: "lowpass", freq: 900 * p, q: 0.6, attack: 0.008, decay: 0.07, gain: 0.22 * g });
      c.burst(out, at + 0.004, { type: "highpass", freq: 4500 * p, q: 0.6, attack: 0.01, decay: 0.06, gain: 0.045 * g });
      return;
    case "earth":
      c.burst(out, at, { type: "lowpass", freq: 700 * p, q: 0.7, attack: 0.004, decay: 0.05, gain: 0.25 * g });
      c.tone(out, at, { f0: 100 * p, f1: 60, decay: 0.05, gain: 0.12 * g });
      return;
    case "stone":
      c.burst(out, at, { freq: 2100 * p, q: 1.6, attack: 0.001, decay: 0.03, gain: 0.16 * g });
      c.tone(out, at, { f0: 115 * p, f1: 60, decay: 0.06, gain: 0.16 * g });
      c.burst(out, at + 0.03, { type: "highpass", freq: 5000, q: 0.6, attack: 0.005, decay: 0.03, gain: 0.03 * g });
      return;
    case "wood":
      c.ring(out, at, 260 * p, [1, 2.4], 0.1, 0.16 * g);
      c.burst(out, at, { freq: 1300 * p, q: 1.5, attack: 0.001, decay: 0.025, gain: 0.1 * g });
      return;
    case "metal":
      c.ring(out, at, 900 * p, [1, 2.6, 4.1], 0.18, 0.06 * g);
      c.click(out, at, 2500 * p, 0.12 * g);
      return;
    case "water":
      c.burst(out, at, { freq: 1100 * p, freq1: 420, q: 1.2, attack: 0.004, decay: 0.13, gain: 0.3 * g });
      c.burst(out, at + 0.018, { type: "highpass", freq: 2400 * p, q: 0.7, attack: 0.006, decay: 0.11, gain: 0.12 * g });
      return;
  }
};

/** A casing landing: a brass tinkle that bounces twice on hard ground, a tick on wood, a thud in sand. */
export const casing: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const shell = lookOf(cue.weapon)?.sound.casing === "shell";
  switch (casingSound(cue.surface ?? "sand")) {
    case "tinkle": {
      const f = (shell ? 900 : 5200) * wobble(0.08);
      const partials = shell ? [1, 2.2] : [1, 1.6, 2.4];
      c.ring(out, t, f, partials, shell ? 0.05 : 0.08, 0.07 * g);
      c.ring(out, t + between(0.06, 0.09), f * 1.02, partials, 0.05, 0.04 * g);
      c.ring(out, t + between(0.12, 0.16), f * 0.99, partials, 0.03, 0.02 * g);
      return;
    }
    case "tick":
      c.click(out, t, 2500, 0.1 * g);
      c.ring(out, t, shell ? 700 : 1800, [1, 2.3], 0.04, 0.05 * g);
      return;
    case "thud":
      // Soft, but still there: about 10 dB under the tinkle on stone.
      c.burst(out, t, { type: "lowpass", freq: 900, q: 0.7, attack: 0.002, decay: 0.035, gain: 0.42 * g });
      return;
  }
};

/** Picking a weapon up: a rustle and two clacks. */
export const pickup: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  c.burst(out, t, { type: "lowpass", freq: 1600, q: 0.5, attack: 0.02, decay: 0.1, gain: 0.08 * g });
  c.click(out, t + 0.05, 2000, 0.2 * g);
  c.click(out, t + 0.13, 2600, 0.28 * g, 0.018);
  c.ring(out, t + 0.13, 700, [1, 2.3], 0.05, 0.12 * g);
};

/** A weapon clattering to the floor (after its fall). */
export const drop: Recipe = (c, out, t, cue) => {
  // A light thing (a pistol, a blade) clatters softer: its look's `clatter`.
  const g = cue.gain * (lookOf(cue.weapon)?.sound.clatter ?? 1);
  const s = cue.surface ?? "sand";
  if (s === "sand" || s === "earth" || s === "cloth") {
    c.burst(out, t, { type: "lowpass", freq: 600, q: 0.7, attack: 0.003, decay: 0.08, gain: 0.5 * g });
    c.click(out, t + 0.01, 1800, 0.13 * g);
    c.burst(out, t + 0.01, { type: "highpass", freq: 3500, attack: 0.01, decay: 0.12, gain: 0.06 * g });
    return;
  }
  const f = s === "wood" ? 420 : 900;
  const hits = [0, between(0.08, 0.11), between(0.15, 0.19)];
  hits.forEach((dt, i) => {
    const k = 1 / (1 + i * 1.2);
    c.click(out, t + dt, s === "wood" ? 1500 : 2400, 0.3 * k * g);
    c.ring(out, t + dt, f * wobble(0.05), [1, 2.3, 3.4], 0.08, 0.14 * k * g);
  });
};

/** Scope zoom: a small whirr and a click. */
export const scope: Recipe = (c, out, t, cue) => {
  const up = cue.amount > 0;
  c.tone(out, t, { f0: up ? 900 : 1300, f1: up ? 1400 : 800, glide: 0.05, decay: 0.06, gain: 0.05 });
  c.click(out, t + 0.05, 3000, 0.1);
};

export const flashlight: Recipe = (c, out, t, cue) => {
  c.click(out, t, cue.variant === "on" ? 3000 : 2600, 0.55 * cue.gain);
  c.click(out, t + 0.03, 2200, 0.3 * cue.gain);
};

/**
 * Going down into a crouch or standing up (the crouch round): cloth and kit
 * shifting — a soft band of noise swept down (down) or up (up), a creak of
 * webbing, and going down a dull knee pad on the ground.
 */
export const rustle: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const down = cue.variant !== "up";
  // The cloth: a band of noise swept down as the body sinks, up as it rises.
  const f0 = (down ? 1700 : 1200) * wobble(0.1);
  c.burst(out, t, { type: "bandpass", freq: f0, freq1: down ? f0 * 0.55 : f0 * 1.7, q: 0.8, attack: 0.03, decay: 0.16, gain: 0.11 * g });
  c.burst(out, t + between(0.04, 0.07), { type: "highpass", freq: 3200, attack: 0.02, decay: 0.09, gain: 0.045 * g });
  // A creak of webbing, and going down a knee pad meeting the ground.
  c.click(out, t + between(0.05, 0.09), 1300, 0.08 * g, 0.012);
  if (down) c.burst(out, t + 0.14, { type: "lowpass", freq: 420, q: 0.7, attack: 0.004, decay: 0.06, gain: 0.26 * g });
};
