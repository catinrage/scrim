/**
 * An area that follows its owner's aim (light and shadow: a column of sunlight dragged across the ground —
 * `AreaDef.follow`): each tick its centre moves toward the point its owner aims at, at most `speed` m/s, and never
 * further than `range` m from its owner (the aim point is pulled in to that). It goes over anything — a wall, a roof,
 * a crate: what follows an aim comes from the sky, or is no body at all — and its origin goes with it (its ground is
 * wherever it is now). Its owner dead or gone, it stays where it is (and, kept alive by nothing, ends by itself).
 *
 * Where it starts is the same point (`aimSpot`): what calls one down puts it there (sim/items/sustain.ts).
 *
 * Deterministic: the owner's aim is state (`Soldier.aim`, `aimDist`: its last command's).
 */
import * as smath from "../../core/smath";
import type { SimContext, SimRead } from "../context";
import { TICK_DT } from "../types";
import type { AreaEntity, AreaFollow } from "./types";
import type { Known, KnownSoldier } from "../known";

/** The point soldier `s` aims at, no further than `range` m from it; written into `out`. */
export function aimSpot(s: Readonly<Pick<KnownSoldier, "x" | "y" | "aim" | "aimDist">>, range: number, out: { x: number; y: number } = { x: 0, y: 0 }): { x: number; y: number } {
  const d = Math.min(range, Math.max(0, Number.isFinite(s.aimDist) ? s.aimDist : 0));
  out.x = s.x + smath.cos(s.aim) * d;
  out.y = s.y + smath.sin(s.aim) * d;
  return out;
}

const spot = { x: 0, y: 0 };

/** Where area `a` would go this tick (its owner's aim point, held to the map), or null: its owner is dead or gone. */
function targetOf(ctx: SimRead, a: Readonly<Known<AreaEntity>>, f: AreaFollow): { x: number; y: number } | null {
  const s = ctx.world.soldier(a.owner);
  if (!s || !s.alive) return null;
  aimSpot(s, f.range, spot);
  spot.x = Math.min(ctx.map.w - 1e-3, Math.max(1e-3, spot.x));
  spot.y = Math.min(ctx.map.h - 1e-3, Math.max(1e-3, spot.y));
  return spot;
}

/** One tick of area `a` following its owner's aim: toward the aim point, at most `f.speed` m/s. True when it moved. */
export function followAim(ctx: SimContext, a: AreaEntity, f: AreaFollow): boolean {
  const to = targetOf(ctx, a, f);
  if (!to) return false;
  const dx = to.x - a.x;
  const dy = to.y - a.y;
  const d = smath.hypot(dx, dy);
  if (d < 1e-9) return false;
  const k = Math.min(1, (f.speed * TICK_DT) / d);
  a.x += dx * k;
  a.y += dy * k;
  // Its ground is wherever it is now (it lies on nothing: it comes down on it).
  a.originX = a.x;
  a.originY = a.y;
  return true;
}
