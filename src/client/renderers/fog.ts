/**
 * The fog of war for the world's entities (the rule the effects keep for
 * theirs, effects-core.ts FxEnv.hidden): a thing the local eye cannot see at
 * its height is not drawn unless it is the local player's own or a friend's
 * (itself, its team, its allies: sim/teams/teams.ts `friendly`); what belongs
 * to no team (a dummy, a weapon on the floor) always is — the GPU's fog still
 * dims it where the eye does not reach.
 */
import type { CameraView } from "../../render/frame";
import { friendly } from "../../sim/teams/teams";
import type { ClientContext } from "../system";
import { ownSoldier } from "../../sim/view";

const side = { id: -1, team: -1 };

/** Is a thing of soldier `owner` and `team` at (x, y), `z` up, drawn for the local player? */
export function seenByEye(ctx: ClientContext, owner: number, team: number, x: number, y: number, z: number): boolean {
  const vis = ctx.visibility;
  if (!vis.enabled || team < 0) return true;
  const me = ownSoldier(ctx.sim, ctx.localId);
  side.id = owner;
  side.team = team;
  if (!me || friendly(ctx.sim.state, me, side)) return true;
  return vis.canSee(x, y, z);
}

/** A hull is judged this share of its height up, at its middle and at each corner of its box. */
const HULL_SEEN = 0.6;
const CORNERS: readonly (readonly [number, number])[] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/**
 * Is a hull of soldier `owner` and `team` — a box `hull` at (x, y) heading `angle` — drawn for the local player? While
 * the eye sees its middle or any corner of it (a friend's and nobody's always). What a vehicle shows of itself asks
 * this one rule: its model (renderers/vehicle.ts) and its heat in the thermal view (systems/thermal.ts).
 */
export function hullSeenByEye(ctx: ClientContext, owner: number, team: number, x: number, y: number, angle: number, hull: { readonly length: number; readonly width: number; readonly height: number }): boolean {
  const z = hull.height * HULL_SEEN;
  if (seenByEye(ctx, owner, team, x, y, z)) return true;
  const c = Math.cos(angle);
  const n = Math.sin(angle);
  const hl = hull.length / 2;
  const hw = hull.width / 2;
  for (const [u, v] of CORNERS) if (ctx.visibility.canSee(x + c * u * hl - n * v * hw, y + n * u * hl + c * v * hw, z)) return true;
  return false;
}

/**
 * Is (x, y) within `margin` m of what the frame shows: the camera's view of the floor, or another view the frame
 * draws (a portal's window: client/sub-views.ts)? What stands on the map for good (a door, a switch) asks before
 * it draws.
 */
export function nearView(ctx: ClientContext, cam: CameraView, x: number, y: number, margin: number): boolean {
  const hh = cam.viewHeight / 2 + margin;
  const hw = (cam.viewHeight * ctx.aspect()) / 2 + margin;
  if (Math.abs(x - cam.x) <= hw && Math.abs(y - cam.y) <= hh) return true;
  return ctx.subViews?.near(x, y, margin) ?? false;
}
