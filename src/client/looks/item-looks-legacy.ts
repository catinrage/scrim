/**
 * Dust Yard's arsenal, dressed (docs/design/foundation.md §3.10; P7a): the
 * looks of the sandbox's five weapons and three grenades, every number the
 * effects, the audio, the rig and the HUD had for them in their own tables
 * (GUN_LOOK, the shots' voices, CASING_DELAY, holdFor's tweaks, SPLASH_LOOK
 * …), gathered here by item. Their items are sim/content/items-legacy.ts.
 */
import type { RGB } from "../../core/math";
import type { SplashLook } from "../wall-splash";
import type { GrenadeLook, ItemLook, SoundLook } from "./types";

const BRASS: RGB = [0.88, 0.56, 0.16];
const SHELL: RGB = [0.62, 0.08, 0.06];

/** A faint share of a grenade's arc colour: its trail in flight. */
const TRAIL_SHARE = 0.22;
const trail = (c: RGB): RGB => [c[0] * TRAIL_SHARE, c[1] * TRAIL_SHARE, c[2] * TRAIL_SHARE];

/** Per gun: the Longshot's round tears the most out, a pellet only a spray of fine drops. */
const SPLASH: Readonly<Record<"rifle" | "pistol" | "sniper" | "shotgun", SplashLook>> = {
  rifle: { spread: 0.42, wound: 0.2, count: 120, size: 0.016, mist: 0.8, core: 0.55, drips: [2, 4], dripLength: [0.25, 0.8], dripWidth: 0.008, foot: 0.3, footChance: 1 },
  pistol: { spread: 0.4, wound: 0.16, count: 90, size: 0.014, mist: 0.7, core: 0.4, drips: [1, 3], dripLength: [0.2, 0.6], dripWidth: 0.007, foot: 0.24, footChance: 1 },
  sniper: { spread: 0.5, wound: 0.3, count: 200, size: 0.02, mist: 1, core: 1, drips: [4, 7], dripLength: [0.45, 1.25], dripWidth: 0.01, foot: 0.45, footChance: 1 },
  shotgun: { spread: 0.3, wound: 0.08, count: 18, size: 0.012, mist: 0.3, core: 0.1, drips: [0, 1], dripLength: [0.1, 0.35], dripWidth: 0.006, foot: 0.12, footChance: 0.4 },
};

/**
 * The shots (PLAN §3 "Shot"): Carbine mid, tight, quick; Scattergun wide and
 * low; Longshot a whip crack and rolling thunder; Sidearm snappy and small.
 * The body (band-passed noise, 300 Hz – 2 kHz) carries each gun's character
 * and most of its loudness; the thump adds weight underneath without owning
 * the peak, so a shot still punches on small speakers (measured:
 * tools/render-sounds.ts, docs/tracks/audio.md). Casings land, and pumps and
 * bolts are worked, this long after the shot.
 */
const CARBINE_SOUND: SoundLook = {
  shot: {
    crack: { freq: 2600, decay: 0.012, gain: 0.9 },
    body: { freq: 1250, to: 480, q: 0.8, decay: 0.1, gain: 2.4 },
    thump: { f0: 125, f1: 50, decay: 0.1, gain: 0.6 },
    tail: { freq: 950, to: 240, decay: 0.45, gain: 0.3 },
    action: { at: 0.032, freq: 3300, gain: 0.1 },
  },
  casing: "brass",
  casingDelay: 0.32,
  reload: { light: 1, bolt: "handle" },
  draw: "rifle",
};

const SCATTERGUN_SOUND: SoundLook = {
  shot: {
    crack: { freq: 1800, decay: 0.02, gain: 0.8, doubled: true },
    body: { freq: 600, to: 240, q: 0.6, decay: 0.24, gain: 2.6 },
    thump: { f0: 92, f1: 36, decay: 0.22, gain: 0.8 },
    tail: { freq: 700, to: 170, decay: 0.95, gain: 0.42 },
  },
  cycle: "pump",
  cycleDelay: 0.3,
  casing: "shell",
  casingDelay: 0.62,
  reload: { light: 1, bolt: "cycle" },
  draw: "rifle",
};

const LONGSHOT_SOUND: SoundLook = {
  shot: {
    crack: { freq: 4200, decay: 0.008, gain: 1.7 },
    body: { freq: 950, to: 340, q: 0.7, decay: 0.16, gain: 2.1 },
    thump: { f0: 80, f1: 32, decay: 0.22, gain: 0.9 },
    tail: { freq: 620, to: 150, decay: 1.25, gain: 0.46 },
    roll: { at: 0.28, freq: 420, decay: 1.05, gain: 0.22 },
  },
  cycle: "bolt",
  cycleDelay: 0.5,
  casing: "brass",
  casingDelay: 0.85,
  reload: { light: 1, bolt: "cycle" },
  draw: "rifle",
};

const SIDEARM_SOUND: SoundLook = {
  shot: {
    crack: { freq: 3100, decay: 0.009, gain: 0.8 },
    body: { freq: 1900, to: 800, q: 0.9, decay: 0.065, gain: 2.0 },
    thump: { f0: 190, f1: 90, decay: 0.05, gain: 0.3 },
    tail: { freq: 1400, to: 380, decay: 0.28, gain: 0.2 },
    action: { at: 0.026, freq: 3900, gain: 0.1 },
  },
  casing: "brass",
  casingDelay: 0.3,
  // A pistol's small parts click higher.
  reload: { light: 1.35, bolt: "slide" },
  draw: "pistol",
  clatter: 0.6,
};

export const CARBINE_LOOK: ItemLook = {
  id: "carbine",
  model: "carbine",
  hold: "rifle",
  reload: "mag-rifle",
  fire: "gun",
  gun: { flash: 0.36, stretch: 1.8, light: 1, reach: 6.5, kick: 0.1, shake: 0.035, casing: { width: 0.028, stretch: 1.4, color: BRASS, delay: 0 }, mag: { width: 0.05, stretch: 1.6 }, smoke: 2, tracer: 1, splash: SPLASH.rifle },
  sound: CARBINE_SOUND,
  icon: "carbine",
};

export const SCATTERGUN_LOOK: ItemLook = {
  id: "scattergun",
  model: "scattergun",
  hold: "rifle",
  holdOffset: { forward: 0.01, up: 0 },
  reload: "shell-tube",
  cycle: "pump",
  fire: "shotgun",
  gun: { flash: 0.48, stretch: 1.4, light: 1.5, reach: 8, kick: 0.3, shake: 0.14, casing: { width: 0.036, stretch: 1.5, color: SHELL, delay: 0.32 }, mag: null, smoke: 4, tracer: 0.6, splash: SPLASH.shotgun },
  sound: SCATTERGUN_SOUND,
  icon: "scattergun",
};

export const LONGSHOT_LOOK: ItemLook = {
  id: "longshot",
  model: "longshot",
  hold: "rifle",
  // A longer gun sits a little further forward and up on the shoulder.
  holdOffset: { forward: 0.02, up: 0.02 },
  reload: "bolt-right",
  cycle: "bolt",
  fire: "gun",
  gun: { flash: 0.42, stretch: 2.3, light: 1.6, reach: 9, kick: 0.38, shake: 0.18, casing: { width: 0.03, stretch: 2.0, color: BRASS, delay: 0.5 }, mag: { width: 0.045, stretch: 1.1 }, smoke: 4, tracer: 1.25, splash: SPLASH.sniper },
  sound: LONGSHOT_SOUND,
  icon: "longshot",
};

export const SIDEARM_LOOK: ItemLook = {
  id: "sidearm",
  model: "sidearm",
  hold: "pistol",
  reload: "mag-pistol",
  fire: "gun",
  gun: { flash: 0.27, stretch: 1.3, light: 0.7, reach: 5, kick: 0.07, shake: 0.025, casing: { width: 0.024, stretch: 0.9, color: BRASS, delay: 0 }, mag: { width: 0.04, stretch: 1.0 }, smoke: 1, tracer: 0.85, splash: SPLASH.pistol },
  sound: SIDEARM_SOUND,
  icon: "sidearm",
};

export const KNIFE_LOOK: ItemLook = {
  id: "knife",
  model: "knife",
  hold: "blade",
  reload: "none",
  fire: "melee",
  sound: { draw: "blade", clatter: 0.6 },
  icon: "knife",
};

/** A grenade's look: its size, which of the grenade shader's looks draws it, its arc's colour. */
function grenade(id: string, short: string, g: Omit<GrenadeLook, "trail">, bounce: "solid" | "hollow"): ItemLook {
  return {
    id,
    model: id,
    hold: "grenade",
    reload: "none",
    fire: "throw",
    grenade: { ...g, trail: trail(g.arc) },
    sound: { draw: "grenade", bounce },
    icon: id,
    short,
  };
}

/**
 * Thrown grenades are drawn this much larger than life: the size their sprites had (the arsenal scenario shows both);
 * the HE a little more, its round body reading smaller than the sprite's egg.
 */
const THROWN_SCALE = 1.62;
const HE_SCALE = 1.8;

// The HE's arc ends in a ring the size of its blast; a canister rings hollow.
export const HE_LOOK = grenade("he", "HE", { scale: HE_SCALE, half: 0.075, radius: 0.058, shader: 0, arc: [2.4, 1.2, 0.45], ring: 0.45 }, "solid");
export const FLASHBANG_LOOK = grenade("flash", "Flash", { scale: THROWN_SCALE, half: 0.085, radius: 0.042, shader: 1, arc: [2.2, 2.2, 2.4], ring: 0.3 }, "solid");
export const SMOKE_LOOK = grenade("smoke", "Smoke", { scale: THROWN_SCALE, half: 0.1, radius: 0.048, shader: 2, arc: [0.9, 1.9, 1.0], ring: 0.3 }, "hollow");

/** Today's eight, in the items' order. */
export const LEGACY_LOOKS: readonly ItemLook[] = [CARBINE_LOOK, SCATTERGUN_LOOK, LONGSHOT_LOOK, SIDEARM_LOOK, KNIFE_LOOK, HE_LOOK, FLASHBANG_LOOK, SMOKE_LOOK];
