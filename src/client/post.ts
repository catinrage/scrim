/**
 * Post-processing state. The base look (exposure, bloom, grain...) persists;
 * the transient layers (flash, whiteout, damage, scope, low HP) are reset to
 * zero every frame and each client system raises them with Math.max — so no
 * two systems ever fight over a field, and nothing lingers when a system stops.
 */
import type { PostParams } from "../render/frame";
import { BINOCULAR_SPREAD } from "../render/glsl/post";
import type { SandboxSettings } from "./settings";

/** How bright a flash of the screen is with the player's weaker flashes on (a blast's, lightning's): this share of it. */
export const WEAK_FLASH = 0.35;

/** What a flash of the screen is scaled by: 1, or `WEAK_FLASH` with the player's weaker flashes on. */
export const flashGain = (s: Pick<SandboxSettings, "reduceFlashes">): number => (s.reduceFlashes ? WEAK_FLASH : 1);

export function createPost(): PostParams {
  return {
    exposure: 1.0,
    bloom: 0.3,
    chromatic: 0.004,
    grain: 0.012,
    vignette: 0.55,
    fade: 0,
    flash: [0, 0, 0, 0],
    whiteout: 0,
    afterimage: 0,
    captureAfterimage: false,
    damage: 0,
    damageDir: 0,
    lowHp: 0,
    scope: 0,
    scopeRadius: 0.42,
    scopeX: 0.5,
    scopeY: 0.5,
    arcs: [],
    scopeFromX: 0.5,
    scopeFromY: 0.5,
    scopeLane: 0,
  };
}

/** Scope mask strength from which the black outside the circle hides what is drawn over it (DOM tags, numbers). */
export const SCOPE_HIDES = 0.5;

/**
 * Does the scope let the screen point (x, y) through (normalised 0..1, y
 * down; `aspect` = width / height)? Inside its circle (binoculars: either of
 * their two), or on the lane of the line of fire; anything when not scoped. The composite's mask
 * (glsl/post.ts) draws the same shape.
 */
export function scopeShows(p: PostParams, x: number, y: number, aspect: number): boolean {
  if (p.scope < SCOPE_HIDES) return true;
  const dx = (x - p.scopeX) * aspect;
  const dy = y - p.scopeY;
  // Binoculars (`scopeShape` 1): two circles either side of the aim.
  const eyes = p.scopeRadius * BINOCULAR_SPREAD * (p.scopeShape ?? 0);
  if (Math.min(Math.hypot(dx - eyes, dy), Math.hypot(dx + eyes, dy)) <= p.scopeRadius) return true;
  const lane = p.scopeLane ?? 0;
  if (lane <= 0) return false;
  const ax = ((p.scopeFromX ?? p.scopeX) - p.scopeX) * aspect;
  const ay = (p.scopeFromY ?? p.scopeY) - p.scopeY;
  const len2 = ax * ax + ay * ay;
  const t = len2 > 0 ? Math.min(1, Math.max(0, (dx * ax + dy * ay) / len2)) : 0;
  return Math.hypot(dx - ax * t, dy - ay * t) <= lane;
}

/** Zero the transient layers at the start of a frame. */
export function resetTransientPost(p: PostParams): void {
  p.flash[0] = 0;
  p.flash[1] = 0;
  p.flash[2] = 0;
  p.flash[3] = 0;
  p.whiteout = 0;
  p.darkGlare = 0;
  p.afterimage = 0;
  p.captureAfterimage = false;
  p.damage = 0;
  p.lowHp = 0;
  p.scope = 0;
  p.scopeBlur = 0;
  p.scopeShape = 0;
  if (p.arcs) p.arcs.length = 0;
  p.nv = 0;
  p.nvFlare = 0;
  p.mask = 0;
  p.burn = 0;
  p.gas = 0;
  p.bleed = 0;
  p.bloomThreshold = 1;
  p.feed = 0;
  p.feedStatic = 0;
  p.feedGain = 0;
  p.feedCut = 0;
  p.thermal = 0;
  p.thermalFlare = 0;
  p.hold = 0;
  p.playBox = undefined;
}

/** Raise the full-screen flash (keeps the brightest). */
export function raiseFlash(p: PostParams, r: number, g: number, b: number, amount: number): void {
  if (amount <= p.flash[3]) return;
  p.flash[0] = r;
  p.flash[1] = g;
  p.flash[2] = b;
  p.flash[3] = amount;
}
