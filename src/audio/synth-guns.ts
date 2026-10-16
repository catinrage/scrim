/**
 * Weapon sounds, one character per gun (PLAN §3 "Shot": transient, body,
 * thump, tail), plus the knife, the pump / bolt cycle, dry fire, reload
 * keyframes and drawing a weapon. The wall echoes are added by the engine
 * (delayed copies of the whole shot); distance darkens and delays it.
 *
 * Every gun's character is its look's (client/looks SoundLook): its shot is
 * a ShotVoice (a parameter set the recipe plays), its cycle a pump or a bolt,
 * its reload's clicks light or not and its last stage a charging handle, a
 * slide or the cycle, its draw a rifle's, a pistol's, a blade's or a grenade's.
 */
import { lookOf, type ShotVoice, type SoundLook } from "../client/looks";
import type { AudioCore } from "./engine";
import { batonFlick } from "./synth-baton";
import { coverSlam } from "./synth-heavy";
import { between, wobble, type Recipe } from "./synth-kit";
import { loadSound } from "./synth-launchers";
import { reloadSounds } from "./reload-sounds";

/** The sound look of the item a cue is about (undefined: none, or an item without a look). */
const soundOf = (item: string | null): SoundLook | undefined => lookOf(item)?.sound;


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

/** A gun's shot: its look's voice in the mode it fired in (nothing for an item without one). */
export const shot: Recipe = (c, out, t, cue) => {
  const voice = lookOf(cue.weapon, cue.mode)?.sound.shot;
  if (voice) shotLayers(c, out, t, voice, cue.gain);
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

/** A pump (chk-chk), or a bolt (up, back, forward, down): the look's cycle, in its own tone (`cycleTone`). */
function cycleSound(c: AudioCore, out: AudioNode, t: number, weapon: string | null, g: number): void {
  const sound = soundOf(weapon);
  const p = sound?.cycleTone?.pitch ?? 1;
  const w = sound?.cycleTone?.weight ?? 1;
  if (sound?.cycle === "pump") {
    c.burst(out, t, { freq: 1500 * p, q: 2, attack: 0.003, decay: 0.045, gain: 0.34 * g });
    c.click(out, t + 0.012, 2800 * p, 0.22 * g);
    c.burst(out, t + 0.15, { freq: 1900 * p, q: 2, attack: 0.003, decay: 0.04, gain: 0.38 * g });
    c.tone(out, t + 0.155, { f0: 190 * p, f1: 120 * p, decay: 0.05, gain: 0.2 * g * w });
    c.click(out, t + 0.16, 3300 * p, 0.25 * g);
    return;
  }
  c.click(out, t, 2400 * p, 0.22 * g);
  c.burst(out, t + 0.05, { freq: 1400 * p, freq1: 1100 * p, q: 3, attack: 0.01, decay: 0.07, gain: 0.14 * g });
  c.burst(out, t + 0.17, { freq: 1500 * p, freq1: 1800 * p, q: 3, attack: 0.01, decay: 0.06, gain: 0.14 * g });
  c.click(out, t + 0.26, 3000 * p, 0.3 * g);
  c.tone(out, t + 0.262, { f0: 520 * p, f1: 380 * p, decay: 0.04, gain: 0.14 * g * w });
}

export const cycle: Recipe = (c, out, t, cue) => cycleSound(c, out, t, cue.weapon, cue.gain);

/** The hammer falling on nothing. */
export const dryfire: Recipe = (c, out, t, cue) => {
  c.click(out, t, 3600 * wobble(0.03), 0.34 * cue.gain, 0.006, 3);
  c.tone(out, t, { f0: 900, f1: 700, decay: 0.02, gain: 0.08 * cue.gain });
};

/**
 * A reload's stage: its recorded clips at the animation's moments (audio/reload-sounds.ts), or — until they are decoded,
 * or for an item without — its keyframes synthesised: start (a rustle), magOut, magIn, shell, bolt (charging handle,
 * slide, bolt, pump).
 */
export const reload: Recipe = (c, out, t, cue) => {
  if (reloadSounds.schedule(out, t, cue.weapon, cue.variant, cue.gain, cue.source)) return;
  const g = cue.gain;
  // A launcher's reload sounds as its own (its look's `load`: audio/synth-launchers.ts).
  const load = soundOf(cue.weapon)?.load;
  if (load) {
    loadSound(c, out, t, cue, load);
    return;
  }
  // A pistol's small parts click higher (its look's `light`).
  const light = soundOf(cue.weapon)?.reload?.light ?? 1;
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

/** The reload's last stage, as the look says: the pump or bolt cycled, a slide released, a cylinder shut, or a charging handle. */
function boltSound(c: AudioCore, out: AudioNode, t: number, weapon: string | null, g: number): void {
  const bolt = soundOf(weapon)?.reload?.bolt;
  if (bolt === "cycle") {
    cycleSound(c, out, t, weapon, g);
    return;
  }
  if (bolt === "cover") {
    // A machine gun's feed cover slammed shut on its fresh belt (synth-heavy.ts).
    coverSlam(c, out, t, g);
    return;
  }
  if (bolt === "cylinder") {
    // A revolver's cylinder snapped shut: a solid, ringing clack.
    c.click(out, t, 2900, 0.46 * g, 0.018);
    c.tone(out, t, { f0: 560, f1: 400, decay: 0.05, gain: 0.22 * g });
    c.ring(out, t + 0.003, 3100, [1, 2.2, 3.5], 0.12, 0.04 * g);
    return;
  }
  if (bolt === "slide") {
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

/** Drawing a weapon (its look's draw): sling and rattle for a rifle, holster leather for a pistol, a steel shing for a blade, a grenade off the belt. */
export const draw: Recipe = (c, out, t, cue) => {
  const g = cue.gain;
  const style = soundOf(cue.weapon)?.draw;
  // A baton flicked open (audio/synth-baton.ts).
  if (style === "baton") return batonFlick(c, out, t, g);
  if (style === "blade") {
    c.burst(out, t, { type: "highpass", freq: 4800, freq1: 7000, q: 1, attack: 0.03, decay: 0.2, gain: 0.18 * g });
    c.ring(out, t + 0.05, 3100 * wobble(0.02), [1, 2.4, 3.9], 0.4, 0.05 * g);
    return;
  }
  if (style === "pistol") {
    c.burst(out, t, { freq: 900, freq1: 1400, q: 1.2, attack: 0.04, decay: 0.12, gain: 0.2 * g });
    c.click(out, t + 0.15, 3000, 0.35 * g);
    return;
  }
  if (style === "grenade") {
    c.burst(out, t, { type: "lowpass", freq: 1500, q: 0.6, attack: 0.03, decay: 0.1, gain: 0.08 * g });
    c.ring(out, t + 0.08, 2600, [1, 2.2], 0.1, 0.06 * g);
    return;
  }
  c.burst(out, t, { type: "lowpass", freq: 1700, q: 0.5, attack: 0.04, decay: 0.16, gain: 0.1 * g });
  for (let i = 0; i < 3; i++) c.click(out, t + 0.04 + i * between(0.03, 0.05), between(2000, 3000), 0.08 * g);
  c.click(out, t + 0.22, 2500, 0.3 * g, 0.018);
  c.tone(out, t + 0.22, { f0: 480, f1: 360, decay: 0.05, gain: 0.14 * g });
};
