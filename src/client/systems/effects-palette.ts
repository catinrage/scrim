/**
 * Colours and per-surface looks of the effects (effects track). Albedos for
 * lit particles and decals, HDR radiance for glow particles and lights.
 */
import type { RGB } from "../../core/math";
import type { Surface } from "../../sim/map-types";
import type { GrenadeKind, WeaponId } from "../../sim/types";

export const scale = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** Dust thrown up by a hit or a step, by surface (lit albedo). */
export const DUST: Readonly<Record<Surface, RGB>> = {
  sand: [0.8, 0.68, 0.5],
  earth: [0.62, 0.5, 0.38],
  stone: [0.74, 0.66, 0.54],
  wood: [0.62, 0.48, 0.32],
  metal: [0.5, 0.48, 0.46],
  cloth: [0.72, 0.62, 0.45],
  flesh: [0.35, 0.03, 0.03],
};

/** Chips knocked off a surface (lit albedo). */
export const CHIPS: Readonly<Record<Surface, RGB>> = {
  sand: [0.76, 0.64, 0.46],
  earth: [0.5, 0.4, 0.3],
  stone: [0.78, 0.68, 0.52],
  wood: [0.66, 0.5, 0.3],
  metal: [0.42, 0.4, 0.38],
  cloth: [0.7, 0.6, 0.42],
  flesh: [0.3, 0.02, 0.02],
};

/** Sparks per wall hit by surface (stone and metal spark; wood, cloth and sand do not). */
export const SPARKS: Readonly<Record<Surface, number>> = { sand: 0, earth: 0, stone: 6, wood: 1, metal: 14, cloth: 0, flesh: 0 };

/** Chips per wall hit by surface. */
export const CHIP_COUNT: Readonly<Record<Surface, number>> = { sand: 0, earth: 2, stone: 4, wood: 5, metal: 0, cloth: 7, flesh: 0 };

/** How casings, mags and chips bounce and slide on a floor: vertical restitution, slide friction (1/s). */
export const FLOOR_BOUNCE: Readonly<Record<Surface, { restitution: number; slide: number }>> = {
  sand: { restitution: 0.14, slide: 16 },
  earth: { restitution: 0.22, slide: 10 },
  stone: { restitution: 0.46, slide: 3.2 },
  wood: { restitution: 0.36, slide: 5 },
  metal: { restitution: 0.5, slide: 2.5 },
  cloth: { restitution: 0.1, slide: 16 },
  flesh: { restitution: 0.1, slide: 16 },
};

/** Footprint strength by surface (0 = none) and the colour it presses in (premultiplied by the queue's alpha). */
export const PRINT_STRENGTH: Readonly<Record<Surface, number>> = { sand: 0.62, earth: 0.45, stone: 0.14, wood: 0, metal: 0, cloth: 0, flesh: 0 };
export const PRINT_COLOR: RGB = [0.1, 0.075, 0.05];
/** A boot pressed into snow (weather round): a blue-grey hollow, strong, lasting SNOW_PRINT_LIFE times as long (less while it snows). */
export const SNOW_PRINT_COLOR: RGB = [0.2, 0.24, 0.32];
export const SNOW_PRINT_STRENGTH = 0.5;
export const SNOW_PRINT_LIFE = 6;

export const SPARK: RGB = [5.5, 3.2, 1.3];
export const BLOOD: RGB = [0.46, 0.025, 0.02];
export const BLOOD_DECAL: RGB = [0.26, 0.012, 0.012];
export const BLOOD_POOL: RGB = [0.2, 0.008, 0.008];
export const STRAW: RGB = [0.86, 0.73, 0.42];
export const SCORCH: RGB = [0.02, 0.018, 0.016];
export const HOLE: RGB = [0.05, 0.045, 0.04];
export const SMOKE_GREY: RGB = [0.8, 0.79, 0.77];

/** Muzzle smoke is a little blue-grey. */
export const GUN_SMOKE: RGB = [0.7, 0.7, 0.72];

export interface GunLook {
  /** Muzzle flash sprite half-width (m) and forward stretch. */
  flash: number;
  stretch: number;
  /** Flash light: power (× the warm colour) and reach (m). */
  light: number;
  reach: number;
  /** Camera kick back along the shot (m) and shake trauma, for the local player. */
  kick: number;
  shake: number;
  /** Casing: half-width, stretch (length), albedo; seconds after the shot it flies (pump, bolt). */
  casing: { width: number; stretch: number; color: RGB; delay: number } | null;
  /** Magazine dropped on a reload (half-width, stretch), or null (shells). */
  mag: { width: number; stretch: number } | null;
  /** Muzzle smoke puffs. */
  smoke: number;
  /** Tracer half-width (m) scale. */
  tracer: number;
}

export const BRASS: RGB = [0.88, 0.56, 0.16];
const SHELL: RGB = [0.62, 0.08, 0.06];

export const GUN_LOOK: Readonly<Partial<Record<WeaponId, GunLook>>> = {
  carbine: { flash: 0.36, stretch: 1.8, light: 1, reach: 6.5, kick: 0.1, shake: 0.035, casing: { width: 0.028, stretch: 1.4, color: BRASS, delay: 0 }, mag: { width: 0.05, stretch: 1.6 }, smoke: 2, tracer: 1 },
  sidearm: { flash: 0.27, stretch: 1.3, light: 0.7, reach: 5, kick: 0.07, shake: 0.025, casing: { width: 0.024, stretch: 0.9, color: BRASS, delay: 0 }, mag: { width: 0.04, stretch: 1.0 }, smoke: 1, tracer: 0.85 },
  scattergun: { flash: 0.48, stretch: 1.4, light: 1.5, reach: 8, kick: 0.3, shake: 0.14, casing: { width: 0.036, stretch: 1.5, color: SHELL, delay: 0.32 }, mag: null, smoke: 4, tracer: 0.6 },
  longshot: { flash: 0.42, stretch: 2.3, light: 1.6, reach: 9, kick: 0.38, shake: 0.18, casing: { width: 0.03, stretch: 2.0, color: BRASS, delay: 0.5 }, mag: { width: 0.045, stretch: 1.1 }, smoke: 4, tracer: 1.25 },
};

/** The flash light's colour (× power). */
export const FLASH_LIGHT: RGB = [2.7, 1.65, 0.72];
export const FLASH_SPRITE: RGB = [2.7, 1.3, 0.3];

/**
 * A tracer's look: the bolt's own length behind the head (m; the streak adds
 * what the head flies in TRACER_BLUR), the emissive core's and the glow
 * halo's half widths (m, × the gun's `tracer`), the core's hot colour (the
 * shader burns it orange toward the edges) and the halo's (HDR; scaled down by
 * day, where it would wash the core out to white).
 */
export interface TracerLook {
  tail: number;
  core: number;
  halo: number;
  color: RGB;
  glow: RGB;
}

/** The bright round (every third, or one that whizzed past you), an ordinary one, a shotgun pellet. */
export const TRACER_LOOK: Readonly<Record<"bright" | "plain" | "pellet", TracerLook>> = {
  bright: { tail: 2.6, core: 0.1, halo: 0.17, color: [3.4, 2.2, 1.0], glow: [2.6, 1.0, 0.24] },
  plain: { tail: 1.9, core: 0.078, halo: 0.11, color: [2.6, 1.6, 0.7], glow: [1.4, 0.52, 0.12] },
  pellet: { tail: 1.0, core: 0.05, halo: 0.07, color: [2.2, 1.3, 0.55], glow: [0.9, 0.34, 0.08] },
};

/**
 * Share of a tracer halo's brightness by full day (all of it at night, where
 * it blooms): at 300 m/s a round is on screen for a handful of frames, so it
 * glows enough by day to be caught.
 */
export const TRACER_HALO_DAY = 0.6;

/**
 * A tracer's streak also covers what its head flies in this much real time
 * (s): one 60 fps frame. At 300 m/s the head jumps 5 m a frame; a streak that
 * long runs on unbroken from frame to frame (a bright line crossing the view,
 * not dashes) and is still there, touching what it hit, in the frame the round
 * lands. In slow motion it shortens to the bolt itself, which the eye follows.
 */
export const TRACER_BLUR = 1 / 60;

/** Grenade looks: arc dot colour (HDR) by kind. */
export const ARC_COLOR: Readonly<Record<GrenadeKind, RGB>> = {
  he: [2.4, 1.2, 0.45],
  flash: [2.2, 2.2, 2.4],
  smoke: [0.9, 1.9, 1.0],
};
