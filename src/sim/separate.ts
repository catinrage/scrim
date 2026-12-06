/**
 * Solid soldiers (the playtest round; `rules.solidSoldiers`, on by default):
 * living soldiers can't walk through each other — nor come closer than
 * their personal spaces allow (`spacing`: the sum of their actors'
 * `crowdRadius`, 0.8 m between two soldiers; the drawn soldier and its gun
 * are wider than the 0.3 m body walls, props, cover and rounds meet).
 *
 * - **Moving** (sim/soldiers.ts `moveSoldier`, its bodies from sim/soldier-step.ts `bodiesNear`):
 *   every other living soldier is a circle the mover slides round, like a
 *   pillar, as big as their spacing needs (`bodyRadius`). Only the mover
 *   moves: nobody pushes anybody. A soldier already closer to another than
 *   their spacing — dropped beside it by a spawn, a teleport or a portal's
 *   exit, or squeezed into it against a wall — may move away or along it
 *   but no closer: that body counts only as big as the gap left, so nobody
 *   pops out of anybody.
 * - **Separating** (`separateSoldiers`, once a tick after everyone has
 *   moved): living soldiers closer than their spacing are eased apart along the line
 *   between them — two on top of each other, along the first of
 *   SEPARATE.tries ways round (from one their ids pick) with room for a
 *   body — each at most SEPARATE.step a tick, so the deepest overlap is
 *   gone in a few ticks. A push never goes into a wall, a prop or a dummy
 *   (it slides along it); one of the two pinned, the other takes the rest.
 *   The velocity is left alone, and no footstep sounds.
 *
 * Crouched soldiers block like standing ones; the fallen don't. With the rule
 * off, soldiers pass through each other and nothing here runs. Deterministic:
 * roster order, no randomness.
 */
import * as smath from "../core/smath";
import { roomFor } from "./bot-nav";
import { moveCircle, NO_BOXES, type BoxObstacle, type CircleObstacle } from "./collision";
import type { SimContext } from "./context";
import type { Soldier } from "./state";
import { crowdOf, spacing } from "./teams/actors";
import type { KnownSoldier } from "./known";
import { solidBoxesNear } from "./world/blockers";
import { LAYER } from "./world/entity";
import type { Obb } from "./world/obb";
import { isAirborne } from "./br/types";

export const SEPARATE = {
  /** Most one soldier is moved apart from another in a tick (m): 2.56 m/s, two on one spot (0.8 m) in ten or so ticks. */
  step: 0.04,
  /** An overlap smaller than this is touching (rounding): left alone (m). */
  slack: 1e-6,
  /** Two on top of each other: the ways round tried for the one to go, from the one their ids pick. */
  tries: 8,
} as const;

type Body = Pick<KnownSoldier, "x" | "y" | "radius" | "actor">;

/**
 * How big living soldier `o` is to `s` moving (its circle's radius, `s`'s own being its body's): what keeps the two
 * their spacing apart, or — already closer — only what keeps them from getting closer still (their distance less
 * `s`'s radius; zero or less on top of each other: nothing holds `s` back).
 */
export function bodyRadius(s: Body, o: Body): number {
  const d = smath.hypot(o.x - s.x, o.y - s.y);
  const min = spacing(s, o);
  return (d < min - SEPARATE.slack ? d : min) - s.radius;
}

/** What a separating soldier must not be pushed into besides walls: the props and dummies round it (no soldiers). */
export type FixedBodies = (s: Soldier) => readonly CircleObstacle[];

/** Reused query buffers for `separateSoldiers` and its solid-box lookup (no per-tick allocations). */
const sepNear: number[] = [];
const sepBoxes: BoxObstacle[] = [];
const boxPool: Obb[] = [];
/** How far round a separating soldier solid boxes (vehicles, buildings, enemy Team Gates) are queried (m). */
const BOX_REACH = 2;

/** Ease every overlapping pair of living soldiers apart a little (the rule on). */
export function separateSoldiers(ctx: SimContext, fixed: FixedBodies): void {
  if (!ctx.state.rules.solidSoldiers) return;
  const list = ctx.state.soldiers;
  let maxCrowd = 0;
  for (let i = 0; i < list.length; i++) {
    const s = list[i]!;
    if (s.alive && !s.hidden) {
      const c = crowdOf(s);
      if (c > maxCrowd) maxCrowd = c;
    }
  }
  if (maxCrowd <= 0) return;
  for (let i = 0; i < list.length; i++) {
    const a = list[i]!;
    // Those riding inside a hull (Phase 8) or airborne (BR plane/glide) are out of everyone's way.
    if (!a.alive || a.hidden || isAirborne(a)) continue;
    const reach = crowdOf(a) + maxCrowd + SEPARATE.step * 4;
    for (const id of ctx.world.near(a.x, a.y, reach, LAYER.Body, sepNear)) {
      if (id <= a.id) continue;
      const b = ctx.world.soldier(id);
      // (Two of one crew out in the open — a quad's rider and pillion — sit where their seats put them.)
      if (!b || !b.alive || b.hidden || isAirborne(b) || (a.seat >= 0 && a.seat === b.seat)) continue;
      const min = spacing(a, b);
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      if (Math.abs(dx) >= min || Math.abs(dy) >= min) continue;
      const d = smath.hypot(dx, dy);
      if (d >= min - SEPARATE.slack) continue;
      const [ux, uy] = d > SEPARATE.slack ? [dx / d, dy / d] : apart(ctx, a, b, min);
      const need = min - d;
      // Half each, at most a step; what one could not take (a wall or solid box behind it), the other takes.
      const gone = push(ctx, fixed, b, ux, uy, Math.min(need / 2, SEPARATE.step));
      push(ctx, fixed, a, -ux, -uy, Math.min(need - gone, SEPARATE.step));
    }
  }
}

/** Solid boxes near `s` that separation must never push it into (vehicles, wrecks, buildings, enemy Team Gates). */
function boxesNear(ctx: SimContext, s: Soldier): readonly BoxObstacle[] {
  if (!ctx.world.hasBlockers()) return NO_BOXES;
  return solidBoxesNear(ctx, s.x, s.y, BOX_REACH, boxPool, sepBoxes, s.perch, s);
}

/** Move `s` up to `dist` along (ux, uy), sliding along walls, props, dummies and solid boxes; how far it got along that way. */
function push(ctx: SimContext, fixed: FixedBodies, s: Soldier, ux: number, uy: number, dist: number): number {
  if (dist <= 0) return 0;
  const map = ctx.map;
  const obstacles = map.obstacles.length > 0 ? [...fixed(s), ...map.obstacles] : fixed(s);
  const r = moveCircle(map, obstacles, s.x, s.y, s.radius, ux * dist, uy * dist, boxesNear(ctx, s));
  const along = (r.x - s.x) * ux + (r.y - s.y) * uy;
  s.x = r.x;
  s.y = r.y;
  ctx.world.touch(s);
  return Math.max(0, along);
}

/** Irrational turns (the golden ratio's), so the ways two stacked soldiers part differ from pair to pair. */
const PHI = 0.6180339887498949;

/**
 * The way `b` leaves `a` when they stand on top of each other: from an angle their ids pick, the first of
 * SEPARATE.tries ways round with room for a body at touching distance (the first way when none has).
 */
function apart(ctx: SimContext, a: Soldier, b: Soldier, min: number): [number, number] {
  const start = ((a.id * PHI + b.id * PHI * PHI) % 1) * 2 * Math.PI;
  for (let k = 0; k < SEPARATE.tries; k++) {
    const t = start + (k * 2 * Math.PI) / SEPARATE.tries;
    const ux = smath.cos(t);
    const uy = smath.sin(t);
    if (roomFor(ctx.map, a.x + ux * min, a.y + uy * min)) return [ux, uy];
  }
  return [smath.cos(start), smath.sin(start)];
}
