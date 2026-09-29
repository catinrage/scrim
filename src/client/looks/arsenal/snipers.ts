/**
 * The Phase 3 arsenal's looks and kill-feed icons: Snipers: SSG 08, AWP, G3SG1, SCAR-20.
 * The guns themselves are sim/content/arsenal/snipers.ts; their models are
 * snipers-models.ts. APPEND ONLY.
 *
 * Snipers flash long (a tongue of flame out of a brake or a hider, `stretch`
 * well past a rifle's), throw a bright tracer every round (every other for the
 * auto-snipers), kick the camera hard and spray the wall behind a body. The
 * bolt-actions work their bolt after each shot (the rig's `bolt` cycle; the
 * casing flies as the bolt comes back) and reload with the firing hand on the
 * bolt (`bolt-right`); the auto-snipers eject at once and end a reload on the
 * charging handle — the G3's, far forward on its cocking tube: the HK slap.
 * Their voices (audio/synth-guns.ts plays a ShotVoice): the AWP's thunder (the
 * biggest crack, body and roll of the game), the SSG 08's whip crack, the
 * auto-snipers' heavy 7.62 bark with their action's clack right after.
 */
import type { SplashLook } from "../../wall-splash";
import type { GunLook, IconDef, ItemLook, SoundLook } from "../types";

/** A casing's albedo (GunLook's). */
type RGB = NonNullable<GunLook["casing"]>["color"];

/** Icon shapes (the kill feed's 64 × 20 frame, filled even-odd: a shape inside another is a hole in it). */
const n = (v: number): number => Math.round(v * 100) / 100;
const R = (x: number, y: number, w: number, h: number): string => `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}z`;
const circle = (x: number, y: number, r: number): string => `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0z`;

const BRASS: RGB = [0.88, 0.56, 0.16];

/** A sniper's exit wound (the Longshot's), and the auto-snipers' a little less. */
const SPLASH: Readonly<Record<"magnum" | "sniper" | "auto", SplashLook>> = {
  magnum: { spread: 0.52, wound: 0.32, count: 220, size: 0.021, mist: 1, core: 1, drips: [4, 8], dripLength: [0.5, 1.35], dripWidth: 0.011, foot: 0.48, footChance: 1 },
  sniper: { spread: 0.5, wound: 0.28, count: 190, size: 0.02, mist: 1, core: 0.95, drips: [4, 7], dripLength: [0.45, 1.2], dripWidth: 0.01, foot: 0.44, footChance: 1 },
  auto: { spread: 0.46, wound: 0.24, count: 150, size: 0.018, mist: 0.9, core: 0.75, drips: [3, 5], dripLength: [0.3, 1.0], dripWidth: 0.009, foot: 0.36, footChance: 1 },
};

// ------------------------------------------------------------------- sounds

const SSG08_SOUND: SoundLook = {
  shot: {
    // A whip crack: the sharpest transient of the rifles, a lighter body, a short roll.
    crack: { freq: 5200, decay: 0.006, gain: 1.9 },
    body: { freq: 1350, to: 520, q: 0.85, decay: 0.1, gain: 2.15 },
    thump: { f0: 110, f1: 44, decay: 0.13, gain: 0.7 },
    tail: { freq: 820, to: 220, decay: 0.95, gain: 0.36 },
    roll: { at: 0.2, freq: 520, decay: 0.75, gain: 0.14 },
  },
  cycle: "bolt",
  cycleDelay: 0.5,
  // A light bolt: higher, quicker to the ear.
  cycleTone: { pitch: 1.18, weight: 0.8 },
  casing: "brass",
  casingDelay: 0.85,
  reload: { light: 1.05, bolt: "cycle" },
  draw: "rifle",
};

const AWP_SOUND: SoundLook = {
  shot: {
    // The thunder: the loudest crack and the deepest punch of any gun, a long tail and a second roll far behind it.
    crack: { freq: 3900, decay: 0.01, gain: 2.0 },
    body: { freq: 820, to: 260, q: 0.65, decay: 0.21, gain: 2.35 },
    thump: { f0: 66, f1: 26, decay: 0.3, gain: 1.15 },
    tail: { freq: 540, to: 120, decay: 1.55, gain: 0.54 },
    roll: { at: 0.32, freq: 360, decay: 1.4, gain: 0.34 },
  },
  cycle: "bolt",
  cycleDelay: 0.5,
  // A heavy bolt: lower, weightier.
  cycleTone: { pitch: 0.84, weight: 1.45 },
  casing: "brass",
  casingDelay: 0.9,
  reload: { light: 0.92, bolt: "cycle" },
  draw: "rifle",
  clatter: 1.2,
};

/** The auto-snipers: a heavy 7.62 bark, their action clacking home right after. */
const autoSound = (tune: number, action: number): SoundLook => ({
  shot: {
    crack: { freq: 3500 * tune, decay: 0.01, gain: 1.25 },
    body: { freq: 1020 * tune, to: 380, q: 0.75, decay: 0.14, gain: 2.3 },
    thump: { f0: 94, f1: 38, decay: 0.16, gain: 0.82 },
    tail: { freq: 730, to: 190, decay: 1.0, gain: 0.4 },
    roll: { at: 0.24, freq: 460, decay: 0.8, gain: 0.15 },
    action: { at: 0.03, freq: action, gain: 0.15 },
  },
  casing: "brass",
  casingDelay: 0.34,
  reload: { light: 1, bolt: "handle" },
  draw: "rifle",
});

// -------------------------------------------------------------------- looks

export const SSG08_LOOK: ItemLook = {
  id: "ssg08",
  model: "ssg08",
  hold: "rifle",
  holdOffset: { forward: 0.015, up: 0.015 },
  reload: "bolt-right",
  cycle: "bolt",
  fire: "gun",
  gun: { flash: 0.36, stretch: 2.5, light: 1.3, reach: 8, kick: 0.3, shake: 0.13, casing: { width: 0.027, stretch: 1.9, color: BRASS, delay: 0.5 }, mag: { width: 0.042, stretch: 1.3 }, smoke: 3, tracer: 1.1, splash: SPLASH.sniper },
  sound: SSG08_SOUND,
  icon: "ssg08",
  rack: 1,
};

export const AWP_LOOK: ItemLook = {
  id: "awp",
  model: "awp",
  hold: "rifle",
  // The longest gun sits furthest forward and up on the shoulder.
  holdOffset: { forward: 0.03, up: 0.025 },
  reload: "bolt-right",
  cycle: "bolt",
  fire: "gun",
  gun: { flash: 0.5, stretch: 3.1, light: 1.9, reach: 10, kick: 0.46, shake: 0.23, casing: { width: 0.032, stretch: 2.3, color: BRASS, delay: 0.52 }, mag: { width: 0.046, stretch: 1.1 }, smoke: 5, tracer: 1.5, splash: SPLASH.magnum },
  sound: AWP_SOUND,
  icon: "awp",
  rack: 1,
};

export const G3SG1_LOOK: ItemLook = {
  id: "g3sg1",
  model: "g3sg1",
  hold: "rifle",
  holdOffset: { forward: 0.015, up: 0.01 },
  reload: "mag-rifle",
  fire: "gun",
  gun: { flash: 0.4, stretch: 2.2, light: 1.4, reach: 8, kick: 0.2, shake: 0.08, casing: { width: 0.028, stretch: 1.9, color: BRASS, delay: 0 }, mag: { width: 0.05, stretch: 1.5 }, smoke: 3, tracer: 1.05, splash: SPLASH.auto },
  sound: autoSound(0.94, 2500),
  icon: "g3sg1",
  rack: 1,
};

export const SCAR20_LOOK: ItemLook = {
  id: "scar20",
  model: "scar20",
  hold: "rifle",
  holdOffset: { forward: 0.012, up: 0.01 },
  reload: "mag-rifle",
  fire: "gun",
  gun: { flash: 0.38, stretch: 2.3, light: 1.35, reach: 8, kick: 0.18, shake: 0.075, casing: { width: 0.028, stretch: 1.9, color: BRASS, delay: 0 }, mag: { width: 0.048, stretch: 1.4 }, smoke: 3, tracer: 1.05, splash: SPLASH.auto },
  sound: autoSound(1.06, 3100),
  icon: "scar20",
  rack: 1,
};

export const SNIPERS_LOOKS: readonly ItemLook[] = [SSG08_LOOK, AWP_LOOK, G3SG1_LOOK, SCAR20_LOOK];

// -------------------------------------------------------------------- icons

export const SNIPERS_ICONS: readonly IconDef[] = [
  {
    // A skeleton stock (the sand through its frame), a slim scope, a long thin barrel and its brake.
    id: "ssg08",
    path: [
      "M1 6.4H15.5V12L13.5 13.4L3 14.2V15.6H1ZM3.4 8.4H13.2V11.4L3.4 12.3Z",
      R(5, 5, 7, 1.4),
      R(15.5, 7.6, 13.5, 3.4),
      "M17.4 11H21.2L19.6 16.8H15.8Z",
      R(22.6, 11, 3.2, 1.8),
      R(29, 8.3, 10, 2.6),
      R(39, 9, 20.4, 1),
      R(59.4, 8.3, 3.2, 2.4),
      R(16.6, 3, 2.4, 3.4),
      R(19, 3.7, 11.6, 1.9),
      R(30.6, 3.2, 2.8, 2.9),
      R(22, 5.6, 2.2, 2),
      R(26.8, 5.6, 2.2, 2),
    ].join(""),
  },
  {
    // The thumbhole stock and its monopod, the big scope, the long heavy barrel and its fat brake.
    id: "awp",
    path: [
      "M1 5.4H5.2L6.6 6.2H16.6V11.4L15.6 17.2H12.2L12.5 13.8H7.6L5.8 15.8H1ZM7.4 8.4H12.8V11.8H7.4Z",
      R(3, 15.8, 1.3, 2.4),
      R(16.6, 7.2, 12, 4.2),
      circle(18.6, 12.6, 1.15),
      R(22, 11.4, 3.6, 2.2),
      R(28.6, 7.8, 14, 3.6),
      R(42.6, 8.5, 15.6, 2),
      R(58.2, 7.7, 4.4, 3.6),
      R(15.4, 1.6, 2.8, 4.6),
      R(18.2, 2.4, 13.8, 2.6),
      R(32, 1.2, 4.6, 5.2),
      R(21, 5, 2.6, 2.2),
      R(27.2, 5, 2.6, 2.2),
    ].join(""),
  },
  {
    // The classic lines: a long stock and its cheek pad, the drum sight, the scope on its claw mount, the vented
    // handguard under the cocking tube, the hooded front sight, a straight magazine canted forward, the hider.
    id: "g3sg1",
    path: [
      "M1 6.8H15.4V11.6L2.6 14.2H1Z",
      R(3.5, 5.4, 8, 1.4),
      R(15.4, 7.2, 12.6, 4),
      circle(16.2, 6.2, 1),
      "M17.6 11.2H21.6L20 16.8H16.2Z",
      "M23.2 11.2H27L27.9 17.8H24.2Z",
      "M28 8.6H39V11.6H28ZM30 9.6H31.4V10.6H30ZM32.8 9.6H34.2V10.6H32.8ZM35.6 9.6H37V10.6H35.6Z",
      R(28, 6.6, 13.5, 2),
      R(41.5, 5.4, 1.8, 3.2),
      R(39, 8.9, 18.5, 1.3),
      R(57.5, 8.3, 4.5, 2.5),
      R(17.4, 1.6, 2.6, 3.6),
      R(20, 2.2, 10, 2.4),
      R(30, 1.4, 3, 4),
      R(21.5, 4.6, 6, 2.6),
    ].join(""),
  },
  {
    // Modern rails: an angular stock, the long flat upper with its rail, a straight magazine, the hider, the scope.
    id: "scar20",
    path: [
      "M1 6.8H6L7.5 7.8H14.5V11.6H9.2L6 14H1ZM7.6 9.6H12.4L9.4 11Z",
      R(14.5, 7.2, 1.8, 4.6),
      R(16.3, 6.6, 26, 3.4),
      ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => R(16.8 + i * 2.35, 5.7, 1.5, 0.9)),
      R(16.3, 10, 12, 1.8),
      "M18 11.8H22L20.4 17.4H16.6Z",
      R(24.4, 11.8, 3.6, 6.4),
      R(30, 10, 12.3, 1.4),
      R(42.3, 7.9, 15, 1.4),
      R(57.3, 7.3, 4.8, 2.6),
      R(18, 1, 2.6, 3.8),
      R(20.6, 1.6, 10, 2.4),
      R(30.6, 0.6, 3.2, 4.2),
      R(22.5, 4, 2, 1.6),
      R(27.5, 4, 2, 1.6),
    ].join(""),
  },
];
