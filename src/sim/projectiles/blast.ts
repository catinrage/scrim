/**
 * What grenades do when they go off (PLAN §4 "Grenades"):
 *
 * - **HE**: `explode`, then every body within HE.radius takes up to 95
 *   damage, falling off linearly with the distance to its nearest point, if
 *   the blast reaches its torso through the tile height field (`clearLine`:
 *   walls stop it, a crate shields a blast on the floor, a grenade on a crate
 *   top reaches over the block). It hurts the thrower, and teammates only with
 *   friendly fire. Armour, god mode and deaths go through `applyDamage`
 *   (sim/damage/damage.ts), as an `explosive` blow.
 *   It shoves loose weapons and grenades (sim/projectiles/blast-push.ts) and blows a
 *   hole through smoke (sim/smoke-carve.ts). Its bang numbs the ears of
 *   everyone near — thrower, teammates and bots too — by distance, half
 *   through a wall (HE.bang, sim/projectiles/bang.ts: `deafened`, so the audio muffles
 *   and rings and a bot hears less far for a few seconds).
 * - **Flashbang**: sim/projectiles/flash.ts (light and bang).
 * - **Smoke**: sim/smoke-clouds.ts.
 */
import type { SimContext } from "../context";
import { deafenAround } from "./bang";
import { pushLoose } from "./blast-push";
import { applyDamage } from "../damage/damage";
import { DUMMY, type DummyEntity } from "../dummies";
import type { Target } from "../hitscan";
import { clearLine } from "../los";
import { carveBlast } from "../smoke-carve";
import type { ProjectileEntity } from "./projectile";
import { LAYER } from "../world/entity";

export const HE = {
  /** Damage at the body, before armour. */
  damage: 95,
  /** Nothing beyond this reach (m, to the body's nearest point). */
  radius: 4.5,
  /** The blast's centre above the grenade (m), and the torso height it must reach. */
  lift: 0.2,
  bodyZ: 1.0,
  /** What it beats of facing armour (foundation F2: a Humvee's sides, not a tank's). */
  penetration: 0.5,
  /**
   * Its bang (sim/projectiles/bang.ts): `deafened` whole within 3 m, fading out by 14 m,
   * half through a wall — numb for ~4 s at arm's length, ~2 s at 8 m.
   */
  bang: { near: 3, far: 14, throughWall: 0.5, min: 0.05, z: 1 },
} as const;

/** HE damage (whole points) at `reach` metres from the body: 95 at the body, 0 from 4.5 m. */
export function heDamageAt(reach: number): number {
  if (reach >= HE.radius) return 0;
  return Math.round(HE.damage * (1 - Math.max(0, reach) / HE.radius));
}

/** An HE grenade goes off. */
export function explodeHe(ctx: SimContext, g: ProjectileEntity): void {
  ctx.emit("explode", { grenadeId: g.id, ownerId: g.owner, x: g.x, y: g.y, z: g.z, radius: HE.radius, item: g.item });
  // It blows a hole through any smoke it reaches (sim/smoke-carve.ts), which fills back in,
  // and shoves the weapons on the floor and the grenades about (sim/projectiles/blast-push.ts).
  carveBlast(ctx, g.x, g.y, HE.radius);
  pushLoose(ctx, g);
  const oz = g.z + HE.lift;
  // The bang numbs the ears of everyone near before the blow lands (one it kills goes down deafened: the ringing
  // fades while it is down), from where it went off (the audio rings from there).
  deafenAround(ctx, g.x, g.y, oz, HE.bang, { source: g.item, by: g.owner, fromX: g.x, fromY: g.y });
  for (const t of blastTargets(ctx, g)) {
    const distance = Math.hypot(t.x - g.x, t.y - g.y);
    const damage = heDamageAt(distance - t.r);
    // To the torso, crouched or not: a grenade on the low wall a soldier crouches behind still reaches him.
    if (damage <= 0 || !clearLine(ctx.map, g.x, g.y, oz, t.x, t.y, HE.bodyZ)) continue;
    const angle = distance > 1e-6 ? Math.atan2(t.y - g.y, t.x - g.x) : 0;
    applyDamage(ctx, t.id, {
      attackerId: g.owner,
      // What was thrown: the kill feed's icon.
      source: g.item,
      damage,
      angle,
      x: t.x - Math.cos(angle) * t.r,
      y: t.y - Math.sin(angle) * t.r,
      z: HE.bodyZ,
      distance,
      type: "explosive",
      penetration: HE.penetration,
      byId: g.id,
      fromAbove: false,
    });
  }
}

const near: number[] = [];

/**
 * Bodies an HE blast can hurt: living soldiers (the thrower too; teammates
 * only with friendly fire), then standing dummies — those whose reach comes
 * within HE.radius (the world's hash: ids ascending, soldiers in roster order).
 */
function blastTargets(ctx: SimContext, g: ProjectileEntity): Target[] {
  const ff = ctx.state.rules.friendlyFire;
  const out: Target[] = [];
  const ids = ctx.world.near(g.x, g.y, HE.radius, LAYER.Body, near);
  for (const id of ids) {
    const s = ctx.world.soldier(id);
    if (!s || !s.alive || (!ff && s.team === g.team && s.id !== g.owner)) continue;
    out.push({ kind: "soldier", id: s.id, x: s.x, y: s.y, r: s.radius });
  }
  for (const id of ids) {
    const d = ctx.world.get(id);
    if (d?.kind === DUMMY.id && (d as DummyEntity).resetTimer <= 0) out.push({ kind: "dummy", id: d.id, x: d.x, y: d.y, r: (d as DummyEntity).radius });
  }
  return out;
}
