/**
 * The Phase 3 arsenal's looks and kill-feed icons: Shotguns: Nova, XM1014, Sawed-Off, MAG-7.
 * The guns themselves are sim/content/arsenal/shotguns.ts; their models are
 * shotguns-models.ts. APPEND ONLY.
 *
 * Shotguns flash wide (a big, short burst: `flash` large, `stretch` low —
 * the Sawed-Off's the widest and brightest of all), throw sparks and a fan of
 * short pellet tracers (the `shotgun` fire style), shake the camera, and spit
 * a hull — red, the XM1014's black — as the pump comes back (or at once, the
 * XM1014's). The pumps rack after every shot (the rig's `pump` cycle), load a
 * shell at a time and pump to close (`shell-tube`), except the MAG-7, whose
 * box goes in at once before the pump is racked. Their voices are booms of
 * different sizes: the Nova's full one, the XM1014's tighter one with its
 * action clacking right after, the Sawed-Off's loudest, rawest bark, the
 * MAG-7's short heavy thud; each pump its own (`cycleTone`).
 */
import type { SplashLook } from "../../wall-splash";
import type { GunLook, IconDef, ItemLook, SoundLook } from "../types";

/** A casing's albedo (GunLook's). */
type RGB = NonNullable<GunLook["casing"]>["color"];

const n = (v: number): number => Math.round(v * 100) / 100;
/** Icon shapes (the kill feed's 64 × 20 frame, filled even-odd: a shape inside another is a hole in it). */
const R = (x: number, y: number, w: number, h: number): string => `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}z`;
/** A rounded box (a pump), `k` the corner. */
const rounded = (x: number, y: number, w: number, h: number, k: number): string =>
  `M${n(x + k)} ${n(y)}H${n(x + w - k)}Q${n(x + w)} ${n(y)} ${n(x + w)} ${n(y + k)}V${n(y + h - k)}Q${n(x + w)} ${n(y + h)} ${n(x + w - k)} ${n(y + h)}H${n(x + k)}Q${n(x)} ${n(y + h)} ${n(x)} ${n(y + h - k)}V${n(y + k)}Q${n(x)} ${n(y)} ${n(x + k)} ${n(y)}Z`;
/** A pump's grooves: slits cut into it (holes, even-odd). */
const grooves = (x0: number, x1: number, y: number, h: number, count: number): string[] =>
  Array.from({ length: count }, (_, i) => R(x0 + ((x1 - x0) * (i + 0.5)) / count - 0.25, y, 0.5, h));

const RED_HULL: RGB = [0.62, 0.08, 0.06];
const BLACK_HULL: RGB = [0.07, 0.07, 0.08];
const GREEN_HULL: RGB = [0.1, 0.28, 0.12];

/** A shotgun's exit wound: a spray of fine drops (the Scattergun's); the Sawed-Off's big pellets a little more. */
const SPLASH: Readonly<Record<"shot" | "heavy", SplashLook>> = {
  shot: { spread: 0.3, wound: 0.08, count: 18, size: 0.012, mist: 0.3, core: 0.1, drips: [0, 1], dripLength: [0.1, 0.35], dripWidth: 0.006, foot: 0.12, footChance: 0.4 },
  heavy: { spread: 0.34, wound: 0.1, count: 24, size: 0.013, mist: 0.36, core: 0.14, drips: [0, 2], dripLength: [0.12, 0.4], dripWidth: 0.006, foot: 0.14, footChance: 0.5 },
};

// ------------------------------------------------------------------- sounds

/** A boom: `size` scales how low and long it is (1 the Nova), `gain` how loud its body is. */
function boom(size: number, gain: number): NonNullable<SoundLook["shot"]> {
  return {
    crack: { freq: 1750 / size, decay: 0.02 * size, gain: 0.82, doubled: true },
    body: { freq: 580 / size, to: 225 / size, q: 0.6, decay: 0.25 * size, gain },
    thump: { f0: 90 / size, f1: 35 / size, decay: 0.23 * size, gain: 0.82 * size },
    tail: { freq: 660, to: 165, decay: 0.98 * size, gain: 0.43 },
  };
}

const NOVA_SOUND: SoundLook = {
  shot: boom(1, 2.65),
  cycle: "pump",
  cycleDelay: 0.3,
  cycleTone: { pitch: 1, weight: 1.05 },
  casing: "shell",
  casingDelay: 0.62,
  reload: { light: 1, bolt: "cycle" },
  draw: "rifle",
};

const XM1014_SOUND: SoundLook = {
  // Tighter and brighter than the pumps, the bolt slamming home right after each shot.
  shot: { ...boom(0.9, 2.45), action: { at: 0.035, freq: 2700, gain: 0.16 } },
  casing: "shell",
  casingDelay: 0.34,
  reload: { light: 1, bolt: "handle" },
  draw: "rifle",
};

const SAWED_OFF_SOUND: SoundLook = {
  // The loudest, rawest bark: a short barrel's blast.
  shot: { ...boom(1.12, 2.95), crack: { freq: 1500, decay: 0.026, gain: 0.95, doubled: true } },
  cycle: "pump",
  cycleDelay: 0.3,
  // A short, rattly stroke.
  cycleTone: { pitch: 1.1, weight: 0.85 },
  casing: "shell",
  casingDelay: 0.62,
  reload: { light: 1.05, bolt: "cycle" },
  draw: "rifle",
  clatter: 0.8,
};

const MAG7_SOUND: SoundLook = {
  // A short heavy thud.
  shot: { ...boom(1.05, 2.6), tail: { freq: 620, to: 160, decay: 0.85, gain: 0.4 } },
  cycle: "pump",
  cycleDelay: 0.3,
  // The big square pump: lower, heavier.
  cycleTone: { pitch: 0.88, weight: 1.3 },
  casing: "shell",
  casingDelay: 0.62,
  reload: { light: 0.95, bolt: "cycle" },
  draw: "rifle",
};

// -------------------------------------------------------------------- looks

export const NOVA_LOOK: ItemLook = {
  id: "nova",
  model: "nova",
  hold: "rifle",
  holdOffset: { forward: 0.01, up: 0 },
  reload: "shell-tube",
  cycle: "pump",
  fire: "shotgun",
  gun: { flash: 0.52, stretch: 1.3, light: 1.5, reach: 8, kick: 0.32, shake: 0.15, casing: { width: 0.036, stretch: 1.5, color: RED_HULL, delay: 0.32 }, mag: null, smoke: 4, tracer: 0.6, splash: SPLASH.shot, burst: { tongues: 4, spread: 0.34, size: 0.62 } },
  sound: NOVA_SOUND,
  icon: "nova",
  rack: 2,
};

export const XM1014_LOOK: ItemLook = {
  id: "xm1014",
  model: "xm1014",
  hold: "rifle",
  holdOffset: { forward: 0.01, up: 0 },
  reload: "shell-tube",
  fire: "shotgun",
  gun: { flash: 0.48, stretch: 1.25, light: 1.3, reach: 7.5, kick: 0.24, shake: 0.1, casing: { width: 0.035, stretch: 1.5, color: BLACK_HULL, delay: 0 }, mag: null, smoke: 3, tracer: 0.55, splash: SPLASH.shot, burst: { tongues: 2, spread: 0.26, size: 0.55 } },
  sound: XM1014_SOUND,
  icon: "xm1014",
  rack: 2,
};

export const SAWED_OFF_LOOK: ItemLook = {
  id: "sawedoff",
  model: "sawedoff",
  hold: "rifle",
  // No stock: held out a little further.
  holdOffset: { forward: 0.05, up: 0.0 },
  reload: "shell-tube",
  cycle: "pump",
  fire: "shotgun",
  gun: { flash: 0.66, stretch: 1.05, light: 1.9, reach: 8.5, kick: 0.4, shake: 0.2, casing: { width: 0.036, stretch: 1.5, color: RED_HULL, delay: 0.32 }, mag: null, smoke: 6, tracer: 0.7, splash: SPLASH.heavy, burst: { tongues: 6, spread: 0.52, size: 0.7 } },
  sound: SAWED_OFF_SOUND,
  icon: "sawedoff",
  rack: 2,
};

export const MAG7_LOOK: ItemLook = {
  id: "mag7",
  model: "mag7",
  hold: "rifle",
  holdOffset: { forward: 0.015, up: 0 },
  reload: "mag-rifle",
  cycle: "pump",
  fire: "shotgun",
  gun: { flash: 0.55, stretch: 1.2, light: 1.6, reach: 8, kick: 0.34, shake: 0.16, casing: { width: 0.036, stretch: 1.5, color: GREEN_HULL, delay: 0.32 }, mag: { width: 0.048, stretch: 0.9 }, smoke: 4, tracer: 0.6, splash: SPLASH.shot, burst: { tongues: 4, spread: 0.3, size: 0.6 } },
  sound: MAG7_SOUND,
  icon: "mag7",
  rack: 2,
};

export const SHOTGUNS_LOOKS: readonly ItemLook[] = [NOVA_LOOK, XM1014_LOOK, SAWED_OFF_LOOK, MAG7_LOOK];

// -------------------------------------------------------------------- icons

export const SHOTGUNS_ICONS: readonly IconDef[] = [
  {
    // One piece of polymer from the butt to the tall receiver, the long barrel, the tube under it, the grooved pump.
    id: "nova",
    path: [
      "M1 8.2L15 7V6.8H26.5V12.2H19.4L17.6 16.6H14L14.8 12.6L3.8 15.2L1 14.6Z",
      R(26.5, 7.6, 34, 1.9),
      R(59.4, 6.8, 1, 0.8),
      R(26.5, 9.9, 3.5, 1.8),
      rounded(30, 9.5, 18, 4.3, 1),
      ...grooves(31.5, 46.5, 11, 1.8, 7),
      R(48, 9.9, 4.5, 1.8),
      R(52.5, 9.6, 3, 2.4),
    ].join(""),
  },
  {
    // A skeleton stock on its tube, a pistol grip, the railed receiver and its ghost-ring ears, the ribbed forend,
    // the gas piston between the barrel and the tube, the eared front sight.
    id: "xm1014",
    path: [
      "M1 7.2H8.5V13.8L5.5 15.6H1ZM3 9H7V12.4H3Z",
      R(1.5, 5.8, 6.5, 1.4),
      R(8.5, 7.8, 7, 2.6),
      R(15.5, 6.8, 12, 4.6),
      "M16 6.8V4.4H17.2V5.6H18.2V4.4H19.4V6.8Z",
      ...[0, 1, 2].map((i) => R(20.2 + i * 2.4, 5.8, 1.5, 1)),
      "M17.6 11.4H21.4L19.8 17H16Z",
      rounded(27.5, 9.4, 14, 3.6, 0.8),
      ...grooves(28.5, 40.5, 10.2, 2, 6),
      R(27.5, 7.8, 32.5, 1.6),
      R(41.5, 9.4, 1.6, 3.4),
      R(43.1, 9.9, 4.6, 1.2),
      R(43.1, 11.3, 9.9, 1.8),
      R(53, 11, 2.4, 2.4),
      "M56.4 7.8V5.4H57.4V6.6H58.2V5.4H59.2V7.8Z",
      R(60, 7.6, 1.6, 2),
    ].join(""),
  },
  {
    // Stubby: the bird's-head grip, the receiver with its shell saddle, the barrel and tube cut off flush, the pump.
    id: "sawedoff",
    path: [
      "M17.6 11.4L15.6 15.2Q14.8 17.4 12.6 18.2Q10 18.8 9.6 16.8Q9.4 15.6 10.8 14.6Q12.6 13.2 13.4 11.4Z",
      "M13.4 7H24.4V11.4H13.4ZM15.4 8H17V10.4H15.4ZM17.8 8H19.4V10.4H17.8ZM20.2 8H21.8V10.4H20.2Z",
      R(24.4, 7.4, 26, 2.1),
      R(49.2, 6.6, 1, 0.8),
      R(24.4, 9.9, 6, 1.9),
      rounded(30.4, 9.5, 13.6, 4.1, 1),
      ...grooves(31.6, 42.8, 11, 1.7, 5),
      R(44, 9.9, 6.4, 1.9),
    ].join(""),
  },
  {
    // Boxy: the folding stock, the tall receiver under its rail, the fat grip with the magazine's foot under it,
    // the big square pump and its hand stop, a short barrel.
    id: "mag7",
    path: [
      R(0.6, 6, 1.6, 9.6),
      R(2.2, 6.8, 12.3, 1.3),
      "M2.2 13.6L14.5 11.2V12.6L2.2 15Z",
      R(14.5, 6.4, 2.2, 6.4),
      R(16.7, 5.6, 14, 6.8),
      R(16.7, 4.6, 13.6, 1),
      "M19.4 12.4H24.6L24 18.2H18.8Z",
      R(18.4, 18.2, 6, 1.2),
      "M30.7 9.4H42.2V16.4H40.2V14.6H30.7Z",
      ...grooves(31.6, 39.4, 10.4, 3.2, 4),
      R(30.7, 6.4, 18.8, 2.4),
      R(47, 4.8, 1.2, 1.6),
    ].join(""),
  },
];
