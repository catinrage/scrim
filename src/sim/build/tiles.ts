/**
 * What a building does to the map's tiles, through the sim's one tile-change path (sim/damage/tiles.ts
 * `changeTile`: kept in `state.tiles`, announced by `tile`, a restart puts the map back — as a shut door's tile is,
 * sim/doors/door.ts). So everything that reads the tile grid follows with no rule of its own: bodies, the 2.5D line
 * rule (rounds, sight, blasts), smoke and gas floods, the bots' paths, and on the client light, shadow, the fog of
 * war, the roof layer — and only the changed rectangle of the level's textures is uploaded.
 *
 * - **A roof** (`ObjectGeometry.roof`: a tent): while the building stands whole, the tiles under its box are covered
 *   (TILE_FLAG.Covered) — no sun and no rain under it, a shell bursts on it, a drone's camera does not see in. Gone,
 *   they are as the map had them.
 * - **A tile building** (`TileGeometry`: sandbags, a wall, a gate): its tiles are its own (sim/damage/owned-tiles.ts
 *   — raised through nothing that stands there, restored exactly when it goes) and rise as it is built: `height` ×
 *   how far it is built, in steps of TILE_STEP, of its definition's material. A plan staked and not begun
 *   (`progress` 0) has raised nothing. Its tiles carry the building's hit points and its armour: a blow on one is a
 *   blow on it (sim/build/harm.ts `tileStruck`), and a tile that breaks brings it down. A work may hold its tiles
 *   down for a while (WORKS `lowered`: a gate open): they stay its own.
 */
import type { SimContext, SimWhole } from "../context";
import { lowerTile, raiseRefusal, raiseTile, releaseTiles, setOwnedHp, type RaiseRefusal } from "../damage/owned-tiles";
import { changeTile } from "../damage/tiles";
import { TILE_FLAG } from "../map-types";
import { obb } from "../world/obb";
import { boxOf, tilesIn } from "./geometry";
import type { BuildingDef, BuildingEntity } from "./types";
import { workOf } from "./work-registry";
import type { Known } from "../known";

/** A tile building rises in steps this tall (m): a tile change every step, not every tick. */
export const TILE_STEP = 0.1;

const box = obb();

/** How tall a tile building's tiles stand when it is `progress` built: its height's share, up to the next step. */
export function raisedAt(def: BuildingDef, progress: number): number {
  const g = def.geometry;
  if (g.kind !== "tile" || progress <= 0) return 0;
  if (progress >= 1) return g.height;
  return Math.min(g.height, Math.ceil((g.height * progress) / TILE_STEP - 1e-9) * TILE_STEP);
}

/** Does one of building `e`'s works hold its tiles down now (a gate open)? */
function lowered(e: Readonly<Known<BuildingEntity>>, def: BuildingDef): boolean {
  if (e.progress < 1) return false;
  for (let i = 0; i < def.works.length; i++) {
    const work = def.works[i]!;
    if (workOf(work).lowered?.(work, e.work[i]!)) return true;
  }
  return false;
}

/**
 * Why tile building `e`'s tiles cannot rise to where it would be `progress` built (something stands on one, another
 * owner has one), or null: they can — or need not (they stand that tall already, an object has none).
 */
export function riseRefusal(ctx: SimWhole, e: Readonly<Known<BuildingEntity>>, def: BuildingDef, progress: number): RaiseRefusal | null {
  if (def.geometry.kind !== "tile" || raisedAt(def, progress) <= e.raised) return null;
  let why: RaiseRefusal | null = null;
  tilesIn(boxOf(def, e, box), (tx, ty) => void (why ??= raiseRefusal(ctx, e.id, tx, ty)));
  return why;
}

/**
 * Building `e`'s tiles as it is built now: a tile building's raised to its progress (when that moved a step) with
 * its hit points — or held down by one of its works —, an object's roof put over its tiles once it stands whole.
 * Called as its site is laid, whenever it is built on or mended, and when a work lets its tiles up or down. Why its
 * tiles could not rise (nothing changed), or null.
 */
export function syncTiles(ctx: SimContext, e: BuildingEntity, def: BuildingDef): RaiseRefusal | null {
  const g = def.geometry;
  if (g.kind !== "tile") {
    if (g.roof && e.progress >= 1) roof(ctx, e, def, true);
    return null;
  }
  const height = lowered(e, def) ? 0 : raisedAt(def, e.progress);
  if (height === e.raised) {
    if (height > 0) tilesIn(boxOf(def, e, box), (tx, ty) => setOwnedHp(ctx, tx, ty, e.hp));
    return null;
  }
  boxOf(def, e, box);
  if (height <= 0) {
    e.raised = 0;
    tilesIn(box, (tx, ty) => void lowerTile(ctx, tx, ty));
    return null;
  }
  const why = riseRefusal(ctx, e, def, e.progress);
  if (why !== null) return why;
  e.raised = height;
  tilesIn(box, (tx, ty) => void raiseTile(ctx, e.id, tx, ty, { height, wall: g.wall, hp: e.hp, profile: def.profile }));
  return null;
}

/** Building `e` is going (wrecked, taken down): its tiles are exactly what they were before it. */
export function clearTiles(ctx: SimContext, e: BuildingEntity, def: BuildingDef): void {
  const g = def.geometry;
  if (g.kind === "tile") {
    e.raised = 0;
    releaseTiles(ctx, e.id);
    return;
  }
  if (g.roof && e.progress >= 1) roof(ctx, e, def, false);
}

/** The tiles under building `e`'s box covered (`on`), or as covered as the map has them. */
function roof(ctx: SimContext, e: BuildingEntity, def: BuildingDef, on: boolean): void {
  const map = ctx.map;
  tilesIn(boxOf(def, e, box), (tx, ty) => {
    if (!map.inBounds(tx, ty)) return;
    const flags = map.flagsAt(tx, ty);
    const own = map.data.flags[map.index(tx, ty)]! & TILE_FLAG.Covered;
    const want = on ? flags | TILE_FLAG.Covered : (flags & ~TILE_FLAG.Covered) | own;
    if (want !== flags) changeTile(ctx, tx, ty, { hp: 0, solid: map.solidAt(tx, ty), height: map.heightAt(tx, ty), wall: map.wallAt(tx, ty), flags: want });
  });
}
