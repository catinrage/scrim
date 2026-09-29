/**
 * Breakable tiles (docs/design/foundation.md §3.4, F2): damage to a wall
 * tile, and changes to the map's tiles kept in the state.
 *
 * A tile's material (content: MATERIALS, by wall name) says how many hit
 * points one tile of it takes (0: unbreakable — every material today) and
 * what it breaks into (rubble on open ground). `damageTile` takes a blow
 * (after the material's own resistance profile, if it names one): its hp
 * falls, and at 0 the tile breaks. `changeTile` writes a tile outright (a
 * placed wall, the editor, tests). Either keeps the tile as it now is in
 * `state.tiles` (sorted by index: hashed and snapshotted), applies it to the
 * map (sim/game-map.ts: its `version` moves) and emits `tile`; the client
 * rebuilds its level textures round it.
 *
 * Tiles are not bodies: the damage hooks, which take a body's id, do not see
 * them.
 */
import { MATERIALS } from "../content";
import type { SimContext } from "../context";
import { SOLID, SOLID_BY_NAME, SOLID_HEIGHT, WALL, type WallName } from "../map-types";
import { profileOf, resist } from "./profiles";
import type { DamageInfo, TileChange, TileMaterial } from "./types";

const WALL_NAMES = Object.keys(WALL) as WallName[];

/** A tile's material (the wall material a solid is made of). */
export function materialAt(ctx: SimContext, tx: number, ty: number): TileMaterial {
  return MATERIALS.get(WALL_NAMES[ctx.map.wallAt(tx, ty)] ?? "sandstone");
}

/** The change kept for tile index `i`, if any. */
export function tileChange(ctx: SimContext, i: number): TileChange | undefined {
  const list = ctx.state.tiles;
  let lo = 0;
  let hi = list.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const c = list[mid]!;
    if (c.i === i) return c;
    if (c.i < i) lo = mid + 1;
    else hi = mid - 1;
  }
  return undefined;
}

/** Hit points a tile has left (0: open floor, or unbreakable). */
export function tileHp(ctx: SimContext, tx: number, ty: number): number {
  if (!ctx.map.inBounds(tx, ty) || !ctx.map.isSolid(tx, ty)) return 0;
  return tileChange(ctx, ctx.map.index(tx, ty))?.hp ?? materialAt(ctx, tx, ty).hp;
}

/**
 * A blow on the wall tile (tx, ty) — a blast reaching its face, a satchel —
 * through its material's profile; the damage it took (0: open floor, off the
 * map, or unbreakable). At 0 hp it breaks into what its material leaves.
 */
export function damageTile(ctx: SimContext, tx: number, ty: number, info: DamageInfo): number {
  const hp = tileHp(ctx, tx, ty);
  if (hp <= 0) return 0;
  const material = materialAt(ctx, tx, ty);
  const blow = material.profile ? resist(profileOf(material.profile), info) : info;
  const dealt = Math.min(hp, Math.max(0, blow.damage));
  if (dealt <= 0) return 0;
  const map = ctx.map;
  const left = hp - dealt;
  if (left > 0) {
    changeTile(ctx, tx, ty, { hp: left, solid: map.solidAt(tx, ty), height: map.heightAt(tx, ty), wall: map.wallAt(tx, ty), flags: map.flagsAt(tx, ty) });
    return dealt;
  }
  const into = material.breaksInto;
  const solid = into.solid === "floor" ? SOLID.Floor : SOLID_BY_NAME[into.solid];
  changeTile(ctx, tx, ty, { hp: 0, solid, height: SOLID_HEIGHT[solid]!, wall: map.wallAt(tx, ty), flags: map.flagsAt(tx, ty) | into.flags }, true);
  return dealt;
}

/**
 * Set tile (tx, ty) to `tile` (its hp left, layers and flags): kept in
 * `state.tiles`, applied to the map, announced by `tile` (`broke`: a wall
 * came down). False off the map.
 */
export function changeTile(ctx: SimContext, tx: number, ty: number, tile: Omit<TileChange, "i">, broke = false): boolean {
  const map = ctx.map;
  if (!map.inBounds(tx, ty)) return false;
  const i = map.index(tx, ty);
  const list = ctx.state.tiles;
  const change: TileChange = { i, hp: tile.hp, solid: tile.solid, height: tile.height, wall: tile.wall, flags: tile.flags };
  let at = list.length;
  while (at > 0 && list[at - 1]!.i > i) at--;
  if (at > 0 && list[at - 1]!.i === i) list[at - 1] = change;
  else list.splice(at, 0, change);
  map.setTile(change);
  ctx.emit("tile", { tx, ty, hp: change.hp, broke, solid: change.solid, height: change.height, wall: change.wall, flags: change.flags });
  return true;
}
