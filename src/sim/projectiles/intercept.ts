/**
 * What flies, shot out of the air (Buildings: the Interceptor; a property any projectile's definition may carry:
 * `ProjectileDef.intercept`). A projectile is a query's target for nothing — it sweeps its own path
 * (sim/projectiles/projectile.ts) — and a round passes it by, unless the round is of a gun that looks for what
 * flies (`HitscanAction.flak`: sim/items/hitscan.ts). Then:
 *
 * - `flakTargets`: the projectiles in the air that gun's rounds may meet — those whose definition says what a round
 *   does to them, not the shooter's own nor its friends' (unless friendly fire is on) —, each as a target in a band
 *   of heights round where it flies, `pad` m wider than it is (a proximity fuze);
 * - `intercept`: one of them struck. By its definition: "detonate" — it goes off where it is, in the air, its
 *   payload its launcher's as ever (a blast up there reaches the bodies under it only as far as their tops are
 *   below it: sim/projectiles/blast.ts `air`); "destroy" — it is gone, spent, without going off. `intercepted`
 *   says which, where, whose, and who shot it.
 *
 * In the air: flying — not at rest, no dud — and clear of what is under it (`ALOFT`): a grenade rolling along the
 * floor is nobody's to shoot.
 */
import * as smath from "../../core/smath";
import { PROJECTILES } from "../content";
import type { SimContext, SimRead } from "../context";
import type { Target } from "../hitscan";
import { groundUnder } from "../roofs";
import { friendly, type Side } from "../teams/teams";
import { gone } from "../world/entity";
import { endProjectile, goOff, PROJECTILE, type ProjectileEntity } from "./projectile";
import type { Known } from "../known";

/** A projectile is in the air this far (m) over what is under it. */
export const ALOFT = 0.4;

/** Projectile `p` is in the air now: flying — not at rest, no dud — and clear of the ground (or the roof) under it. */
export function aloft(ctx: SimRead, p: Readonly<Known<ProjectileEntity>>): boolean {
  if (gone(p) || p.resting || p.dudAt >= 0) return false;
  return p.z - groundUnder(ctx.map, Math.floor(p.x), Math.floor(p.y), p.z) >= ALOFT;
}

/** A round's target is something that flies (one of `flakTargets`'). */
export const flies = (t: Readonly<Target>): boolean => t.kind === PROJECTILE.id;

const side = { id: -1, team: -1 };

/**
 * The projectiles in the air within `range` m of (x, y) that `shooter`'s rounds may meet, appended to `out`: see the
 * file's comment. In id order.
 */
export function flakTargets(ctx: SimContext, shooter: Readonly<Side>, x: number, y: number, range: number, pad: number, out: Target[]): Target[] {
  const st = ctx.state;
  for (const p of ctx.world.all(PROJECTILE)) {
    const def = PROJECTILES.get(p.def);
    if (!def.intercept || p.owner === shooter.id || !aloft(ctx, p)) continue;
    side.id = p.owner;
    side.team = p.team;
    if (!st.rules.friendlyFire && friendly(st, shooter, side)) continue;
    const r = def.radius + pad;
    if (smath.hypot(p.x - x, p.y - y) > range + r) continue;
    out.push({ kind: PROJECTILE.id, id: p.id, x: p.x, y: p.y, r, band: { z0: p.z - pad, z1: p.z + 2 * def.radius + pad } });
  }
  return out;
}

/** Who shot something out of the air: the soldier credited, with what, and from which mount (-1: its own hands). */
export interface Interceptor {
  readonly attackerId: number;
  readonly source: string;
  readonly mountId: number;
}

/**
 * Projectile `id` is struck in the air by `by`: what its definition's `intercept` says becomes of it (see the file's
 * comment). False: no projectile, or one nothing is said of — nothing happened.
 */
export function intercept(ctx: SimContext, id: number, by: Interceptor): boolean {
  const e = ctx.world.get(id);
  if (!e || e.dead || e.kind !== PROJECTILE.id) return false;
  const p = e as ProjectileEntity;
  const def = PROJECTILES.get(p.def);
  const how = def.intercept;
  if (!how) return false;
  ctx.emit("intercepted", { projectileId: p.id, def: p.def, item: p.item, ownerId: p.owner, attackerId: by.attackerId, source: by.source, x: p.x, y: p.y, z: p.z, how, ...(by.mountId >= 0 ? { mountId: by.mountId } : {}) });
  if (how === "detonate") goOff(ctx, p, def, null, true);
  else endProjectile(ctx, p, "shot-down");
  return true;
}
