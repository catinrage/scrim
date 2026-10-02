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
 * - **A tile building** (`TileGeometry`: sandbags, a wall): its tiles are solid from the site's first moment and
 *   rise as it is built — `height` × how far it is built, in steps of TILE_STEP —, of its definition's material.
 *   Gone, they are floor again. This is the whole path; what a batch that ships walls adds is their content, their
 *   look, and tiles that take blows (MATERIALS' hit points bringing the building down).
 */
import type { SimContext } from "../context";
import { changeTile } from "../damage/tiles";
import { SOLID, SOLID_HEIGHT, TILE_FLAG, WALL, type SolidKind } from "../map-types";
import { obb } from "../world/obb";
import { boxOf, tilesIn } from "./geometry";
import type { BuildingDef, BuildingEntity } from "./types";

/** A tile building rises in steps this tall (m): a tile change every step, not every tick. */
export const TILE_STEP = 0.1;

const box = obb();

/** The solid class of a tile `height` m tall: the lowest class that tall. */
function solidFor(height: number): SolidKind {
  if (height <= 0) return SOLID.Floor;
  if (height <= SOLID_HEIGHT[SOLID.Low]! + 1e-6) return SOLID.Low;
  return height <= SOLID_HEIGHT[SOLID.Wall]! + 1e-6 ? SOLID.Wall : SOLID.Tall;
}

/** How tall a tile building's tiles stand when it is `progress` built: its height's share, up to the next step. */
export function raisedAt(def: BuildingDef, progress: number): number {
  const g = def.geometry;
  if (g.kind !== "tile") return 0;
  if (progress >= 1) return g.height;
  return Math.min(g.height, Math.ceil((g.height * progress) / TILE_STEP - 1e-9) * TILE_STEP);
}

/**
 * Building `e`'s tiles as it is built now: a tile building's raised to its progress (when that moved a step), an
 * object's roof put over its tiles once it stands whole. Called as its site is laid and whenever it is built on.
 */
export function syncTiles(ctx: SimContext, e: BuildingEntity, def: BuildingDef): void {
  const g = def.geometry;
  if (g.kind === "tile") {
    const height = raisedAt(def, e.progress);
    if (height === e.raised) return;
    e.raised = height;
    const solid = solidFor(height);
    const wall = WALL[g.wall];
    tilesIn(boxOf(def, e, box), (tx, ty) => void changeTile(ctx, tx, ty, { hp: 0, solid, height, wall, flags: ctx.map.flagsAt(tx, ty) }));
    return;
  }
  if (g.roof && e.progress >= 1) roof(ctx, e, def, true);
}

/** Building `e` is going (wrecked, taken down): its tiles are the map's again. */
export function clearTiles(ctx: SimContext, e: BuildingEntity, def: BuildingDef): void {
  const g = def.geometry;
  if (g.kind === "tile") {
    if (e.raised <= 0) return;
    e.raised = 0;
    const map = ctx.map;
    tilesIn(boxOf(def, e, box), (tx, ty) => {
      if (map.inBounds(tx, ty)) changeTile(ctx, tx, ty, { hp: 0, solid: SOLID.Floor, height: 0, wall: map.data.wall[map.index(tx, ty)]!, flags: map.flagsAt(tx, ty) });
    });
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
