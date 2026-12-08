/**
 * Called down out of the sky (the `call` behaviour: a scroll that calls a meteor — `CallAction`, sim/items/types.ts).
 * Fire pressed with one up in hand, on a point its user may call it on, starts a channel of the action's `time`
 * (sim/items/channel.ts) that needs Fire held all along; when it runs its time — the point the aim is on then still
 * good — what the action names is in the sky over that point: a projectile `height` m over its ground and `slant` m
 * back from it along the caller's aim (less where that would be off the map: it comes down steeper there), flying
 * straight at it so that it strikes that ground `fall` s later (`launch`; its own `incoming` whistles it in). It is the caller's — the blast, the kill — and one of the stack is
 * used up (`use`, then `useUp`).
 *
 * The point (`callPoint`): where the hands aim (the cursor on the floor). It must be within `range` m and one the
 * caller sees — the perception service's `canSeePoint` at its ground: on its screen, within the weather's
 * visibility, the line from its eyes clear of walls and dense smoke; a wall's top or a roofed floor counts as any
 * other ground. A press on a point that is not starts nothing, and `callRefused` says why (`callBlocked`: "range",
 * "unseen"). What is in the way of what comes down is the projectile's own to meet: a roof over the point takes the
 * strike (sim/roofs.ts: the mortar's rule), a tall wall beside it too.
 */
import * as smath from "../../core/smath";
import { PROJECTILES } from "../content";
import type { SimContext, SimRead } from "../context";
import { canSeePoint } from "../perception";
import { launchProjectile } from "../projectiles/launch";
import type { Soldier } from "../state";
import type { ActionBehaviour } from "./behaviour-registry";
import { startChannel } from "./channel";
import { stocked, type ItemInstance } from "./inventory";
import { useUp } from "./switching";
import type { CallAction, ItemDef } from "./types";
import type { KnownSoldier, OwnSoldier } from "../known";

/** How far over its ground (m) a point is judged seen: just off the floor, so the floor itself does not hide it. */
const SEEN_Z = 0.05;

/** An item's call action, if Fire or Alt is one. */
export const callOf = (def: ItemDef): CallAction | null => (def.fire?.kind === "call" ? def.fire : def.alt?.kind === "call" ? def.alt : null);

/** A point on the ground: where, and how high its ground stands (a floor: 0; a solid's top). */
export interface CallPoint {
  x: number;
  y: number;
  z: number;
}

/** Where `s`'s hands aim now: the point a call would come down on (written into `out`). */
export function callPoint(ctx: Pick<SimRead, "map">, s: Readonly<Pick<OwnSoldier, "x" | "y" | "aim" | "aimDist" | "punch">>, out: CallPoint = { x: 0, y: 0, z: 0 }): CallPoint {
  const aim = s.aim + s.punch;
  out.x = s.x + smath.cos(aim) * s.aimDist;
  out.y = s.y + smath.sin(aim) * s.aimDist;
  out.z = ctx.map.inBounds(Math.floor(out.x), Math.floor(out.y)) ? ctx.map.groundAt(out.x, out.y) : 0;
  return out;
}

/**
 * Why `s` cannot call what `action` names down on `at`, or null: it can. "range": further off than its range, or off
 * the map; "unseen": not a point it sees now.
 */
export function callBlocked(ctx: SimContext, s: Readonly<KnownSoldier>, action: CallAction, at: Readonly<CallPoint>): string | null {
  if (!ctx.map.inBounds(Math.floor(at.x), Math.floor(at.y)) || smath.hypot(at.x - s.x, at.y - s.y) > action.range) return "range";
  return canSeePoint(ctx, s, at.x, at.y, at.z + SEEN_Z) ? null : "unseen";
}

const point: CallPoint = { x: 0, y: 0, z: 0 };

/** How near the map's edge (m) what comes down may start: the edge itself stops everything, at any height. */
const EDGE = 1.5;

/**
 * How far back from `at` along (−dx, −dy) what comes down starts, `slant` m at most: less where that would put it
 * off the map or against its edge (nothing flies there) — steeper, straight down at the worst.
 */
function slantWithin(map: SimContext["map"], at: Readonly<CallPoint>, dx: number, dy: number, slant: number): number {
  let back = Math.max(0, slant);
  if (dx > 0) back = Math.min(back, (at.x - EDGE) / dx);
  else if (dx < 0) back = Math.min(back, (map.w - EDGE - at.x) / -dx);
  if (dy > 0) back = Math.min(back, (at.y - EDGE) / dy);
  else if (dy < 0) back = Math.min(back, (map.h - EDGE - at.y) / -dy);
  return Math.max(0, back);
}

/** Scrolls and their like: a press on a good point starts the channel (its button held all along), or calls at once. Soldiers only. */
export const callBehaviour: ActionBehaviour<CallAction> = {
  kind: "call",
  onPress: false,
  use(ctx, w, item, def, action, button) {
    const s = w.soldier;
    if (!s || !item || !button.pressed || w.hands.drawTimer > 0 || !stocked(item, ctx.state.rules)) return false;
    const at = callPoint(ctx, s, point);
    const why = callBlocked(ctx, s, action, at);
    if (why !== null) {
      ctx.emit("callRefused", { soldierId: s.id, item: def.id, reason: why, x: at.x, y: at.y });
      return false;
    }
    if (action.time > 0) startChannel(ctx, s, "call", item, action.time, button.bit, action.breaks);
    else call(ctx, s, item, def, action);
    return false;
  },
  botPress: () => "hold",
  finish(ctx, s, item, def) {
    const action = callOf(def);
    if (action) call(ctx, s, item, def, action);
  },
};

/**
 * `s` calls what `action` names down on where its hands aim now, if that is still a point it may: the projectile in
 * the sky over it, flying straight at it, and one of `item` used up. A point gone bad meanwhile: `callRefused`,
 * nothing used.
 */
function call(ctx: SimContext, s: Soldier, item: ItemInstance, def: ItemDef, action: CallAction): void {
  const at = callPoint(ctx, s, point);
  const why = callBlocked(ctx, s, action, at);
  if (why !== null) {
    ctx.emit("callRefused", { soldierId: s.id, item: def.id, reason: why, x: at.x, y: at.y });
    return;
  }
  ctx.emit("use", { soldierId: s.id, item: def.id });
  const flies = PROJECTILES.get(action.projectile);
  const aim = s.aim + s.punch;
  const dx = smath.cos(aim);
  const dy = smath.sin(aim);
  // From `slant` m back along the aim and `height` m up, straight at the point: there in `fall` s.
  const back = slantWithin(ctx.map, at, dx, dy, action.slant);
  const x = at.x - dx * back;
  const y = at.y - dy * back;
  const z = at.z + action.height;
  const t = Math.max(action.fall, 1e-3);
  launchProjectile(ctx, { def: flies.id, item: def.id, owner: s.id, team: s.team, x, y, z, vx: (at.x - x) / t, vy: (at.y - y) / t, vz: (at.z - z) / t, angle: aim, soldierId: s.id });
  useUp(ctx, s, item, def.drawTime);
}
