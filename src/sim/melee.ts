/**
 * The knife (PLAN §4): Fire slashes (45), Alt stabs (65, slower). A swing
 * strikes the nearest body within reach (`range` from the centre, plus the
 * body's radius) inside a frontal arc, unless a wall is in the way; with no
 * body in reach it strikes a wall in front, if one is that close.
 */
import { angleDiff } from "../core/math";
import type { SimContext } from "./context";
import { damageTarget } from "./damage";
import { targetsFor } from "./firing";
import { traceTiles, type Target } from "./hitscan";
import type { Soldier } from "./state";
import type { WeaponDef } from "./weapons-data";

/** Half-angle of the swing (radians). */
export const MELEE_ARC = 0.7;
/** Height of the blade (m). */
export const KNIFE_HEIGHT = 1.1;

/** One swing. `heavy` = the stab. */
export function swingKnife(ctx: SimContext, s: Soldier, def: WeaponDef, heavy: boolean): void {
  const aim = s.aim;
  ctx.emit("melee", { soldierId: s.id, heavy, angle: aim });
  let best: Target | null = null;
  let bestD = Infinity;
  for (const t of targetsFor(ctx, s)) {
    const dx = t.x - s.x;
    const dy = t.y - s.y;
    const d = Math.hypot(dx, dy);
    if (d > def.range + t.r || d >= bestD) continue;
    if (d > 1e-6) {
      if (Math.abs(angleDiff(aim, Math.atan2(dy, dx))) > MELEE_ARC) continue;
      if (traceTiles(ctx.map, s.x, s.y, dx / d, dy / d, Math.max(0, d - t.r))) continue;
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
  const wall = traceTiles(ctx.map, s.x, s.y, Math.cos(aim), Math.sin(aim), def.range);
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
    surface: ctx.map.wallSurface(wall.tx, wall.ty),
    ricochet: false,
  });
}
