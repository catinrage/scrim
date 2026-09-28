/**
 * Scopes: the level a pair of hands sees through (0 unscoped). Alt on a
 * zoom action steps it through the levels and off (the Longshot: 1, 2, off);
 * a reload, a switch and death put it down.
 */
import type { SimContext } from "../context";
import type { Hands } from "./wielder";

/** Change the scope level of these hands, announcing it. */
export function scopeTo(ctx: SimContext, w: Hands, level: number): void {
  if (w.hands.scope === level) return;
  w.hands.scope = level;
  ctx.emit("scope", { soldierId: w.id, level });
}
