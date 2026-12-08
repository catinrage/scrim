/**
 * What hurts a building and what it does then (docs/plan/milestones/buildings.md "Health and repair"):
 *
 * - A blow (after its armour: its definition's profile, PROFILES — a round chips it, a blast wrecks it) takes hit
 *   points off; each is a `buildingHit` (the client's sparks and clangs). A site is hurt as a building is: half
 *   built, it has half as much to lose.
 * - A friend's blow does nothing without friendly fire (it still stops there: a wall of its own side).
 * - One of its works may take a blow itself (WORKS `struck`: a lamp's head, shot out — the mast is spared).
 * - At 0 it comes down (`buildingWrecked`): what it did stops, its tiles are the map's again, whoever was working on
 *   it lets go; it leaves the world, what its definition says goes off does (a depot's ammunition, when it stood
 *   whole), and a ruin lies where it stood (sim/build/ruin.ts).
 */
import { BUILDINGS } from "../content";
import type { SimContext } from "../context";
import type { TileOwner } from "../damage/owned-tiles";
import type { DamageInfo } from "../damage/types";
import { setOff } from "../projectiles/payloads";
import { friendly } from "../teams/teams";
import { release } from "./labour";
import { placeRuin } from "./ruin";
import { clearTiles, syncTiles } from "./tiles";
import type { BuildingDef, BuildingEntity } from "./types";
import { workOf } from "./work-registry";
import type { Known } from "../known";

/** How high over the floor a wrecked building's explosion goes off (m). */
const BLAST_Z = 0.4;

/** Did a friend of building `e`'s side deal this blow (its owner too)? */
function fromFriend(ctx: SimContext, e: Readonly<Known<BuildingEntity>>, attackerId: number): boolean {
  const by = attackerId >= 0 ? ctx.world.soldier(attackerId) : undefined;
  return by !== undefined && friendly(ctx.state, { id: e.owner, team: e.team }, by);
}

/** A blow landed on building `e` (its armour has had its say): the hit points it took. */
export function damageBuilding(ctx: SimContext, e: BuildingEntity, info: DamageInfo): number {
  if (e.dead || e.hp <= 0) return 0;
  const def = BUILDINGS.get(e.def);
  if (!ctx.state.rules.friendlyFire && fromFriend(ctx, e, info.attackerId)) {
    hit(ctx, e, info, 0);
    return 0;
  }
  // A work with a weak spot of its own takes what lands there (a lamp's head): the structure is spared.
  if (e.progress >= 1) {
    for (let i = 0; i < def.works.length; i++) {
      const work = def.works[i]!;
      if (workOf(work).struck?.(ctx, e, def, work, e.work[i]!, info)) return 0;
    }
  }
  const dealt = Math.min(e.hp, Math.max(0, info.damage));
  e.hp -= dealt;
  if (info.attackerId >= 0) {
    e.lastBy = info.attackerId;
    e.lastSource = info.source;
  }
  hit(ctx, e, info, dealt);
  if (e.hp <= 0) wreck(ctx, e, def);
  return dealt;
}

/**
 * A tile building's tiles are its body (sim/damage/owned-tiles.ts `TileOwner`): a friend's blow on one does not count
 * without friendly fire; one that counts is the building's — its hit points are the tile's, every tile of it the
 * same —, and a tile that breaks brings it down.
 */
export const BUILDING_TILES: TileOwner<BuildingEntity> = {
  counts: (ctx, e, info) => ctx.state.rules.friendlyFire || !fromFriend(ctx, e, info.attackerId),
  struck(ctx, e, _tx, _ty, info, dealt, left) {
    if (e.dead) return;
    const def = BUILDINGS.get(e.def);
    if (dealt > 0) {
      e.hp = left;
      if (info.attackerId >= 0) {
        e.lastBy = info.attackerId;
        e.lastSource = info.source;
      }
    }
    hit(ctx, e, info, dealt);
    if (dealt <= 0) return;
    if (left <= 0) wreck(ctx, e, def);
    else syncTiles(ctx, e, def);
  },
};

function hit(ctx: SimContext, e: Readonly<Known<BuildingEntity>>, info: DamageInfo, dealt: number): void {
  ctx.emit("buildingHit", { entityId: e.id, def: e.def, attackerId: info.attackerId, source: info.source, damage: dealt, hpLeft: e.hp, x: info.x, y: info.y, z: info.z, angle: info.angle, damageType: info.type, head: false });
}

/** Building `e` stops being one: its works end, its tiles are the map's again, whoever was working on it lets go. */
export function endBuilding(ctx: SimContext, e: BuildingEntity, def: BuildingDef): void {
  for (let i = 0; i < def.works.length; i++) {
    const work = def.works[i]!;
    workOf(work).ended?.(ctx, e, def, work, e.work[i]!);
  }
  clearTiles(ctx, e, def);
  release(ctx, e);
}

/** It comes down: `buildingWrecked`; it leaves the world, its explosion goes off if it stood whole, and its ruin lies there. */
export function wreck(ctx: SimContext, e: BuildingEntity, def: BuildingDef): void {
  if (e.dead) return;
  e.hp = 0;
  ctx.emit("buildingWrecked", { entityId: e.id, def: e.def, x: e.x, y: e.y, angle: e.angle, by: e.lastBy, source: e.lastSource, progress: e.progress });
  endBuilding(ctx, e, def);
  ctx.world.remove(e, "wrecked");
  // What it held goes off for everyone near, its own side too (nobody's blast: team -1), credited to whoever brought it down.
  if (def.explosion && e.progress >= 1) setOff(ctx, { id: e.id, owner: e.lastBy, team: -1, item: def.id, x: e.x, y: e.y, z: BLAST_Z, def: def.id }, def.explosion);
  placeRuin(ctx, e, def);
}
