/**
 * Where a round goes up or down: the one vertical aim, in the sim. A round
 * flies in a straight line from the shooter's muzzle (its chest) through its
 * aim point, under the one 2.5D line rule (sim/hitscan.ts `traceLine`).
 *
 * **Chest to chest** (the crouch round) is the aim point every soldier takes
 * without a thought, and the default: the chest of the first body along the
 * aim in plan, where the round enters it; with no body along it, level at the
 * shooter's chest. What follows, and nothing else:
 * - Standing to standing (and to a dummy) both ends are at AIM_HEIGHT: the
 *   line is level, exactly today's `traceRay` — over crates, sandbags and low
 *   walls (0.95 m), into walls — to the bit (tests/golden/).
 * - A crouched soldier (chest 0.65 m) right behind a low wall is covered: a
 *   standing enemy's round comes down from 1.2 m into the wall — its face, or
 *   its top where it comes down inside it. Far enough behind it (over half
 *   the distance to the shooter) he is exposed again, as geometry says.
 * - His own round rises from 0.65 m into the same wall: he must stand up to
 *   shoot over it. Nor does he see over it (sight is eye to eye, 0.75 m
 *   crouched: sim/los.ts `soldiersSee`), nor is he seen: crouch cover.
 * - On open ground a round finds a crouched body as it finds a standing one.
 * - A car's low bonnet or bed (a hull's steps: sim/world/steps.ts) is that low wall: no chest to aim at (`aimEntry`),
 *   crossed by a level round, in the way of one coming down to a crouched chest behind it.
 *
 * **A given aim point** (`Command.aimZ`, foundation P3c: `aimZ` m up,
 * `aimDist` along the aim) replaces the default — at a drone overhead, at a
 * mine on the floor. The line keeps going past it and ends at the first thing
 * it meets: a solid it passes below, the floor (coming down), or a body whose
 * band of heights it crosses inside the body's circle — the floor to the top
 * of its stance (sim/stance.ts: 1.8 m standing, 0.9 crouched), through its
 * side or down through its top; a round passing over a crouched body flies on.
 * Chest to chest is this rule with the aim point on the first body, so both
 * agree wherever the chest is the point aimed at.
 *
 * A line only ever ends at the first body (no penetration), so a body behind
 * the first one never changes where the round goes.
 */
import * as smath from "../core/smath";
import type { Target } from "./hitscan";
import { rayStepsAt, rayTarget, traceLine, traceRay, type HeightQuery, type RayResult } from "./hitscan";
import { BODY_TOP, chestAt, topAt } from "./stance";
import type { Span } from "./world/obb";
import { stepTarget } from "./world/steps";

/** A round's path: `traceRay`'s result, and the line's height where it ended and its climb (m per m along the floor). */
export interface ShotLine extends RayResult {
  /** Height of the line where it stopped (m): where it met a body or a solid (the floor: 0), or its height at its range. */
  z: number;
  rise: number;
}

/** Where a round is aimed: `z` m above the floor, `dist` m along the aim (`Command.aimZ` at `aimDist`). */
export interface AimPoint {
  readonly dist: number;
  readonly z: number;
}

/** An aim point nearer than this (m) is taken this far out: it is inside the muzzle's reach. */
export const MIN_AIM_DIST = 0.5;

/**
 * The chest a round is aimed at on this body (m): a crouched soldier's is lower (sim/stance.ts); a dummy stands; a
 * gunner up in a hull's ring stands on it (`lift`); a hull is aimed at level, at a standing chest's height.
 */
export const chestOf = (t: Target): number => (t.lift ?? 0) + chestAt(t.crouch ?? 0);

/** The top of this body (m): the band a line must cross to meet it runs from its bottom (`lift`, the floor) to here. */
export const topOf = (t: Target): number => t.top ?? (t.lift ?? 0) + (t.crouch === undefined ? BODY_TOP : topAt(t.crouch));

const hullSpan: Span = { enter: 0, exit: 0 };

/**
 * Where the aim from (x0, y0) along (dx, dy) enters body `b` in plan, as a chest to aim at (its far side in
 * `hullSpan`), or null. A box whose top steps along it (a car) is aimed at only where it is chest-high: where the aim
 * crosses only its low stretches (the bonnet, the bed), they are a low wall in front of what is behind them.
 */
function aimEntry(x0: number, y0: number, dx: number, dy: number, b: Target): number | null {
  const t = rayTarget(x0, y0, dx, dy, b, hullSpan);
  return t === null || !b.steps ? t : rayStepsAt(x0, y0, dx, dy, b, chestOf(b));
}

/**
 * One round from (x0, y0), `z0` above the floor (the shooter's chest), along
 * `angle` for `range` metres, through `aim` — or, with none, chest to chest:
 * aimed at the chest of the first body along it in plan (stopped by the first
 * solid its line passes below — a face, or a low block's top it comes down
 * into — else ending at that body), or, with no body along it, flying level
 * to its range (`traceRay`).
 */
export function traceShot(
  map: HeightQuery,
  targets: readonly Target[],
  x0: number,
  y0: number,
  z0: number,
  angle: number,
  range: number,
  aim: AimPoint | null = null,
): ShotLine {
  const dx = smath.cos(angle);
  const dy = smath.sin(angle);
  // The aim point: the one given, else the chest of the first body along the aim in plan where the round enters it.
  let first: Target | null = null;
  let dist = aim ? Math.max(MIN_AIM_DIST, aim.dist) : range;
  if (!aim) {
    let hull: Target | null = null;
    let hullExit = 0;
    for (const b of targets) {
      // Chest to chest aims at bodies with a chest: a mine in the dirt is struck only when aimed at (aimZ).
      if (b.band) continue;
      const t = aimEntry(x0, y0, dx, dy, b);
      if (t !== null && t < dist) {
        dist = t;
        first = b;
        hullExit = hullSpan.exit;
      }
    }
    // A hull first along the aim with a soldier standing up in it (a gunner in its ring): the round is aimed at him —
    // over the hull's roof if the line clears it, into the hull if not.
    if (first?.box) {
      hull = first;
      for (const b of targets) {
        if (b.box || b === hull) continue;
        const t = rayTarget(x0, y0, dx, dy, b);
        if (t !== null && t <= hullExit && (first === hull || t < dist)) {
          dist = t;
          first = b;
        }
      }
    }
  }
  const zAim = aim ? aim.z : first ? chestOf(first) : z0;
  if (zAim === z0) {
    // Level: today's bullet, to the bit.
    const r = traceRay(map, targets, x0, y0, angle, range, z0) as ShotLine;
    r.z = z0;
    r.rise = 0;
    return r;
  }
  // Up or down through the aim point (from inside a body, point blank: level).
  const rise = dist > 1e-9 ? (zAim - z0) / dist : 0;
  const r = traceSloped(map, targets, x0, y0, z0, dx, dy, rise, range);
  // Met at the chest it was aimed at: exactly there.
  if (r.target !== null && r.target === first && r.t === dist) r.z = zAim;
  return r;
}

/**
 * A round along a line already set (one coming out of a portal: sim/portals/rounds.ts): from (x0, y0), `z0` up,
 * along `angle`, climbing `rise` m per m (0: level, `traceRay` to the bit), for `range` m — to the first solid it
 * passes below, the floor coming down, or the first body whose band it crosses.
 */
export function traceAlong(map: HeightQuery, targets: readonly Target[], x0: number, y0: number, z0: number, angle: number, rise: number, range: number): ShotLine {
  if (rise === 0) {
    const r = traceRay(map, targets, x0, y0, angle, range, z0) as ShotLine;
    r.z = z0;
    r.rise = 0;
    return r;
  }
  return traceSloped(map, targets, x0, y0, z0, smath.cos(angle), smath.sin(angle), rise, range);
}

/**
 * A line climbing `rise` m per m from (x0, y0, z0) along (dx, dy), `range` m
 * along the floor: the first solid it passes below, the floor where a falling
 * line reaches it, or the first body whose band it crosses inside its circle.
 */
function traceSloped(map: HeightQuery, targets: readonly Target[], x0: number, y0: number, z0: number, dx: number, dy: number, rise: number, range: number): ShotLine {
  const wall = traceLine(map, x0, y0, z0, dx, dy, rise, range);
  let end = wall ? wall.t : range;
  // Coming down over open floor, the ground stops it (a low block's top is a solid: traceLine meets it).
  const toFloor = rise < 0 ? -z0 / rise : Infinity;
  const floor = toFloor < end;
  if (floor) end = toFloor;
  let target: Target | null = null;
  for (const b of targets) {
    const t = bandEntry(b, x0, y0, z0, dx, dy, rise);
    if (t !== null && t < end) {
      end = t;
      target = b;
    }
  }
  const x = x0 + dx * end;
  const y = y0 + dy * end;
  if (target) return { end: "body", t: end, x, y, wall: null, target, z: z0 + rise * end, rise };
  if (floor) return { end: "floor", t: end, x, y, wall: null, target: null, z: 0, rise };
  if (wall) return { end: "wall", t: wall.t, x: wall.x, y: wall.y, wall, target: null, z: wall.z, rise };
  return { end: "floor", t: range, x, y, wall: null, target: null, z: z0 + rise * range, rise };
}

/** Heights this close to a band's edge count as inside it (m). */
const BAND_EPS = 1e-9;

/**
 * Where the line first is inside body `b` (distance along the floor), or
 * null: where it enters its circle, if its height there is within the band
 * (the floor to the body's top) — else, coming down from above the top,
 * where it drops through the top inside the circle.
 */
function bandEntry(b: Target, x0: number, y0: number, z0: number, dx: number, dy: number, rise: number): number | null {
  // A box whose top steps along it: the first of its stretches the line is inside (each one to its own top).
  if (b.steps) {
    let best: number | null = null;
    for (const s of b.steps) {
      const t = bandEntry(stepTarget(b, s), x0, y0, z0, dx, dy, rise);
      if (t !== null && (best === null || t < best)) best = t;
    }
    return best;
  }
  const enter = rayTarget(x0, y0, dx, dy, b, bandSpan);
  if (enter === null) return null;
  // A body in a band of heights (a mine, a box on a wall: Target.band); a gunner up on a hull (its `lift`); else the
  // floor to its stance's top.
  const top = b.band ? b.band.z1 : topOf(b);
  const bottom = b.band ? b.band.z0 : (b.lift ?? 0);
  const zIn = z0 + rise * enter;
  if (zIn <= top + BAND_EPS) {
    if (zIn >= bottom - BAND_EPS) return enter;
    // In under its band (a gunner standing up on a hull, a drone overhead): up through its bottom, if the line rises
    // into it inside the circle (or the box).
    if (rise <= 0 || bottom <= 0) return null;
    const up = (bottom - z0) / rise;
    return up <= bandSpan.exit ? up : null;
  }
  if (rise >= 0) return null;
  // Down through the top, if that is before the line leaves the circle (or the box).
  const t = (top - z0) / rise;
  return t <= bandSpan.exit ? t : null;
}

const bandSpan: Span = { enter: 0, exit: 0 };

/**
 * Would a round from (x0, y0), `z0` up, reach the chest `z` of a body of
 * radius `r` standing at (x, y) — solids alone, no bodies in between: the line
 * `traceShot` takes to where it enters the body. Bots hold their fire when it
 * would not (sim/bot-stance.ts).
 */
export function reaches(map: HeightQuery, x0: number, y0: number, z0: number, x: number, y: number, r: number, z: number): boolean {
  const dx = x - x0;
  const dy = y - y0;
  const d = smath.hypot(dx, dy);
  const enter = d - r;
  if (enter <= 1e-9) return true;
  return traceLine(map, x0, y0, z0, dx / d, dy / d, (z - z0) / enter, enter) === null;
}
