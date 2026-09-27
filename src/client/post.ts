/**
 * Post-processing state. The base look (exposure, bloom, grain...) persists;
 * the transient layers (flash, whiteout, damage, scope, low HP) are reset to
 * zero every frame and each client system raises them with Math.max — so no
 * two systems ever fight over a field, and nothing lingers when a system stops.
 */
import type { PostParams } from "../render/frame";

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
  };
}

/** Zero the transient layers at the start of a frame. */
export function resetTransientPost(p: PostParams): void {
  p.flash[0] = 0;
  p.flash[1] = 0;
  p.flash[2] = 0;
  p.flash[3] = 0;
  p.whiteout = 0;
  p.afterimage = 0;
  p.captureAfterimage = false;
  p.damage = 0;
  p.lowHp = 0;
  p.scope = 0;
  if (p.arcs) p.arcs.length = 0;
}

/** Raise the full-screen flash (keeps the brightest). */
export function raiseFlash(p: PostParams, r: number, g: number, b: number, amount: number): void {
  if (amount <= p.flash[3]) return;
  p.flash[0] = r;
  p.flash[1] = g;
  p.flash[2] = b;
  p.flash[3] = amount;
}
