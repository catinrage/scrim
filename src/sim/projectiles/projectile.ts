/**
 * The projectile kind (foundation §3.3, §3.6, F4): everything in flight —
 * today's grenades once they have left the hand (sim/items/throw.ts: pin,
 * hold, throw) — is an entity of the `projectile` kind, stepping in the
 * projectile phase, configured by its definition (PROJECTILES, content:
 * sim/projectiles/types.ts `ProjectileDef`).
 *
 * As the phase starts each motion does what its projectiles share (the
 * bounce motion gathers the bodies grenades bounce off: sim/projectiles/
 * motions.ts); then each projectile in id order burns its fuse, flies its
 * motion (events for what it meets), and goes off when its trigger says —
 * out of the world (`entityEnd` "went-off"), then its payload where it is
 * (PAYLOADS, sim/projectiles/payloads.ts): HE's blast, the flashbang's
 * flash, the smoke's cloud.
 */
import { PROJECTILES } from "../content";
import type { SimContext } from "../context";
import type { ItemId, ProjectileId } from "../items/types";
import { TICK_DT, type Team } from "../types";
import { PHASE, type Entity, type EntityKindDef } from "../world/entity";
import { MOTIONS, motionOf } from "./motions";
import { setOff } from "./payloads";
import type { ProjectileDef } from "./types";

/**
 * A projectile in the world: the header's `angle` is how the renderer turns
 * it (a grenade's tumble), `owner` who launched it. The fields after
 * `bounces` are the arming's (P4.2).
 */
export interface ProjectileEntity extends Entity {
  /** The launcher's team (a team index for everything from F6 on). */
  team: Team;
  /** What it is and does: a projectile definition's id ("he", "flash", "smoke"). */
  def: ProjectileId;
  /** What launched it: the kill feed's icon, the look (an item: "he"). */
  item: ItemId;
  /** Seconds until it goes off by itself (smoke: until it may start); -1: no fuse. */
  fuse: number;
  /** Tumble rate (rad/s). */
  spinRate: number;
  resting: boolean;
  /** Audible contacts so far. */
  bounces: number;
  /** m flown (arming, P4.2: not counted yet). */
  travelled: number;
  /** Armed (P4.2; a grenade always is). */
  armed: boolean;
}

export const PROJECTILE: EntityKindDef<ProjectileEntity> = {
  id: "projectile",
  phase: PHASE.Projectile,
  // Never a query target: a projectile sweeps its own path (foundation §3.6).
  layers: 0,
  extent: (p) => PROJECTILES.get(p.def).radius,
  interpolate: true,
  roundScoped: true,
  begin: (ctx) => {
    const all = ctx.world.all(PROJECTILE);
    for (const kind in MOTIONS) MOTIONS[kind as keyof typeof MOTIONS]?.begin?.(ctx, all);
  },
  step: stepProjectile,
};

/** What leaves a hand or a launcher: what flies (`def`) and what launched it (`item`), whose, where, how fast, its fuse and tumble. */
export interface ProjectileLaunch {
  readonly def: ProjectileId;
  readonly item: ItemId;
  readonly owner: number;
  readonly team: Team;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  /** s until it goes off by itself (-1: none); its definition's by default. */
  readonly fuse?: number;
  /** Tumble rate (rad/s); none by default. */
  readonly spinRate?: number;
  /** Where it points (the header's angle); 0 by default. */
  readonly angle?: number;
}

/** Put a projectile into the world (its one factory: the record's fields in a fixed order). */
export function spawnProjectile(ctx: SimContext, l: ProjectileLaunch): ProjectileEntity {
  const def = PROJECTILES.get(l.def);
  return ctx.world.spawn(PROJECTILE, {
    x: l.x,
    y: l.y,
    z: l.z,
    vx: l.vx,
    vy: l.vy,
    vz: l.vz,
    angle: l.angle ?? 0,
    owner: l.owner,
    team: l.team,
    def: def.id,
    item: l.item,
    fuse: l.fuse ?? def.fuse,
    spinRate: l.spinRate ?? 0,
    resting: false,
    bounces: 0,
    travelled: 0,
    armed: true,
  });
}

/** One tick of a projectile: its fuse burns, it flies, and it goes off when its trigger says. */
function stepProjectile(ctx: SimContext, p: ProjectileEntity): void {
  const def = PROJECTILES.get(p.def);
  if (p.fuse > 0) p.fuse = Math.max(0, p.fuse - TICK_DT);
  if (!p.resting) motionOf(p, def).fly(ctx, p, def);
  if (goesOff(p, def)) goOff(ctx, p, def);
}

/** Its fuse has run out; a rest-or-fuse one (smoke) also once it rests. */
const goesOff = (p: Readonly<ProjectileEntity>, def: ProjectileDef): boolean => p.fuse === 0 || (def.trigger === "rest-or-fuse" && p.resting);

/** `p` goes off: out of the world, then its payload where it is. */
export function goOff(ctx: SimContext, p: ProjectileEntity, def: ProjectileDef = PROJECTILES.get(p.def)): void {
  ctx.world.remove(p, "went-off");
  setOff(ctx, p, def.payload);
}
