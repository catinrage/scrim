/**
 * Bullets chest to chest (the crouch round): the one 2.5D line rule
 * (sim/hitscan.ts `traceLine`) with the vertical aim every soldier takes
 * without a thought — a round leaves the shooter's chest and, when a body is
 * the first thing along the aim in plan, its line ends at that body's chest;
 * otherwise it flies level at the shooter's chest. Deterministic, in the sim:
 * the client never sends a vertical aim.
 *
 * What follows, and nothing else:
 * - Standing to standing (and to a dummy) both ends are at AIM_HEIGHT: the
 *   line is level, exactly today's `traceRay` — over crates, sandbags and low
 *   walls (0.95 m), into walls — to the bit (tests/golden/).
 * - A crouched soldier (chest 0.8 m) right behind a low wall is covered: a
 *   standing enemy's round comes down from 1.2 m into the wall — its face, or
 *   its top where it comes down inside it. Far enough behind it (about 3/8 of
 *   the distance to the shooter) he is exposed again, as geometry says.
 * - His own round rises from 0.8 m into the same wall: he must stand up to
 *   shoot over it. He still sees over it (sight is eye to eye, 1.1 m crouched:
 *   sim/los.ts `soldiersSee`), and is seen.
 * - On open ground a round finds a crouched body as it finds a standing one.
 *
 * A line only ever ends at the first body (no penetration), so a body behind
 * the first one never changes where the round goes.
 */
import type { Target } from "./hitscan";
import { rayCircle, traceLine, traceRay, type HeightQuery, type RayResult } from "./hitscan";
import { chestAt } from "./stance";

/** A round's path: `traceRay`'s result, and the line's height where it ended and its climb (m per m along the floor). */
export interface ShotLine extends RayResult {
  /** Height of the line where it stopped (m): a body's chest, where a solid met it, or the muzzle's height at its range. */
  z: number;
  rise: number;
}

/** The chest a round is aimed at on this body (m): a crouched soldier's is lower (sim/stance.ts); a dummy stands. */
export const chestOf = (t: Target): number => chestAt(t.crouch ?? 0);

/**
 * One round from (x0, y0), `z0` above the floor (the shooter's chest), along
 * `angle` for `range` metres: aimed at the chest of the first body along it
 * in plan, stopped by the first solid its line passes below (a face, or a
 * low block's top it comes down into), else ending at that body, or — with
 * no body along it — flying level to its range (`traceRay`).
 */
export function traceShot(map: HeightQuery, targets: readonly Target[], x0: number, y0: number, z0: number, angle: number, range: number): ShotLine {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  let first: Target | null = null;
  let tFirst = range;
  for (const b of targets) {
    const t = rayCircle(x0, y0, dx, dy, b.x, b.y, b.r);
    if (t !== null && t < tFirst) {
      tFirst = t;
      first = b;
    }
  }
  const zAim = first ? chestOf(first) : z0;
  if (zAim === z0) {
    // Level: today's bullet, to the bit.
    const r = traceRay(map, targets, x0, y0, angle, range, z0) as ShotLine;
    r.z = z0;
    r.rise = 0;
    return r;
  }
  // Up or down to the chest where the round enters the body (from inside it, point blank: level).
  const rise = tFirst > 1e-9 ? (zAim - z0) / tFirst : 0;
  const wall = traceLine(map, x0, y0, z0, dx, dy, rise, tFirst);
  if (wall) return { end: "wall", t: wall.t, x: wall.x, y: wall.y, wall, target: null, z: wall.z, rise };
  return { end: "body", t: tFirst, x: x0 + dx * tFirst, y: y0 + dy * tFirst, wall: null, target: first, z: zAim, rise };
}

/**
 * Would a round from (x0, y0), `z0` up, reach the chest `z` of a body of
 * radius `r` standing at (x, y) — solids alone, no bodies in between: the line
 * `traceShot` takes to where it enters the body. Bots hold their fire when it
 * would not (sim/bot-stance.ts).
 */
export function reaches(map: HeightQuery, x0: number, y0: number, z0: number, x: number, y: number, r: number, z: number): boolean {
  const dx = x - x0;
  const dy = y - y0;
  const d = Math.hypot(dx, dy);
  const enter = d - r;
  if (enter <= 1e-9) return true;
  return traceLine(map, x0, y0, z0, dx / d, dy / d, (z - z0) / enter, enter) === null;
}
