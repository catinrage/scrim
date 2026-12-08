/**
 * Jumps: a soldier moved by fiat from where it stands to somewhere else within one tick — a teleport to what it threw
 * (the `teleport` payload, sim/projectiles/teleport.ts), a swap of places with whoever a bolt struck (the `swap`
 * payload, sim/projectiles/swap.ts), a rewind to where it stood a few seconds ago (sim/items/worn-use.ts over
 * sim/history.ts). One set of rules for them all, so whatever content jumps a soldier does it the same way:
 *
 * - **Room** (`roomNear`): a body lands only where there is room for it — no solid tile (a shut door is one), prop,
 *   hull or wreck under it (sim/world/blockers.ts `roomAt`: the rule a soldier steps out of a hull by, and the reason
 *   what comes out of a portal is kept inside its free stretch), nothing that stands on the floor to be walked round
 *   (an emplacement's gun, a safe) and no standing dummy. Short of room exactly there, the body is pushed out of what
 *   it overlaps, as a walking one is (sim/collision.ts): the place it comes to counts when it is within `nudge` m and
 *   has room. Else there is none: no jump, and `warpFail` "no-room" says so. Other soldiers do not count: two on one
 *   spot are eased apart afterwards (sim/separate.ts), as after a spawn or a portal's exit.
 * - **What a jump keeps**: the soldier's velocity and its facing (a runner runs on; the next command turns it as
 *   ever), its stance, what it carries, its statuses and whatever its hands are doing (a reload, a pin out, a channel).
 * - **A seat**: whoever jumps leaves what it sat in first (`unseat`: its own item comes back up) — one sitting where
 *   it cannot be let out stays, and does not jump. A bot plans its way afresh from where it lands.
 * - `warp` announces each jump, after it; the client does not glide the body between the two places.
 *
 * Deterministic: no randomness, tiles and props in a fixed order.
 */
import * as smath from "../core/smath";
import { replan } from "./bot-nav";
import { moveCircle, type BoxObstacle, type CircleObstacle } from "./collision";
import type { SimContext } from "./context";
import { DUMMY, type DummyEntity } from "./dummies";
import type { SimEventMap } from "./events";
import { leaveSeat } from "./seats/seats";
import type { Soldier } from "./state";
import { roomAt, solidBoxesNear } from "./world/blockers";
import { LAYER } from "./world/entity";
import { kindOf } from "./world/kind-registry";
import type { Obb } from "./world/obb";

/** How far round a landing spot the things in a body's way are gathered (m): a nudge, two radii and a margin. */
const REACH = 3;
/** A body pushed out of something rests against it: touching, to within this (m), is room. */
const TOUCH = 1e-9;

const ids: number[] = [];
const boxPool: Obb[] = [];
const boxes: BoxObstacle[] = [];
const circles: CircleObstacle[] = [];
const circlePool: CircleObstacle[] = [];

function circle(x: number, y: number, r: number): void {
  const c = circlePool[circles.length] ?? (circlePool[circles.length] = { x: 0, y: 0, r: 0 });
  c.x = x;
  c.y = y;
  c.r = r;
  circles.push(c);
}

/** What stands in a body's way round (x, y) besides the tiles: the props, the standing dummies and what has a footprint (into `circles`, `boxes`). */
function gather(ctx: SimContext, x: number, y: number): void {
  circles.length = 0;
  for (const o of ctx.map.obstacles) if (Math.abs(o.x - x) < REACH + o.r && Math.abs(o.y - y) < REACH + o.r) circle(o.x, o.y, o.r);
  for (const id of ctx.world.near(x, y, REACH, LAYER.Body, ids)) {
    const d = ctx.world.get(id);
    if (d?.kind === DUMMY.id && (d as DummyEntity).resetTimer <= 0) circle(d.x, d.y, (d as DummyEntity).radius);
  }
  if (ctx.world.hasFootprints()) {
    for (const id of ctx.world.near(x, y, REACH, LAYER.Interact, ids)) {
      const e = ctx.world.get(id);
      const f = e ? kindOf(e).footprint?.(e) : null;
      if (f) circle(f.x, f.y, f.r);
    }
  }
  solidBoxesNear(ctx, x, y, REACH, boxPool, boxes);
}

/** Is there room for a body of radius `r` at (x, y), among what `gather` found round it? */
function clear(ctx: SimContext, x: number, y: number, r: number): boolean {
  if (!roomAt(ctx, x, y, r - TOUCH)) return false;
  for (const c of circles) if (smath.hypot(x - c.x, y - c.y) < c.r + r - TOUCH) return false;
  return true;
}

/**
 * Where a body of radius `r` can land at or near (x, y), into `out`: there, or — pushed out of what it overlaps there —
 * no further than `nudge` m off. False: no room.
 */
export function roomNear(ctx: SimContext, x: number, y: number, r: number, nudge: number, out: { x: number; y: number }): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  gather(ctx, x, y);
  if (clear(ctx, x, y, r)) {
    out.x = x;
    out.y = y;
    return true;
  }
  if (nudge <= 0) return false;
  // Pushed out as a walking body is: out of the bodies and props, the hulls, then the walls (the walls win).
  const at = moveCircle(ctx.map, circles, x, y, r, 0, 0, boxes);
  if (smath.hypot(at.x - x, at.y - y) > nudge || !clear(ctx, at.x, at.y, r)) return false;
  out.x = at.x;
  out.y = at.y;
  return true;
}

/**
 * `s` leaves what it sits in to jump (true: it sits in nothing now): out of a gun's or a station's seat where it
 * stands, its own item raised again. A seat with a door of its own (a vehicle's) lets it out only where there is room
 * to step out; boxed in, it stays (false).
 */
export function unseat(ctx: SimContext, s: Soldier): boolean {
  return s.seat < 0 || leaveSeat(ctx, s, "left");
}

/** What a `warp` says besides who and where. */
export type WarpInfo = Omit<SimEventMap["warp"], "soldierId" | "x" | "y" | "x2" | "y2">;

/**
 * Move living soldier `s` to (x, y) now — the caller has found room there (`roomNear`) and let it out of its seat
 * (`unseat`) — and announce it (`warp`, with `info`).
 */
export function warpSoldier(ctx: SimContext, s: Soldier, x: number, y: number, info: WarpInfo): void {
  const from = { x: s.x, y: s.y };
  s.x = x;
  s.y = y;
  ctx.world.touch(s);
  // A bot's path led from where it was: it plans again from here.
  if (s.bot) replan(s.bot);
  ctx.emit("warp", { soldierId: s.id, x: from.x, y: from.y, x2: x, y2: y, ...info });
}

/**
 * A `warpFail` reason of a jump that never began — what would do it still charging, no past to go back to: nothing
 * was tried, so there is nothing to see or hear where it would have gone; only whoever asked for it is told.
 */
export const neverBegan = (reason: string): boolean => reason === "charging" || reason === "empty";

/** A jump that did not happen (`warpFail`), at (x, y, z); `n`: the normal of what a bolt struck (a miss). */
export function warpFail(ctx: SimContext, soldierId: number, how: string, item: string, reason: string, x: number, y: number, z = 0, n?: { readonly nx?: number; readonly ny?: number; readonly nz?: number }): void {
  ctx.emit("warpFail", { soldierId, how, item, reason, x, y, z, nx: n?.nx ?? 0, ny: n?.ny ?? 0, nz: n?.nz ?? 0 });
}
