/**
 * Sight through portals (the portal gun): the one rule the fog of war
 * (client/visibility.ts), team sight (the radar's spotting, sim/team-sight.ts)
 * and the bots (sim/bot-senses.ts) share, and what the client draws.
 *
 * Each portal of a linked pair shows a window in front of it: a half
 * ellipse on the floor, `reach` m out and `wide` m either side, showing the
 * same half ellipse in front of the other end, turned to match (a point `u`
 * along and `w` out from the other end shows `u` along and `w` out from this
 * one), as the other end sees it — from its peek point, PEEK in front of it
 * at eye height (the client renders that view: its fog of war is the other
 * end's). So an eye sees a point through the pair when:
 *
 * 1. the eye sees the window: it is in front of the entry, within its sight,
 *    and sees the window's spot (WINDOW_SPOT out on the floor) — the one line
 *    rule, smoke included (`lineOfSight`);
 * 2. the point is inside the exit's window half ellipse;
 * 3. the exit's peek point sees the point at its height (`lineOfSight`).
 *
 * Soldiers are seen eye to eye (the point at their eyes), as `soldiersSee`
 * sees them. Pure: the map, the clouds and the linked pairs.
 */
import type { HeightQuery } from "../hitscan";
import { lineOfSight } from "../los";
import type { SmokeCloud } from "../state";
import { EYE_HEIGHT } from "../types";
import type { PortalEntity } from "./types";
import { alongOf, outOf, pointX, pointY, type Link } from "./transit";
import type { Known } from "../known";

/** How far in front of a portal (m) its window's spot is: the floor an eye must see to see the window. */
export const WINDOW_SPOT = 0.4;
/** The height the window's spot is judged at (m): its floor. */
const SPOT_Z = 0.05;
/** How far in front of the other end (m) its view is taken from, at eye height: where one stepping out would look. */
export const PEEK = 0.35;

/** Is (x, y) inside portal p's window: the half ellipse `reach` out in front of it, `wide` either side? */
export function inWindow(p: Readonly<Known<PortalEntity>>, x: number, y: number): boolean {
  const w = outOf(p, x, y);
  if (w < 0 || w > p.reach) return false;
  const a = alongOf(p, x, y) / p.wide;
  const b = w / p.reach;
  return a * a + b * b <= 1;
}

/** Where an eye looks at portal p's window: WINDOW_SPOT in front of its centre, on the floor. */
export const spotX = (p: Readonly<Known<PortalEntity>>): number => pointX(p, 0, WINDOW_SPOT);
export const spotY = (p: Readonly<Known<PortalEntity>>): number => pointY(p, 0, WINDOW_SPOT);
/** Where portal p looks out from: PEEK in front of its centre (at EYE_HEIGHT). */
export const peekX = (p: Readonly<Known<PortalEntity>>): number => pointX(p, 0, PEEK);
export const peekY = (p: Readonly<Known<PortalEntity>>): number => pointY(p, 0, PEEK);

/** Does the eye at (ex, ey), `ez` up, see portal p's window (in front of it, within `sight` m of its spot, the spot in its line of sight)? */
export function seesWindow(map: HeightQuery, smokes: readonly SmokeCloud[], p: Readonly<Known<PortalEntity>>, ex: number, ey: number, ez: number, sight: number): boolean {
  if (outOf(p, ex, ey) <= 0) return false;
  const sx = spotX(p);
  const sy = spotY(p);
  const dx = sx - ex;
  const dy = sy - ey;
  if (dx * dx + dy * dy > sight * sight) return false;
  return lineOfSight(map, smokes, ex, ey, sx, sy, ez, SPOT_Z);
}

/** Does portal p see the point (x, y), `z` up, from its peek point (the point inside its window)? */
export function portalSees(map: HeightQuery, smokes: readonly SmokeCloud[], p: Readonly<Known<PortalEntity>>, x: number, y: number, z: number): boolean {
  return inWindow(p, x, y) && lineOfSight(map, smokes, peekX(p), peekY(p), x, y, EYE_HEIGHT, z);
}

/**
 * Does the eye at (ex, ey), `ez` up, see the point (x, y), `z` up, through
 * one of `links` (the rule above)? The first link it does through, in order;
 * null if none. `sight`: how far the eye sees (m).
 */
export function seenThrough(
  map: HeightQuery,
  smokes: readonly SmokeCloud[],
  links: readonly Link[],
  ex: number,
  ey: number,
  ez: number,
  x: number,
  y: number,
  z: number,
  sight: number,
): Link | null {
  for (const l of links) {
    if (!inWindow(l.to, x, y)) continue;
    if (!seesWindow(map, smokes, l.from, ex, ey, ez, sight)) continue;
    if (!lineOfSight(map, smokes, peekX(l.to), peekY(l.to), x, y, EYE_HEIGHT, z)) continue;
    return l;
  }
  return null;
}

/**
 * Where a point near link `l`'s exit appears to an eye at its entry: the
 * point through the pair the other way (behind the entry's face, where a
 * round aimed through the entry meets it) — into `out`.
 */
export function apparent(l: Link, x: number, y: number, out: { x: number; y: number }): { x: number; y: number } {
  const u = alongOf(l.to, x, y);
  const w = outOf(l.to, x, y);
  out.x = pointX(l.from, -u, -w);
  out.y = pointY(l.from, -u, -w);
  return out;
}

/** Where an eye's screen is (a bot's view, sim/bot-senses.ts `botView`): the rectangle's centre and half extents. */
export interface Screen {
  readonly x: number;
  readonly y: number;
  readonly halfWidth: number;
  readonly halfHeight: number;
}

/**
 * The first of `links` through which an eye at (ex, ey), `ez` up, sees a body
 * standing at (x, y) eye to eye (`z`: its eyes' height) with the entry's
 * window on `screen` (scaled by `scale`: a whiteout shrinks it); null if
 * none. What the bots and team sight ask (a player's fog of war is
 * `seenThrough`, its screen being wherever it looks).
 */
export function bodyThrough(
  map: HeightQuery,
  smokes: readonly SmokeCloud[],
  links: readonly Link[],
  ex: number,
  ey: number,
  ez: number,
  x: number,
  y: number,
  z: number,
  screen: Screen,
  scale: number,
): Link | null {
  for (const l of links) {
    if (!inWindow(l.to, x, y)) continue;
    const sx = spotX(l.from);
    const sy = spotY(l.from);
    if (Math.abs(sx - screen.x) > screen.halfWidth * scale || Math.abs(sy - screen.y) > screen.halfHeight * scale) continue;
    if (!seesWindow(map, smokes, l.from, ex, ey, ez, Infinity)) continue;
    if (!lineOfSight(map, smokes, peekX(l.to), peekY(l.to), x, y, EYE_HEIGHT, z)) continue;
    return l;
  }
  return null;
}
