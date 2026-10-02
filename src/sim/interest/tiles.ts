/**
 * Does a player see a tile, or a lamp (sim/interest/knowledge.ts: what changes out of sight is learnt when its place
 * is seen)? Judged on the map as it is now, by the player's view (sim/perception/player.ts):
 *
 * - a **tile** that is floor or a low solid now: the air over its middle, at chest height (who sees that sees a wall
 *   gone, a crate put down); one that is wall-high now: any of its faces with open floor before it (a shut door from
 *   either side) — its own middle is inside it;
 * - a **lamp**: its head, the floor under it, or the middle of its pool on any side (its light falling on the floor
 *   is seen from where the lamp itself is not).
 *
 * Pure questions: nothing written.
 */
import type { SimWhole } from "../context";
import { DARK_SIGHT } from "../dark-sight";
import { viewSeesPoint, type PlayerView } from "../perception/player";

/** A solid at least this tall (m) is seen by its faces: an eye on the ground does not see its top. */
const FACE_FROM = 1.5;
/** The height a place is judged at (m): a chest's. */
const SEEN_Z = 1;
/** How far out from a wall tile's middle its face is judged (m): just clear of it. */
const FACE_OUT = 0.55;

const SIDES: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** The view sees tile (tx, ty) as the map has it now. */
export function tileSeen(ctx: SimWhole, view: Readonly<PlayerView>, tx: number, ty: number): boolean {
  if (view.all) return true;
  const map = ctx.map;
  const h = map.heightAt(tx, ty);
  const cx = tx + 0.5;
  const cy = ty + 0.5;
  if (h < FACE_FROM) return viewSeesPoint(ctx, view, cx, cy, Math.max(h + 0.05, SEEN_Z));
  for (const [dx, dy] of SIDES) {
    if (map.heightAt(tx + dx, ty + dy) >= SEEN_Z) continue;
    if (viewSeesPoint(ctx, view, cx + dx * FACE_OUT, cy + dy * FACE_OUT, SEEN_Z)) return true;
  }
  return false;
}

/** A lamp as the rule reads one (sim/lamps/lamps.ts `mapLamps`): where it hangs, how far it shines. */
export interface LampPlace {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
}

/** The view sees whether lamp `l` burns: its head, the floor under it, or the middle of its pool on any side. */
export function lampSeen(ctx: SimWhole, view: Readonly<PlayerView>, l: Readonly<LampPlace>): boolean {
  if (view.all) return true;
  if (viewSeesPoint(ctx, view, l.x, l.y, l.z) || viewSeesPoint(ctx, view, l.x, l.y, SEEN_Z)) return true;
  const out = (l.radius * DARK_SIGHT.lamp) / 2;
  for (const [dx, dy] of SIDES) if (viewSeesPoint(ctx, view, l.x + dx * out, l.y + dy * out, SEEN_Z)) return true;
  return false;
}
