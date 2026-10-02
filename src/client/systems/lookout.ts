/**
 * Lookouts (fix round): standing on one — the firing range's plank platform
 * on Dust Yard (`MapDef.lookouts`) — the camera leans much further toward
 * the cursor, `LOOKOUT.lean` of the way up to the lookout's reach, so the 20
 * and 35 m dummies come on screen and can be aimed at, as a scope pushes the
 * view along the aim. Stepping off, the plain lean (camera.ts LOOK_AHEAD,
 * LOOK_AHEAD_MAX) comes back smoothly.
 *
 * A soldier standing on a platform's deck (the Watchtower) has the same, as far as that platform's definition says.
 *
 * Only the local player's camera: a bot's screen (sim/bot-senses.ts
 * `botView`) keeps the plain lean, so on a lookout the player may see more
 * than a bot standing there would, never less.
 */
import { damp } from "../../core/math";
import { perchOf } from "../../sim/build/work-platform";
import { BUILDINGS } from "../../sim/content";
import type { Lookout } from "../../sim/map-types";
import { LOOK_AHEAD, LOOK_AHEAD_MAX } from "../camera";
import type { ClientSystem } from "../system";

export const LOOKOUT = {
  /** Share of the way to the aim point the camera leans on a lookout (the plain lean is LOOK_AHEAD, 0.3). */
  lean: 0.8,
  /** How fast the lean eases in and out (1/s). */
  rate: 4,
} as const;

/** The lookout a point stands on, if any. */
export function lookoutAt(lookouts: readonly Lookout[] | undefined, x: number, y: number): Lookout | null {
  for (const l of lookouts ?? []) if (x >= l.x0 && x < l.x1 && y >= l.y0 && y < l.y1) return l;
  return null;
}

/** The camera's lean (share, cap in m) for a soldier at (x, y): a lookout's, or the plain one. */
export function leanAt(lookouts: readonly Lookout[] | undefined, x: number, y: number): { lean: number; max: number } {
  const l = lookoutAt(lookouts, x, y);
  return l ? { lean: LOOKOUT.lean, max: l.reach } : { lean: LOOK_AHEAD, max: LOOK_AHEAD_MAX };
}

export function lookoutSystem(): ClientSystem {
  return {
    name: "lookout",
    update(ctx, frame) {
      const me = ctx.sim.soldier(ctx.localId);
      // On a platform's deck (a watchtower: sim/build/work-platform.ts) the camera reaches as far as its definition says.
      const perch = me?.alive ? perchOf(ctx.sim, me, (id) => BUILDINGS.get(id)) : null;
      const want = perch ? { lean: LOOKOUT.lean, max: perch.work.reach } : me?.alive ? leanAt(ctx.sim.map.data.def.lookouts, me.x, me.y) : { lean: LOOK_AHEAD, max: LOOK_AHEAD_MAX };
      const cam = ctx.camera;
      cam.lookAhead = damp(cam.lookAhead, want.lean, LOOKOUT.rate, frame.realDt);
      cam.lookAheadMax = damp(cam.lookAheadMax, want.max, LOOKOUT.rate, frame.realDt);
    },
  };
}
