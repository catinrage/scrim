/**
 * The Phase 3 arsenal's looks and kill-feed icons: SMGs: MAC-10, MP9, MP7, MP5-SD, UMP-45, P90, PP-Bizon.
 * The guns themselves are sim/content/arsenal/smgs.ts; their models are
 * smgs-models.ts. APPEND ONLY.
 *
 * Each has its own shot (a ShotVoice: crack, body, thump, tail, the action
 * cycling) — the MAC-10's buzz (a short, raspy body over an open bolt's
 * rattle, so 800 rounds a minute run into a saw), the MP9's crisp snap, the
 * MP7's high zip, the MP5-SD's whisper (no crack to speak of: a soft pfft
 * under its bolt's clack), the UMP-45's low .45 thump, the P90's sharp
 * crack, the Bizon's hollow knock —, its own flash, kick and casing (a 5.7
 * or 4.6 case is slim and long, a .45 fat and short), its dropped magazine
 * (the P90's long top magazine, the Bizon's helix), and an icon. All are
 * held like rifles (the compact ones out from the chest: their stocks do not
 * reach the shoulder); the MP5-SD fires in the suppressed style (no sparks, a
 * faint tracer) with a pinprick flash and no light (and its gun never fires a
 * bright tracer).
 */
import type { SplashLook } from "../../wall-splash";
import type { FireStyleId, GunLook, IconDef, ItemLook, ShotVoice } from "../types";

/** The casings' brass (linear RGB, as the Carbine's). */
const BRASS: readonly [number, number, number] = [0.88, 0.56, 0.16];

/** How a round's exit wound sprays the wall behind a body: the .45's big and slow, the 9 mm's, the PDW rounds' small and fast. */
const SPLASH: Readonly<Record<"heavy" | "nine" | "light", SplashLook>> = {
  heavy: { spread: 0.42, wound: 0.19, count: 110, size: 0.016, mist: 0.8, core: 0.5, drips: [2, 4], dripLength: [0.22, 0.75], dripWidth: 0.008, foot: 0.28, footChance: 1 },
  nine: { spread: 0.4, wound: 0.16, count: 95, size: 0.014, mist: 0.72, core: 0.42, drips: [1, 3], dripLength: [0.2, 0.62], dripWidth: 0.007, foot: 0.25, footChance: 1 },
  light: { spread: 0.38, wound: 0.13, count: 80, size: 0.013, mist: 0.68, core: 0.35, drips: [1, 2], dripLength: [0.18, 0.5], dripWidth: 0.0065, foot: 0.2, footChance: 0.8 },
};

/** A gun's shots: its flash, its light, its kick, its casing and magazine, its smoke and tracer, its exit wound. */
function gun(o: Omit<GunLook, "casing" | "mag" | "splash"> & { casing: [number, number]; mag: [number, number]; splash: keyof typeof SPLASH }): GunLook {
  const { casing, mag, splash, ...rest } = o;
  return { ...rest, casing: { width: casing[0], stretch: casing[1], color: BRASS, delay: 0 }, mag: { width: mag[0], stretch: mag[1] }, splash: SPLASH[splash] };
}

/** An SMG's look: held like a rifle, a magazine reload that ends on the charging handle, brass, a sling's rattle on the draw. */
function smg(id: string, g: GunLook, shot: ShotVoice, o: { light?: number; clatter?: number; forward?: number; up?: number; fire?: FireStyleId } = {}): ItemLook {
  return {
    id,
    model: id,
    hold: "rifle",
    ...(o.forward !== undefined || o.up !== undefined ? { holdOffset: { forward: o.forward ?? 0, up: o.up ?? 0 } } : {}),
    reload: "mag-rifle",
    fire: o.fire ?? "gun",
    gun: g,
    sound: { shot, casing: "brass", casingDelay: 0.3, reload: { light: o.light ?? 1.15, bolt: "handle" }, draw: "rifle", clatter: o.clatter ?? 0.8 },
    icon: id,
  };
}

/** The MAC-10's buzz: a raspy, short body and a doubled crack over the open bolt slamming home, so a burst runs together into a saw. */
const MAC10_SHOT: ShotVoice = {
  crack: { freq: 2200, decay: 0.007, gain: 0.5, doubled: true },
  body: { freq: 1250, to: 900, q: 2.2, decay: 0.045, gain: 3.1 },
  thump: { f0: 180, f1: 100, decay: 0.03, gain: 0.25 },
  tail: { freq: 1500, to: 600, decay: 0.16, gain: 0.12 },
  action: { at: 0.01, freq: 1900, gain: 0.3 },
};

/** The MP9's crisp 9 mm snap. */
const MP9_SHOT: ShotVoice = {
  crack: { freq: 3200, decay: 0.007, gain: 0.95 },
  body: { freq: 1900, to: 850, q: 1.0, decay: 0.06, gain: 2.1 },
  thump: { f0: 185, f1: 90, decay: 0.04, gain: 0.28 },
  tail: { freq: 1400, to: 420, decay: 0.24, gain: 0.18 },
  action: { at: 0.02, freq: 3800, gain: 0.13 },
};

/** The MP7's high, fast zip: the 4.6 mm's supersonic crack over a thin body. */
const MP7_SHOT: ShotVoice = {
  crack: { freq: 4400, decay: 0.006, gain: 1.25 },
  body: { freq: 2600, to: 1300, q: 1.3, decay: 0.05, gain: 2.0 },
  thump: { f0: 240, f1: 140, decay: 0.025, gain: 0.15 },
  tail: { freq: 2000, to: 700, decay: 0.2, gain: 0.14 },
  action: { at: 0.018, freq: 4400, gain: 0.1 },
};

/** The MP5-SD's whisper: hardly a crack, a soft pfft, and the bolt's clack louder than the shot. */
const MP5SD_SHOT: ShotVoice = {
  crack: { freq: 5200, decay: 0.004, gain: 0.1 },
  body: { freq: 1400, to: 500, q: 0.6, decay: 0.042, gain: 0.55 },
  thump: { f0: 95, f1: 60, decay: 0.028, gain: 0.1 },
  tail: { freq: 800, to: 250, decay: 0.08, gain: 0.04 },
  action: { at: 0.016, freq: 2600, gain: 0.26 },
};

/** The UMP-45's thump: a low, heavy .45 body and a deep punch under it. */
const UMP45_SHOT: ShotVoice = {
  crack: { freq: 1900, decay: 0.012, gain: 0.5 },
  body: { freq: 780, to: 290, q: 0.7, decay: 0.12, gain: 1.85 },
  thump: { f0: 100, f1: 40, decay: 0.14, gain: 0.78 },
  tail: { freq: 700, to: 180, decay: 0.5, gain: 0.24 },
  action: { at: 0.03, freq: 2700, gain: 0.1 },
};

/** The P90's sharp 5.7 crack: high, a touch tonal, a longer tail than the 9 mm guns. */
const P90_SHOT: ShotVoice = {
  crack: { freq: 3800, decay: 0.009, gain: 1.1 },
  body: { freq: 2100, to: 1000, q: 1.25, decay: 0.07, gain: 1.9 },
  thump: { f0: 160, f1: 80, decay: 0.045, gain: 0.26 },
  tail: { freq: 1500, to: 380, decay: 0.42, gain: 0.22 },
  action: { at: 0.02, freq: 3300, gain: 0.1 },
};

/** The Bizon's hollow knock: a mid body with a ring to it, a rounder thump. */
const BIZON_SHOT: ShotVoice = {
  crack: { freq: 2400, decay: 0.01, gain: 0.7 },
  body: { freq: 1000, to: 700, q: 2.4, decay: 0.09, gain: 2.1 },
  thump: { f0: 130, f1: 75, decay: 0.07, gain: 0.4 },
  tail: { freq: 1100, to: 300, decay: 0.3, gain: 0.2 },
  action: { at: 0.028, freq: 2900, gain: 0.15 },
};

export const MAC10_LOOK = smg(
  "mac10",
  gun({ flash: 0.3, stretch: 1.25, light: 0.85, reach: 5.5, kick: 0.06, shake: 0.03, casing: [0.026, 0.95], mag: [0.045, 2.0], smoke: 1, tracer: 0.9, splash: "heavy" }),
  MAC10_SHOT,
  { forward: 0.07, up: 0.02, clatter: 0.7 },
);
export const MP9_LOOK = smg(
  "mp9",
  gun({ flash: 0.27, stretch: 1.4, light: 0.75, reach: 5.2, kick: 0.05, shake: 0.022, casing: [0.024, 0.9], mag: [0.04, 1.6], smoke: 1, tracer: 0.85, splash: "nine" }),
  MP9_SHOT,
  { forward: 0.03, up: 0.01, clatter: 0.7 },
);
export const MP7_LOOK = smg(
  "mp7",
  gun({ flash: 0.25, stretch: 1.6, light: 0.7, reach: 5, kick: 0.045, shake: 0.02, casing: [0.02, 1.25], mag: [0.036, 1.6], smoke: 1, tracer: 0.8, splash: "light" }),
  MP7_SHOT,
  { forward: 0.02 },
);
// Through its can (the suppressed style: no sparks, a faint tracer): a pinprick of flash, no light at all.
export const MP5SD_LOOK = smg(
  "mp5sd",
  gun({ flash: 0.085, stretch: 0.6, light: 0, reach: 1.5, kick: 0.04, shake: 0.014, casing: [0.024, 0.9], mag: [0.042, 1.7], smoke: 1, tracer: 0.55, splash: "nine" }),
  MP5SD_SHOT,
  { light: 1.1, fire: "suppressed" },
);
export const UMP45_LOOK = smg(
  "ump45",
  gun({ flash: 0.33, stretch: 1.5, light: 0.95, reach: 6, kick: 0.08, shake: 0.032, casing: [0.027, 0.95], mag: [0.048, 1.5], smoke: 2, tracer: 1, splash: "heavy" }),
  UMP45_SHOT,
  { light: 1.05 },
);
export const P90_LOOK = smg(
  "p90",
  gun({ flash: 0.28, stretch: 1.7, light: 0.8, reach: 5.5, kick: 0.05, shake: 0.022, casing: [0.021, 1.25], mag: [0.04, 3.2], smoke: 1, tracer: 0.85, splash: "light" }),
  P90_SHOT,
);
export const BIZON_LOOK = smg(
  "bizon",
  gun({ flash: 0.3, stretch: 1.5, light: 0.8, reach: 5.5, kick: 0.05, shake: 0.024, casing: [0.024, 0.9], mag: [0.058, 2.6], smoke: 1, tracer: 0.85, splash: "nine" }),
  BIZON_SHOT,
);

export const SMGS_LOOKS: readonly ItemLook[] = [MAC10_LOOK, MP9_LOOK, MP7_LOOK, MP5SD_LOOK, UMP45_LOOK, P90_LOOK, BIZON_LOOK];

/** An axis-aligned box in the icon frame. */
const R = (x: number, y: number, w: number, h: number): string => `M${x} ${y}h${w}v${h}h${-w}z`;

/**
 * The kill-feed icons: side views, muzzle right, in the 64 × 20 frame — the
 * MAC-10 a stubby box with its strap, the MP9 its two grips, the MP7 its
 * sloped nose and flip sights, the MP5-SD its long suppressor, the UMP-45 its
 * straight magazine, the P90 its magazine on top and thumbhole, the Bizon its
 * ribbed helix under the barrel.
 */
export const SMGS_ICONS: readonly IconDef[] = [
  {
    id: "mac10",
    path: [
      R(17.6, 4.6, 2.6, 8.6),
      R(20.2, 4.2, 26, 7.4),
      R(21, 3, 1.6, 1.2),
      R(43.8, 2.8, 1.8, 1.4),
      R(37.2, 2.6, 3.2, 1.6),
      R(46.2, 6.6, 4.6, 2.6),
      R(50.8, 7, 1.4, 1.8),
      "M24.6 11.6H30.6L30.2 19.6H25.2Z",
      "M30.6 11.6H36.4V15.6H35V13H30.6Z",
      "M43.6 11.6Q45.4 17.8 40.4 17.6Q37.2 17.4 38.4 11.6H39.8Q39.2 15.8 40.6 16Q43.4 16.2 42.2 11.6Z",
    ].join(""),
  },
  {
    id: "mp9",
    path: [
      R(8.6, 5.2, 2.2, 9),
      R(10.8, 5.8, 11.6, 1.4),
      "M10.8 13.2L22.4 11.6V13L10.8 14.6Z",
      R(22.4, 4.6, 21.6, 6),
      R(23.4, 3.4, 19.6, 1.2),
      R(21.4, 3.2, 2, 1.4),
      R(26, 10.6, 19.4, 2.6),
      "M44 5.6L48.4 6.6V10.6H44Z",
      R(48.4, 7, 6.2, 2.2),
      "M26.6 13.2H31.2L29.8 19.6H25.2Z",
      "M41.2 13.2H45L45.6 19H41.8Z",
      R(31.2, 16.2, 10, 1.2),
    ].join(""),
  },
  {
    id: "mp7",
    path: [
      R(7.4, 6, 2.4, 8),
      R(9.8, 9, 12.8, 1.3),
      R(22.6, 4.6, 22, 6.6),
      R(23.4, 3.4, 26, 1.2),
      R(25.4, 1.8, 2.2, 1.6),
      R(46.6, 1.8, 1.8, 1.6),
      R(23, 11.2, 25.4, 2.4),
      "M44.6 4.6L50.8 7.4V11.2H44.6Z",
      R(50.8, 7.8, 3, 2),
      R(53.8, 7.2, 3.6, 3.2),
      "M25.8 13.6H30.4L28.4 19.6H23.8Z",
      "M45.2 13.6H48.8L49.2 19.2H45.6Z",
      R(30.4, 16.4, 14.8, 1.1),
    ].join(""),
  },
  {
    id: "mp5sd",
    path: [
      R(2.6, 5, 2.6, 9.6),
      R(5.2, 6.4, 12.8, 1.3),
      R(5.2, 10.8, 12.8, 1.3),
      "M18 7Q18 4.8 20.2 4.8H38V12.6H18Z",
      "M19.2 4.8A1.8 1.8 0 0 1 22.8 4.8Z",
      R(38, 4.4, 11.4, 8.6),
      "M49.4 5H60.2Q61.8 5 61.8 6.6V10.8Q61.8 12.4 60.2 12.4H49.4Z",
      R(38, 2.8, 10.4, 1.6),
      R(46.4, 1.2, 2.2, 1.6),
      "M20.4 12.6H25L23.4 19.2H18.8Z",
      "M28 12.6H32.6Q33.2 16.2 35.6 19L31.4 19.8Q28.8 16.6 28 12.6Z",
      R(25, 15.6, 3, 1),
    ].join(""),
  },
  {
    id: "ump45",
    path: [
      R(5, 4.8, 2.6, 10.4),
      R(7.6, 5.4, 13.6, 1.8),
      "M7.6 13.6L21.2 12V13.6L7.6 15.2Z",
      R(21.2, 4.4, 27, 7.8),
      R(22, 3.2, 27.4, 1.2),
      R(24, 1.6, 2.8, 1.6),
      R(47.4, 1.8, 1.8, 1.4),
      "M48.2 4.4H53.2V11.2H48.2Z",
      R(53.2, 6.8, 5.8, 2.4),
      "M23 12.2H27.6L26 18.8H21.4Z",
      R(30.8, 12.2, 4.8, 7.6),
      R(27.6, 15.4, 3.2, 1),
    ].join(""),
  },
  {
    id: "p90",
    path: [
      R(15, 2.4, 35.6, 2.6),
      R(38.6, 0.4, 10.8, 1.6),
      "M8 6.6Q8 5.4 9.2 5.4H49.6L54.2 7.8V10.8H8Z",
      "M8 10.8H30.2Q29.8 14.8 25.8 14.8H10Q8 14.8 8 12.8Z",
      "M30.2 10.8H34.8L34.2 17.2H30.8Z",
      "M42.4 10.8H47.8L45.8 17.2H42Z",
      R(30.6, 17.2, 16, 1.8),
      R(54.2, 8, 3, 2),
      R(57.2, 7.5, 2.6, 3),
    ].join(""),
  },
  {
    id: "bizon",
    path: [
      R(3.4, 5, 2.6, 9.6),
      R(6, 5.6, 13.4, 1.4),
      "M6 12.8L19.4 10.4V11.8L6 14.2Z",
      R(19.4, 4.8, 17.8, 7),
      R(19.4, 3.4, 15, 1.4),
      R(34.8, 2.4, 2.4, 2.4),
      R(37.2, 4.6, 8, 3.8),
      R(45.2, 5.6, 11.4, 1.8),
      R(50.8, 2.8, 2, 2.8),
      R(56.6, 5, 3.8, 3),
      ...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => R(26.6 + k * 3.4, 11.8, 3, 5.4)),
      "M53.8 11.8Q55.8 11.8 55.8 14.5Q55.8 17.2 53.8 17.2Z",
      "M21 11.8H25.4L23.6 18.8H19.4Z",
    ].join(""),
  },
];
