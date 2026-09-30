/**
 * The Phase 3 arsenal's looks and kill-feed icons: Rifles: Galil AR, FAMAS, AK-47, M4A4, M4A1-S, SG 553, AUG, FN F2000.
 * The guns themselves are sim/content/arsenal/rifles.ts; their models are
 * rifles-models.ts. APPEND ONLY.
 *
 * Each rifle's own muzzle flash, light, kick and smoke, casings, dropped
 * magazine, tracer and exit wound (its GunLook), its reload and hold, its
 * shot's voice (a ShotVoice: audio/synth-guns.ts plays it) and its icon — a
 * side-view silhouette, muzzle to the right, in the kill feed's 64 × 20 frame.
 */
import type { SplashLook } from "../../wall-splash";
import type { GunLook, IconDef, ItemLook, ShotVoice, SoundLook } from "../types";

/** A linear colour (core/math RGB). */
type RGB = [number, number, number];

const BRASS: RGB = [0.88, 0.56, 0.16];
/** Lacquered steel cases (7.62 × 39 mm): a dull olive-grey, not brass. */
const STEEL_CASE: RGB = [0.36, 0.33, 0.22];

/** A rifle round's exit wound (the Carbine's), and the AK's heavier one. */
const RIFLE_SPLASH: SplashLook = { spread: 0.42, wound: 0.2, count: 120, size: 0.016, mist: 0.8, core: 0.55, drips: [2, 4], dripLength: [0.25, 0.8], dripWidth: 0.008, foot: 0.3, footChance: 1 };
const HEAVY_SPLASH: SplashLook = { spread: 0.46, wound: 0.24, count: 145, size: 0.018, mist: 0.85, core: 0.68, drips: [3, 5], dripLength: [0.3, 0.95], dripWidth: 0.009, foot: 0.34, footChance: 1 };

/** A rifle's gun look: `o` over the Carbine's numbers. */
const gun = (o: Partial<GunLook>): GunLook => ({
  flash: 0.36,
  stretch: 1.8,
  light: 1,
  reach: 6.5,
  kick: 0.1,
  shake: 0.035,
  casing: { width: 0.028, stretch: 1.4, color: BRASS, delay: 0 },
  mag: { width: 0.05, stretch: 1.6 },
  smoke: 2,
  tracer: 1,
  splash: RIFLE_SPLASH,
  ...o,
});

/** A rifle's sounds: its shot's voice, brass landing, the charging handle to end a reload, a rifle's draw. */
const sound = (shot: ShotVoice, casingDelay = 0.32): SoundLook => ({ shot, casing: "brass", casingDelay, reload: { light: 1, bolt: "handle" }, draw: "rifle" });

/**
 * The voices (PLAN §3 "Shot"): the body — band-passed noise sweeping down — carries each gun's character and
 * most of its loudness, the crack its edge, the thump its weight, the tail the air answering, the action the
 * bolt carrier slamming home (tools/render-sounds.ts renders them; docs/tracks/audio.md).
 */
const VOICE = {
  // The AK: a harsh, heavy crack — low, broad and raspy, its slant brake doubling the report, a long boom behind it,
  // the heavy carrier clunking home.
  ak47: {
    crack: { freq: 1900, decay: 0.022, gain: 1.3, doubled: true },
    body: { freq: 880, to: 290, q: 0.5, decay: 0.16, gain: 2.8 },
    thump: { f0: 95, f1: 38, decay: 0.14, gain: 0.86 },
    tail: { freq: 780, to: 170, decay: 0.72, gain: 0.43 },
    action: { at: 0.045, freq: 2050, gain: 0.2 },
  },
  // The M4A4: a snappy bark — a sharp snap, a tight bright body, quick to die, little low end.
  m4a4: {
    crack: { freq: 3400, decay: 0.007, gain: 1.12 },
    body: { freq: 1800, to: 760, q: 1.15, decay: 0.068, gain: 2.5 },
    thump: { f0: 160, f1: 76, decay: 0.055, gain: 0.36 },
    tail: { freq: 1200, to: 320, decay: 0.36, gain: 0.24 },
    action: { at: 0.026, freq: 3800, gain: 0.14 },
  },
  // The M4A1-S: a suppressed thump — a soft "pfft" and a low knock, hardly a tail; its bolt clacks louder than the shot.
  m4a1s: {
    crack: { freq: 4200, decay: 0.003, gain: 0.07 },
    body: { freq: 650, to: 280, q: 1.5, decay: 0.05, gain: 0.55 },
    thump: { f0: 100, f1: 45, decay: 0.065, gain: 0.24 },
    tail: { freq: 500, to: 160, decay: 0.16, gain: 0.045 },
    action: { at: 0.024, freq: 3100, gain: 0.19 },
  },
  // The M4A1-S with its can off: an M4's bark, a shade rounder than the M4A4's.
  m4a1sBare: {
    crack: { freq: 3200, decay: 0.008, gain: 1.08 },
    body: { freq: 1700, to: 700, q: 1.05, decay: 0.074, gain: 2.45 },
    thump: { f0: 150, f1: 68, decay: 0.062, gain: 0.42 },
    tail: { freq: 1150, to: 300, decay: 0.38, gain: 0.25 },
    action: { at: 0.027, freq: 3600, gain: 0.13 },
  },
  // The Galil: an AK's action with a lighter round — mid-pitched, rattly.
  galil: {
    crack: { freq: 2300, decay: 0.014, gain: 1.0 },
    body: { freq: 1100, to: 400, q: 0.7, decay: 0.12, gain: 2.5 },
    thump: { f0: 115, f1: 46, decay: 0.1, gain: 0.66 },
    tail: { freq: 900, to: 220, decay: 0.52, gain: 0.33 },
    action: { at: 0.036, freq: 2600, gain: 0.17 },
  },
  // The FAMAS: fast, high and sharp — a quick clipped bark.
  famas: {
    crack: { freq: 3600, decay: 0.008, gain: 1.0 },
    body: { freq: 1900, to: 800, q: 1.2, decay: 0.06, gain: 2.2 },
    thump: { f0: 170, f1: 75, decay: 0.055, gain: 0.4 },
    tail: { freq: 1300, to: 360, decay: 0.32, gain: 0.22 },
    action: { at: 0.02, freq: 4200, gain: 0.1 },
  },
  // The SG 553: a crisp, heavier crack, and a boom that rolls on.
  sg553: {
    crack: { freq: 3700, decay: 0.011, gain: 1.2 },
    body: { freq: 1250, to: 420, q: 0.8, decay: 0.11, gain: 2.5 },
    thump: { f0: 118, f1: 44, decay: 0.12, gain: 0.66 },
    tail: { freq: 950, to: 230, decay: 0.62, gain: 0.37 },
    roll: { at: 0.22, freq: 420, decay: 0.6, gain: 0.12 },
    action: { at: 0.034, freq: 3300, gain: 0.1 },
  },
  // The AUG: round and controlled — a softer crack, a full body.
  aug: {
    crack: { freq: 2700, decay: 0.012, gain: 0.9 },
    body: { freq: 1150, to: 480, q: 0.9, decay: 0.1, gain: 2.35 },
    thump: { f0: 128, f1: 50, decay: 0.1, gain: 0.6 },
    tail: { freq: 950, to: 250, decay: 0.48, gain: 0.3 },
    action: { at: 0.03, freq: 2900, gain: 0.1 },
  },
  // The F2000: a tight, high, fast snap — the most "modern" of them, the least low end.
  f2000: {
    crack: { freq: 4200, decay: 0.006, gain: 0.9 },
    body: { freq: 2100, to: 1000, q: 1.3, decay: 0.055, gain: 2.05 },
    thump: { f0: 220, f1: 100, decay: 0.045, gain: 0.3 },
    tail: { freq: 1400, to: 420, decay: 0.28, gain: 0.2 },
    action: { at: 0.02, freq: 4700, gain: 0.1 },
  },
} as const satisfies Readonly<Record<string, ShotVoice>>;

/** A rifle's look: its model is its own id's, a rifle's hold, a magazine reload. */
const rifle = (id: string, o: Partial<ItemLook> & { gun: GunLook; sound: SoundLook }): ItemLook => ({
  id,
  model: id,
  hold: "rifle",
  reload: "mag-rifle",
  fire: "gun",
  icon: id,
  ...o,
});

export const RIFLES_LOOKS: readonly ItemLook[] = [
  rifle("galil", {
    // Its charging handle is on the right: the firing hand works it.
    reload: "bolt-right",
    holdOffset: { forward: 0.01, up: 0.005 },
    gun: gun({ flash: 0.38, stretch: 1.75, light: 1.05, reach: 6.8, kick: 0.11, shake: 0.04, mag: { width: 0.052, stretch: 1.9 } }),
    sound: sound(VOICE.galil),
  }),
  rifle("famas", {
    // Its fire selector on Alt: a thumb on it, a click.
    toggle: "selector",
    gun: gun({ flash: 0.33, stretch: 1.7, light: 0.95, reach: 6.2, kick: 0.1, shake: 0.034, mag: { width: 0.049, stretch: 1.35 } }),
    sound: { ...sound(VOICE.famas, 0.3), toggle: "selector" },
  }),
  rifle("ak47", {
    reload: "bolt-right",
    holdOffset: { forward: 0.005, up: 0.004 },
    // A broad, ragged flash off the slant brake, a hard kick, smoke, steel cases.
    gun: gun({ flash: 0.43, stretch: 1.55, light: 1.2, reach: 7.2, kick: 0.135, shake: 0.052, casing: { width: 0.03, stretch: 1.35, color: STEEL_CASE, delay: 0 }, mag: { width: 0.056, stretch: 1.85 }, smoke: 3, tracer: 1.08, splash: HEAVY_SPLASH }),
    sound: sound(VOICE.ak47, 0.34),
  }),
  rifle("m4a4", {
    gun: gun({ flash: 0.34, stretch: 1.9, reach: 6.5, kick: 0.1, shake: 0.034 }),
    sound: sound(VOICE.m4a4),
  }),
  rifle("m4a1s", {
    holdOffset: { forward: 0.005, up: 0 },
    // Through its can (its first mode): a small dull flash that lights nothing, a wisp from the can, a faint trace
    // (the suppressed style), a soft kick; Alt screws the can off or on, the off hand turning it.
    fire: "suppressed",
    toggle: "suppressor",
    gun: gun({ flash: 0.12, stretch: 0.9, light: 0, reach: 2.2, kick: 0.075, shake: 0.024, mag: { width: 0.05, stretch: 1.2 }, smoke: 1, tracer: 0.55 }),
    sound: { ...sound(VOICE.m4a1s), toggle: "suppressor" },
    // Bare: an M4's flash, light and bark, the model without its can.
    modes: [
      { mode: "suppressed", channel: "Fitting suppressor" },
      { mode: "bare", channel: "Removing suppressor", model: "m4a1s-bare", fire: "gun", gun: gun({ flash: 0.34, stretch: 1.85, reach: 6.4, kick: 0.095, shake: 0.033, mag: { width: 0.05, stretch: 1.2 } }), shot: VOICE.m4a1sBare, icon: "m4a1s-bare" },
    ],
  }),
  rifle("sg553", {
    reload: "bolt-right",
    gun: gun({ flash: 0.37, stretch: 2.0, light: 1.05, reach: 6.8, kick: 0.11, shake: 0.04, mag: { width: 0.053, stretch: 1.6 }, tracer: 1.05 }),
    sound: sound(VOICE.sg553, 0.33),
  }),
  rifle("aug", {
    gun: gun({ flash: 0.34, stretch: 1.9, reach: 6.5, kick: 0.094, shake: 0.032, mag: { width: 0.05, stretch: 1.5 } }),
    sound: sound(VOICE.aug),
  }),
  rifle("f2000", {
    // A narrow flash, a light kick; its brass leaves the chute by the muzzle.
    gun: gun({ flash: 0.3, stretch: 2.1, light: 0.9, reach: 6, kick: 0.085, shake: 0.03, mag: { width: 0.05, stretch: 1.4 }, tracer: 0.96 }),
    sound: sound(VOICE.f2000, 0.3),
  }),
];

const R = (x: number, y: number, w: number, h: number): string => `M${x} ${y}h${w}v${h}h${-w}z`;

/** The M4A1-S's icon without its can: the stock, the receiver and its sights, the slim handguard, the magazine and grip. */
const M4A1S_BODY: readonly string[] = [
  "M1.6 7.4L11 6.6V11.8L3.2 13.8L1.6 12.8Z",
  R(11, 7.4, 3.6, 2.4),
  R(14.6, 6, 18.8, 5.4),
  R(15.6, 4.6, 17.2, 1.4),
  R(16.2, 3.2, 2.2, 1.4),
  R(33.4, 6.4, 12.4, 4.4),
  "M24.6 11.4H30.2L30.8 16.2H25.4Z",
  "M15.8 11.4H20L18.4 17.4H14.2Z",
];

/**
 * Side-view silhouettes, muzzle to the right (the kill feed reads "killer ⌐╦═ victim" along the shot). Shapes meet
 * edge to edge and never overlap: the icons are filled even-odd, so an overlap would cut a hole (the frames — a
 * skeleton stock, the AUG's guard — are holes on purpose).
 */
export const RIFLES_ICONS: readonly IconDef[] = [
  {
    // Galil AR: the skeletal stock (a frame), the handle up on the right, the tall front sight, the long magazine.
    id: "galil",
    path: [
      "M1 7.2H13.4V12L2.8 14.6H1ZM3.4 9V12.2L10.8 10.6V9Z",
      R(13.4, 6.4, 18.6, 5),
      "M26.6 6.4L28.2 2.8H29.8L28.4 6.4Z",
      R(32, 6.8, 14.2, 4.4),
      R(46.2, 7.6, 12.4, 1.8),
      R(50.4, 3.2, 1.8, 4.4),
      R(58.6, 7, 4.6, 3),
      "M22.4 11.4H27.2Q29 15.8 34 18.4L31 19.9Q25.6 17 22.4 11.4Z",
      "M15.2 11.4H19.2L17.8 17H14.2Z",
    ].join(""),
  },
  {
    // FAMAS: the long carrying handle over the body, the magazine behind the grip, the guard, the bipod's legs.
    id: "famas",
    path: [
      R(7.6, 2, 32, 1.5),
      R(7.6, 3.5, 2.2, 2.3),
      R(37.6, 3.5, 2.2, 2.3),
      "M1.6 5.8H40V11.4H24.6L21.4 12.4H3L1.6 11.4Z",
      R(40, 6.8, 10.6, 4.2),
      R(40.6, 11, 13, 1),
      R(50.6, 8, 7, 1.6),
      R(57.6, 7.2, 4.8, 3.2),
      "M12.4 12.4H17.6L18 17.8H12.8Z",
      "M21.4 12.4L24.6 11.4H25.4L23.8 17.6H20.2Z",
      "M24.06 16.6L32 11.4H34.4L23.8 17.6Z",
    ].join(""),
  },
  {
    // AK-47: the dropped wooden stock, the receiver, the handguards and gas tube, the front sight, the banana magazine.
    id: "ak47",
    path: [
      "M1 8.8L13.6 6.8V11L4.2 15.6H1Z",
      R(13.6, 6.6, 17.8, 4.8),
      R(29.6, 5.2, 2.6, 1.4),
      R(31.4, 7.2, 12.4, 4),
      R(32.2, 5.6, 10.6, 1.6),
      R(42.8, 5.9, 3.6, 1.2),
      R(46.4, 5.9, 2, 4),
      R(43.8, 8, 2.6, 1.6),
      R(48.4, 8, 9.8, 1.6),
      R(54.2, 4.8, 1.8, 3.2),
      R(58.2, 7.5, 4.6, 2.6),
      "M22.4 11.4H27.2Q28.8 15.4 33.6 18L30.8 19.8Q25.4 16.8 22.4 11.4Z",
      "M15.2 11.4H19.2L17.8 17H14.2Z",
    ].join(""),
  },
  {
    // M4A4: the collapsible stock, the flat-top and its rear sight, the quad rail and foregrip, the A2 front sight.
    id: "m4a4",
    path: [
      "M1.6 7.6L11.6 6.8V11.8L3.2 13.4L1.6 12.6Z",
      R(11.6, 7.4, 3.6, 2.4),
      R(15.2, 6, 19.6, 5.4),
      R(16.2, 4.6, 18.2, 1.4),
      R(16.8, 3, 2.6, 1.6),
      R(34.8, 5.8, 15, 5.2),
      "M40.4 11H43.4L43 15.6H40.8Z",
      "M49.8 7.6L52.6 2.8H54V7.6Z",
      R(49.8, 7.6, 9.8, 1.8),
      R(59.6, 6.9, 3.6, 3.2),
      "M25.4 11.4H31.2L32.6 18.4L27.6 19.2Z",
      "M16.4 11.4H20.6L19 17.4H14.8Z",
    ].join(""),
  },
  {
    // M4A1-S: the stock and receiver, a slim handguard, a short magazine — and the long suppressor.
    id: "m4a1s",
    path: [...M4A1S_BODY.slice(0, 6), "M45.8 6.6H61.8Q63.2 6.6 63.2 8V9.6Q63.2 11 61.8 11H45.8Z", ...M4A1S_BODY.slice(6)].join(""),
  },
  {
    // SG 553: the skeletal stock, the scope on its high mount, the ribbed handguard, the curved magazine.
    id: "sg553",
    path: [
      "M1 7H12.8V12.2L2.8 14.4H1ZM3.4 8.8V12.2L10.2 10.8V8.8Z",
      R(12.8, 6.4, 19.4, 5.2),
      "M13.6 1.4H16.6L17.8 2.2H26.6L28 1.2H31.6V4.6H28L26.6 3.8H17.8L16.6 4.6H13.6Z",
      R(19.6, 4.6, 6.4, 1.8),
      R(32.2, 6.8, 12.8, 4.6),
      R(45, 4, 1.8, 4),
      R(46.8, 8, 11.4, 1.6),
      R(58.2, 7.3, 4.6, 3),
      "M22.4 11.6H28.2L30.4 18.6L25.4 19.4Z",
      "M14.8 11.6H18.8L17.4 17.2H13.8Z",
    ].join(""),
  },
  {
    // AUG: the rounded bullpup shell, the scope on its mount, the big trigger guard (a loop), the foregrip.
    id: "aug",
    path: [
      "M1.6 7.2Q1.6 5.2 3.6 5.2H27.4V12.6H4.4Q1.6 12.6 1.6 10.6Z",
      "M10.2 1.6H13L14 2.4H23.2L24.4 1.4H27.8V4.6H24.4L23.2 3.8H14L13 4.6H10.2Z",
      R(13.6, 4.6, 10.2, 0.6),
      "M18.4 12.6H32V18.6H19.2ZM20.8 13.8V17.2H29.6V13.8Z",
      "M11 12.6H16L16.4 18.4H11.4Z",
      R(27.4, 7.6, 29.2, 2),
      R(29, 6, 9, 1.6),
      "M36.4 9.6H39.4L38.8 15.8H36.8Z",
      R(56.6, 7, 5, 3),
    ].join(""),
  },
  {
    // F2000: the sculpted shell, the optic's rounded housing, the grip in the guard sweeping into the fore-end.
    id: "f2000",
    path: [
      "M1.6 7Q1.6 4.8 4 4.8H31Q40.4 4.8 44.2 7.8V10.8Q40.4 13.4 34 13.4H6Q1.6 13.4 1.6 11Z",
      "M14.6 2.6Q14.6 1.4 16 1.4H27Q28.4 1.4 28.4 2.6V4.8H14.6Z",
      "M17.6 13.4H34Q35.8 13.4 35 15L31.6 18.8H18.6ZM22.4 14.6V17.4H30.6L32.6 14.6Z",
      "M10.2 13.4H15.2L15.6 18.4H10.6Z",
      R(44.2, 8.2, 10.4, 1.6),
      R(54.6, 7.5, 4.2, 2.8),
    ].join(""),
  },
  // appended (the Arsenal polish: an icon per mode)
  {
    // The M4A1-S with its can off (its "bare" mode: the HUD shows it): the short barrel and its knurled thread protector.
    id: "m4a1s-bare",
    path: [...M4A1S_BODY, R(45.8, 8.15, 4.3, 1.3), R(50.1, 7.6, 1.9, 2.4)].join(""),
  },
];
