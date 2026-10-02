/**
 * Rounds through portals (the portal gun): a hitscan round (sim/items/
 * hitscan.ts) whose line ends on a wall's face inside a linked portal's
 * opening (`roundInto`) flies on out of the other end — from the same place
 * on it (`−u` along its face: `roundOut`), its heading turned
 * (sim/portals/transit.ts), at the same height and slope, for what is left
 * of its range — to whatever it meets there, which may be another portal:
 * MAX_HOPS portals in all, then it strikes the face like any wall.
 *
 * The round's further legs are flown by sim/items/round-legs.ts (which sends
 * one on off a plate that reflects it too): each stretch is a `bullet` of its
 * own — the one that went in names the portal (`portal`), the next the
 * portal it came out of (`from`) and the metres flown before it (`after`:
 * its tracer follows on then). No portals, nothing changes: a round whose
 * line ends elsewhere never comes here.
 */
import type { SimContext } from "../context";
import type { ShotLine } from "../shot-line";
import { portalAt, throughPoint, type Link } from "./transit";

/** Portals one round goes through at most; at the next it strikes the face. */
export const MAX_HOPS = 3;
/** How far out of the other end's face (m) a round starts again, clear of its wall. */
const OFF_FACE = 1e-4;

/** The linked portal a round's line `r` went into (it ended on a wall's face, inside its opening), or null. */
export function roundInto(ctx: SimContext, r: ShotLine): Link | null {
  const hit = r.wall;
  if (r.end !== "wall" || !hit || hit.nz !== 0 || hit.post) return null;
  return portalAt(ctx.world, r.x, r.y, r.z, hit.nx, hit.ny);
}

/** Where a round that went into `l` at (x, y) starts again: the same place on the other end's face, a hair out of it (into `out`). */
export function roundOut(l: Link, x: number, y: number, out: { x: number; y: number }): { x: number; y: number } {
  throughPoint(l, x, y, out);
  out.x += l.to.nx * OFF_FACE;
  out.y += l.to.ny * OFF_FACE;
  return out;
}
