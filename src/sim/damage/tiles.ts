import { control } from "../hooks/control";
/**
 * Breakable tiles (docs/design/foundation.md §3.4, F2): damage to a wall
 * tile, and changes to the map's tiles kept in the state.
 *
 * A tile's material (content: MATERIALS, by wall name) says how many hit
 * points one tile of it takes (0: unbreakable — every one of the map's own)
 * and what it breaks into (rubble on open ground). `damageTile` takes a blow
 * (after the material's own resistance profile, if it names one): its hp
 * falls, and at 0 the tile breaks. `changeTile` writes a tile outright (a
 * placed wall, a door, the editor, tests); `resetTile` takes a change back.
 * Each keeps the tile as it now is in `state.tiles` (sorted by index: hashed
 * and snapshotted), applies it to the map (sim/game-map.ts: its `version`
 * moves when the tile's layers do) and emits `tile`; the client rebuilds its
 * level textures round it.
 *
 * A tile somebody raised and owns (sim/damage/owned-tiles.ts: sandbags, a
 * built wall, a hedge) has the hit points and the armour its owner gave it,
 * and broken it is what it was before, not rubble: `damageTile` asks.
 *
 * Tiles are not bodies: the damage hooks, which take a body's id, do not see
 * them.
 */
import { MATERIALS } from "../content";
import { isPrediction, type SimContext } from "../context";
import { SOLID, SOLID_BY_NAME, SOLID_HEIGHT, WALL, type WallName } from "../map-types";
import { ownedAt, ownerHooks, releaseTile } from "./owned-tiles";
import { profileOf, resist } from "./profiles";
import type { DamageInfo, OwnedTile, TileChange, TileMaterial } from "./types";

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
 * A blow on the wall tile (tx, ty) — a blast reaching its face, a satchel, a
 * round that struck it — through its material's profile (an owned tile's: its
 * owner's); the damage it took (0: open floor, off the map, or unbreakable).
 * At 0 hp it breaks: into what its material leaves — an owned tile into what
 * it was before it was raised.
 */
export function damageTile(ctx: SimContext, tx: number, ty: number, info: DamageInfo): number {
  if (isPrediction(ctx)) return 0;
  const hp = tileHp(ctx, tx, ty);
  if (hp <= 0) return 0;
  const map = ctx.map;
  const own = ownedAt(ctx, map.index(tx, ty));
  if (own) return damageOwned(ctx, own, tx, ty, hp, info);
  const material = materialAt(ctx, tx, ty);
  const blow = material.profile ? resist(profileOf(material.profile), info) : info;
  const dealt = Math.min(hp, Math.max(0, blow.damage));
  if (dealt <= 0) return 0;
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
 * A blow on owned tile (tx, ty), which has `hp` left: through its record's profile, if its owner's kind says it
 * counts; its hit points fall (`tile` says how many are left) and at none it is let go, broken; its owner is told
 * either way (sim/damage/owned-tiles.ts `TileOwner`).
 */
function damageOwned(ctx: SimContext, own: OwnedTile, tx: number, ty: number, hp: number, info: DamageInfo): number {
  let blow = own.profile ? resist(profileOf(own.profile), info) : info;
  const owner = ownerHooks(ctx, own);
  if (owner && ctx.hooks.entityDamage.size) {
    const p = control(ctx, "entityDamage", { entityId: owner.e.id, kind: owner.e.kind, attackerId: blow.attackerId, source: blow.source, damage: blow.damage });
    if (!p) return 0;
    blow = { ...blow, damage: p.damage };
  }
  if (owner && blow.damage >= hp && ctx.hooks.entityDestroy.size && !control(ctx, "entityDestroy", { entityId: owner.e.id, kind: owner.e.kind, attackerId: blow.attackerId, source: blow.source })) blow = { ...blow, damage: Math.max(0, hp - 1) };
  const counts = !owner?.hooks.counts || owner.hooks.counts(ctx, owner.e, blow);
  const dealt = counts ? Math.min(hp, Math.max(0, blow.damage)) : 0;
  const left = hp - dealt;
  if (dealt > 0) {
    if (left > 0) {
      const map = ctx.map;
      changeTile(ctx, tx, ty, { hp: left, solid: map.solidAt(tx, ty), height: map.heightAt(tx, ty), wall: map.wallAt(tx, ty), flags: map.flagsAt(tx, ty) });
    } else releaseTile(ctx, tx, ty, true);
  }
  owner?.hooks.struck?.(ctx, owner.e, tx, ty, blow, dealt, left);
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
  const floor = tile.floor ?? list.find(t => t.i === i)?.floor;
  if (floor !== undefined) change.floor = floor;
  let at = list.length;
  while (at > 0 && list[at - 1]!.i > i) at--;
  if (at > 0 && list[at - 1]!.i === i) list[at - 1] = change;
  else list.splice(at, 0, change);
  map.setTile(change);
  ctx.emit("tile", { tx, ty, hp: change.hp, broke, solid: change.solid, height: change.height, wall: change.wall, flags: change.flags });
  return true;
}

/**
 * Take the change of tile (tx, ty) back: it is the map's own tile again, and the state keeps nothing for it (`tile`
 * says what it is now; `broke`: something that stood there came down). False off the map.
 */
export function resetTile(ctx: SimContext, tx: number, ty: number, broke = false): boolean {
  const map = ctx.map;
  if (!map.inBounds(tx, ty)) return false;
  const i = map.index(tx, ty);
  const list = ctx.state.tiles;
  let at = list.length;
  while (at > 0 && list[at - 1]!.i > i) at--;
  if (at > 0 && list[at - 1]!.i === i) list.splice(at - 1, 1);
  map.resetTile(i);
  ctx.emit("tile", { tx, ty, hp: 0, broke, solid: map.solidAt(tx, ty), height: map.heightAt(tx, ty), wall: map.wallAt(tx, ty), flags: map.flagsAt(tx, ty) });
  return true;
}
