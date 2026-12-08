/**
 * Owned tiles (docs/plan/milestones/buildings.md, batch 3): a tile of the map's height grid raised by an owner — a
 * building, a timed effect — which takes blows as a tile does, and is restored to exactly what it was when its owner
 * lets it go, or goes. The one mechanism for whatever raises the map for a while: sandbags and walls
 * (sim/build/tiles.ts), a gate's doorway, a hedge that grows and withers.
 *
 * - **An owner is an entity** (its id). `raiseTile` makes the tile solid at a height, of a material, with hit points;
 *   the state keeps who owns it and what it was (`state.owned`, sorted by tile: hashed and snapshotted). Everything
 *   else is the tile-change path's (sim/damage/tiles.ts `changeTile`): bodies, the 2.5D line rule, floods, the bots'
 *   grid, light, shadow, the fog of war and the level's textures follow each change with no rule of their own.
 * - **Never raised through anything** (`raiseRefusal`): off the map, on a solid that is not its own ("solid"), on
 *   another owner's tile ("owned"), or where something stands — a living body, a dummy, a hull, a gun's tripod, an
 *   object building's box, a door, a prop ("taken"). Its owner raising it again (higher, as it is built on) is asked
 *   nothing; raising it from the floor it was lowered to (a gate shutting) is asked again.
 * - **It takes blows** through the tile health there is (`damageTile`: its hit points in its `TileChange`, the
 *   record's armour profile), tile by tile. At none it breaks: it is the map's again, the record is gone, and the
 *   `tile` event says `broke`. Its owner's kind may have a say (`EntityKindDef.tiles`): which blows count (a
 *   friend's), and what a blow or a break means to it (a building comes down).
 * - **Restored exactly**: `releaseTile` / `releaseTiles` put back what the record kept — the change the state had
 *   for the tile, or none at all — so the state is to the bit what it was before the owner came. `lowerTile` does the
 *   same and keeps the record (a gate open: the doorway is still its own). An owner that leaves the world without
 *   letting go is swept up as the tick ends (`sweepOwners`).
 */
import { isPrediction, type SimContext, type SimRead, type SimWhole } from "../context";
import { DOOR } from "../doors/door";
import { SOLID, SOLID_HEIGHT, WALL, type SolidKind, type WallName } from "../map-types";
import { LAYER, type Entity } from "../world/entity";
import { kindOf } from "../world/kind-registry";
import { obb, tileOut, type Push } from "../world/obb";
import { changeTile, resetTile, tileChange } from "./tiles";
import type { DamageInfo, OwnedTile, TileChange } from "./types";

/** What an owner asks of a tile it raises. */
export interface RaiseSpec {
  /** How tall it stands (m): above 0. */
  readonly height: number;
  /** What it is made of (map-types WALL): its surface for a round, and its look. */
  readonly wall: WallName;
  /** Hit points it has (0: it cannot be broken). */
  readonly hp: number;
  /** How it resists blows (a PROFILES id; absent: every point counts). */
  readonly profile?: string;
}

/** Why a tile cannot be raised: see the file's comment. */
export type RaiseRefusal = "off" | "solid" | "owned" | "taken";

/** What an owner's kind makes of its tiles (`EntityKindDef.tiles`). */
export interface TileOwner<E extends Entity = Entity> {
  /** Does the blow `info` (after the tile's armour) count against a tile of `e`'s? Absent: every blow does. */
  counts?(ctx: SimContext, e: E, info: DamageInfo): boolean;
  /**
   * Tile (tx, ty) of `e`'s was struck: it took `dealt` and has `left` hit points — at 0 it broke, and is the map's
   * again (the record is gone).
   */
  struck?(ctx: SimContext, e: E, tx: number, ty: number, info: DamageInfo, dealt: number, left: number): void;
}

/** The solid class of a tile `height` m tall: the lowest class that tall. */
export function solidFor(height: number): SolidKind {
  if (height <= 0) return SOLID.Floor;
  if (height <= SOLID_HEIGHT[SOLID.Low]! + 1e-6) return SOLID.Low;
  return height <= SOLID_HEIGHT[SOLID.Wall]! + 1e-6 ? SOLID.Wall : SOLID.Tall;
}

/** Where tile index `i` is, or would go, in the owned list (sorted by index). */
function slot(list: readonly OwnedTile[], i: number): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid]!.i < i) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** The record of tile index `i`, if somebody owns it. (Whose a raised tile is is the server's to know: sim/field-groups.ts `owned`.) */
export function ownedAt(ctx: Pick<SimWhole, "state">, i: number): OwnedTile | undefined {
  const list = ctx.state.owned;
  if (list.length === 0) return undefined;
  const o = list[slot(list, i)];
  return o && o.i === i ? o : undefined;
}

/** The entity that owns tile (tx, ty), or -1: nobody (the map's own, or off it). */
export function ownerOf(ctx: Pick<SimWhole, "state" | "map">, tx: number, ty: number): number {
  return ctx.map.inBounds(tx, ty) ? (ownedAt(ctx, ctx.map.index(tx, ty))?.owner ?? -1) : -1;
}

/** The tiles `owner` owns, in tile order. */
export function tilesOf(ctx: Pick<SimWhole, "state">, owner: number): OwnedTile[] {
  return ctx.state.owned.filter((o) => o.owner === owner);
}

const box = obb();
const push: Push = { nx: 0, ny: 0, depth: 0 };
const ids: number[] = [];
/** A body overlapping a tile by less than this (m) leans on it: it is not in it. */
const CLEAR = 0.01;
/** Every face of a tile (world/obb.ts FACE bits). */
const ALL_FACES = 15;

/** Does a circle at (x, y) of radius `r` reach into tile (tx, ty)? */
function reaches(tx: number, ty: number, x: number, y: number, r: number): boolean {
  const dx = x - Math.min(tx + 1, Math.max(tx, x));
  const dy = y - Math.min(ty + 1, Math.max(ty, y));
  const reach = Math.max(0, r - CLEAR);
  return dx * dx + dy * dy < reach * reach || (dx === 0 && dy === 0);
}

/**
 * Is something standing in tile (tx, ty) that a tile must not rise through — a living body, anything that is a body
 * or has a footprint (a dummy, a hull, a tripod, a building's box), a door, a prop? `owner` itself does not count.
 */
export function tileTaken(ctx: SimRead, owner: number, tx: number, ty: number): boolean {
  for (const o of ctx.map.obstacles) if (reaches(tx, ty, o.x, o.y, o.r)) return true;
  for (const d of ctx.world.all(DOOR)) if (d.tx === tx && d.ty === ty) return true;
  for (const id of ctx.world.near(tx + 0.5, ty + 0.5, Math.SQRT1_2, LAYER.Body | LAYER.Blocker | LAYER.Interact, ids)) {
    if (id === owner) continue;
    const s = ctx.world.soldier(id);
    if (s) {
      if (s.alive && !s.hidden && reaches(tx, ty, s.x, s.y, s.radius)) return true;
      continue;
    }
    const e = ctx.world.get(id);
    if (!e) continue;
    const kind = kindOf(e);
    const shape = kind.body?.(e);
    if (shape) {
      if (shape.shape === "box") {
        box.x = e.x;
        box.y = e.y;
        box.angle = e.angle;
        box.hl = shape.r - CLEAR;
        box.hw = shape.hw - CLEAR;
        if (tileOut(box, tx, ty, ALL_FACES, push)) return true;
      } else if (reaches(tx, ty, e.x, e.y, shape.r)) return true;
    }
    const foot = kind.footprint?.(e);
    if (foot && reaches(tx, ty, foot.x, foot.y, foot.r)) return true;
  }
  return false;
}

/** Why `owner` cannot raise tile (tx, ty) now, or null: it can. See the file's comment. */
export function raiseRefusal(ctx: SimWhole, owner: number, tx: number, ty: number): RaiseRefusal | null {
  const map = ctx.map;
  if (!map.inBounds(tx, ty)) return "off";
  const own = ownedAt(ctx, map.index(tx, ty));
  if (own && own.owner !== owner) return "owned";
  if (map.isSolid(tx, ty)) return own ? null : "solid";
  return tileTaken(ctx, owner, tx, ty) ? "taken" : null;
}

/**
 * `owner` raises tile (tx, ty) as `spec` says — or raises it again: higher, of another material, with other hit
 * points. Null: done; else why not (nothing changed). The first time, the state keeps what the tile was.
 */
export function raiseTile(ctx: SimContext, owner: number, tx: number, ty: number, spec: RaiseSpec): RaiseRefusal | null {
  if (isPrediction(ctx)) return null;
  const why = raiseRefusal(ctx, owner, tx, ty);
  if (why !== null) return why;
  const map = ctx.map;
  const i = map.index(tx, ty);
  const list = ctx.state.owned;
  const at = slot(list, i);
  let own = list[at];
  if (!own || own.i !== i) {
    const was = tileChange(ctx, i);
    own = { i, owner, was: was ? { hp: was.hp, solid: was.solid, height: was.height, wall: was.wall, flags: was.flags } : null, profile: spec.profile ?? "" };
    list.splice(at, 0, own);
  } else own.profile = spec.profile ?? "";
  changeTile(ctx, tx, ty, { hp: Math.max(0, spec.hp), solid: solidFor(spec.height), height: spec.height, wall: WALL[spec.wall], flags: map.flagsAt(tx, ty) });
  return null;
}

/**
 * The hit points of owned tile (tx, ty) set to `hp`, quietly: no event, nothing uploaded — its shape is as it was
 * (an owner whose own health its tile mirrors: a building built on, or mended). Nothing for a tile nobody owns.
 */
export function setOwnedHp(ctx: SimContext, tx: number, ty: number, hp: number): void {
  if (isPrediction(ctx) || !ctx.map.inBounds(tx, ty)) return;
  const i = ctx.map.index(tx, ty);
  const c = ownedAt(ctx, i) ? tileChange(ctx, i) : undefined;
  if (c && ctx.map.isSolid(tx, ty)) c.hp = Math.max(0, hp);
}

/** Tile index `i` as the record `own` kept it: the change the state had, or the map's own. */
function restore(ctx: SimContext, own: OwnedTile, broke: boolean): void {
  const w = ctx.map.w;
  const tx = own.i % w;
  const ty = (own.i - tx) / w;
  if (own.was) changeTile(ctx, tx, ty, own.was, broke);
  else resetTile(ctx, tx, ty, broke);
}

/** Owned tile (tx, ty) is lowered — as it was before it was raised — and stays its owner's (a gate open). False: nobody owns it. */
export function lowerTile(ctx: SimContext, tx: number, ty: number): boolean {
  if (isPrediction(ctx) || !ctx.map.inBounds(tx, ty)) return false;
  const own = ownedAt(ctx, ctx.map.index(tx, ty));
  if (!own) return false;
  restore(ctx, own, false);
  return true;
}

/** Tile (tx, ty) is let go: exactly what it was, and nobody's (`broke`: it was broken, not taken down). False: nobody owned it. */
export function releaseTile(ctx: SimContext, tx: number, ty: number, broke = false): boolean {
  if (isPrediction(ctx) || !ctx.map.inBounds(tx, ty)) return false;
  const list = ctx.state.owned;
  const i = ctx.map.index(tx, ty);
  const at = slot(list, i);
  const own = list[at];
  if (!own || own.i !== i) return false;
  list.splice(at, 1);
  restore(ctx, own, broke);
  return true;
}

/** Every tile of `owner`'s is let go, in tile order. How many. */
export function releaseTiles(ctx: SimContext, owner: number): number {
  if (isPrediction(ctx)) return 0;
  const mine = tilesOf(ctx, owner);
  const w = ctx.map.w;
  for (const o of mine) releaseTile(ctx, o.i % w, Math.floor(o.i / w));
  return mine.length;
}

/** As the tick ends: the tiles of owners that have left the world are the map's again (nothing where nothing is owned). */
export function sweepOwners(ctx: SimContext): void {
  const list = ctx.state.owned;
  if (list.length === 0) return;
  let gone: number[] | null = null;
  for (const o of list) if (!ctx.world.get(o.owner) && !gone?.includes(o.owner)) (gone ??= []).push(o.owner);
  if (gone) for (const owner of gone) releaseTiles(ctx, owner);
}

/** The entity that owns record `own` and what its kind makes of its tiles (null: it is gone, or its kind has no say). */
export function ownerHooks(ctx: SimContext, own: Readonly<OwnedTile>): { e: Entity; hooks: TileOwner } | null {
  const e = ctx.world.get(own.owner);
  const hooks = e ? kindOf(e).tiles : undefined;
  return e && hooks ? { e, hooks } : null;
}

export type { OwnedTile, TileChange };
