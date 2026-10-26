/**
 * The cap on a side's units (base war: 200 a side, spawning pauses at it — the mode's `cap`, in its state): how many
 * more a side may have now. A mode with no `cap` in its state puts no limit on them.
 */
import type { SimRead } from "../context";
import { unitCount } from "../units";

/** The most living units a side may have under the mode in play (Infinity: no cap). */
export function capOf(ctx: Pick<SimRead, "state">): number {
  const cap = ctx.state.mode.state.cap;
  return typeof cap === "number" && cap >= 0 ? cap : Number.POSITIVE_INFINITY;
}

/** How many more units side `team` may have now (0: at its cap). */
export const unitRoom = (ctx: SimRead, team: number): number => Math.max(0, capOf(ctx) - unitCount(ctx, team));
