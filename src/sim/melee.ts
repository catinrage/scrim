/**
 * The knife (PLAN §4): Fire slashes (45), Alt stabs (65, slower). A swing
 * strikes the nearest body within reach (`range` from the centre, plus the
 * body's radius) inside a frontal arc, unless a wall is in the way; with no
 * body in reach it strikes a wall in front, if one is that close. The blade
 * swings level at KNIFE_HEIGHT under the one line rule (sim/hitscan.ts
 * `traceLine`): it passes over crates, sandbags and low walls.
 */
import { angleDiff } from "../core/math";
import type { SimContext } from "./context";
import { damageTarget } from "./damage";
import { targetsFor } from "./firing";
import { traceLine, type Target } from "./hitscan";
import type { Soldier } from "./state";
import type { WeaponDef } from "./weapons-data";
import { LAYER } from "./world/entity";

/** Half-angle of the swing (radians). */
export const MELEE_ARC = 0.7;
/** Height of the blade (m). */
export const KNIFE_HEIGHT = 1.1;

/** The bodies in reach of a swing (the world's hash; reused). */
const near: number[] = [];

/** One swing. `heavy` = the stab. */
export function swingKnife(ctx: SimContext, s: Soldier, def: WeaponDef, heavy: boolean): void {
  const aim = s.aim;
  ctx.emit("melee", { soldierId: s.id, heavy, angle: aim });
  let best: Target | null = null;
  let bestD = Infinity;
  for (const t of targetsFor(ctx, s, ctx.world.near(s.x, s.y, def.range, LAYER.Body, near))) {
    const dx = t.x - s.x;
    const dy = t.y - s.y;
    const d = Math.hypot(dx, dy);
    if (d > def.range + t.r || d >= bestD) continue;
    if (d > 1e-6) {
      if (Math.abs(angleDiff(aim, Math.atan2(dy, dx))) > MELEE_ARC) continue;
      if (traceLine(ctx.map, s.x, s.y, KNIFE_HEIGHT, dx / d, dy / d, 0, Math.max(0, d - t.r))) continue;
    }
    best = t;
    bestD = d;
  }
  const damage = heavy ? (def.altDamage ?? def.damage) : def.damage;
  if (best) {
    const angle = bestD > 1e-6 ? Math.atan2(best.y - s.y, best.x - s.x) : aim;
    damageTarget(ctx, best, {
      attackerId: s.id,
      source: def.id,
      damage,
      angle,
      x: best.x - Math.cos(angle) * best.r,
      y: best.y - Math.sin(angle) * best.r,
      z: KNIFE_HEIGHT,
      distance: Math.max(0, bestD - best.r),
    });
    return;
  }
  const wall = traceLine(ctx.map, s.x, s.y, KNIFE_HEIGHT, Math.cos(aim), Math.sin(aim), 0, def.range);
  if (!wall) return;
  ctx.emit("impact", {
    soldierId: s.id,
    weapon: def.id,
    x: wall.x,
    y: wall.y,
    z: KNIFE_HEIGHT,
    nx: wall.nx,
    ny: wall.ny,
    nz: 0,
    surface: wall.post?.surface ?? ctx.map.wallSurface(wall.tx, wall.ty),
    ricochet: false,
  });
}
