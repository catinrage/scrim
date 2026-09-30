/**
 * Portals as data (the portal gun, ROADMAP Phase 4; foundation §3.6's
 * `portal` payload): what a portal bolt opens where it strikes a wall face —
 * its `PortalPayload`, in the projectile definition (src/sim/content/
 * portal.ts) — and the portal itself, an entity of the `portal` kind
 * (sim/portals/portal.ts) that copies the payload's numbers when it opens, so
 * every rule reads the portal, never a definition.
 *
 * A portal is an ellipse on a wall face: `half` m either side of its centre
 * along the face, from `bottom` to `top` m up. Each soldier owns one pair —
 * end 0 (blue, Fire) and end 1 (orange, Alt) —; a pair with both ends open is
 * linked, and what goes into one comes out of the other (sim/portals/
 * transit.ts). Its window (`reach`, `wide`) is how far out in front of the
 * other end the linked pair lets an eye see (sim/portals/sight.ts), and what
 * the client draws in front of it.
 */
import type { Entity } from "../world/entity";

/** What a portal bolt does where it strikes: opens its owner's portal `end` there (sim/portals/place.ts). */
export interface PortalPayload {
  readonly kind: "portal";
  /** Which end of its owner's pair it opens: 0 (blue: Fire), 1 (orange: Alt). */
  readonly end: number;
  /** The opening: half its width along the face (m), and the band it fills (m above the floor). */
  readonly half: number;
  readonly bottom: number;
  readonly top: number;
  /** The least height (m) of the solid whose face it opens on: walls and tall blocks, not low ones. */
  readonly wall: number;
  /** Its window: the half ellipse in front of the other end an eye sees through it — `reach` m out, `wide` m either side. */
  readonly reach: number;
  readonly wide: number;
}

/**
 * An open portal. The header's `x`, `y` are the centre of its opening on the
 * face (the face's line: a tile edge), `z` 0, `angle` its facing (the face's
 * outward normal); `owner` whose it is, `team` theirs.
 */
export interface PortalEntity extends Entity {
  /** 0 (blue) or 1 (orange): its pair's other end is the owner's other one. */
  end: number;
  /** The face's outward normal: one axis, ±1. */
  nx: number;
  ny: number;
  /** The solid tile whose face it is on. */
  tx: number;
  ty: number;
  /** The opening (the payload's). */
  half: number;
  bottom: number;
  top: number;
  /** Its window (the payload's). */
  reach: number;
  wide: number;
  /**
   * The free stretch of the face it sits in (open floor in front, nothing in
   * the way), in the world coordinate along the face — y for a face across x
   * (nx ≠ 0), x for one across y —, lo < hi. What comes out of it is kept
   * inside it.
   */
  lo: number;
  hi: number;
  /** When it opened (sim time, s). */
  since: number;
  // appended (the fix round: portals vanish with their gun)
  /**
   * The gun that holds it open: the uid of the item instance whose bolt opened it (NO_ITEM, −1: none — one a
   * sandbox action or a test opened). The moment that gun is no longer its owner's — dropped, fallen at its death,
   * gone at a respawn — the portal closes (`portalClose` "dropped", sim/portals/portal.ts).
   */
  gun: number;
}

/** A portal's two directions: its outward normal (n) and its tangent along the face (t = n turned a quarter left). */
export const tangentX = (p: Readonly<Pick<PortalEntity, "ny">>): number => -p.ny;
export const tangentY = (p: Readonly<Pick<PortalEntity, "nx">>): number => p.nx;
