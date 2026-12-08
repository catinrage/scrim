/**
 * A new round puts the map back as its match began (docs/plan M6; sim/round-reset.ts `resetForRound` calls it once
 * what is round-scoped is gone; sim/world/start.ts keeps how the world was then):
 *
 * - **The map's pieces** — every entity that is not round-scoped and stood in the world as the match began: doors,
 *   switches, dummies, racks, vehicles, emplacements, a drone's station … — go back to how they were then, field for
 *   field (a door shut and locked again, a dummy standing whole, a truck where the map parked it, whole), unless their
 *   kind says how (`EntityKindDef.restore`: a rack holds a fresh gun). One the round took out of the world (a vehicle
 *   that blew up) is put back under its own id.
 * - **What the round brought** that is not round-scoped — a wreck, a vehicle the sandbox put down, a dummy placed by
 *   hand — goes ("round"), whoever sat in it out first.
 * - **The tiles** are the start's again: a door's doorway, a broken wall whole, any tile the round changed — each by
 *   the one tile-change path (sim/damage/tiles.ts: its `tile` event, the level rebuilt round it). What an owner raised
 *   is its owner's (sim/damage/owned-tiles.ts): an owner that went with the round has let go of it first.
 * - **The lamps** burn as they did (sim/lamps/lamps.ts: every switch as the map set it, every fuse back in).
 *
 * Not touched: the environment (the hour, the weather, the wet ground: a match's own, as a restart keeps it), and what
 * is round-scoped (sim/round-reset.ts `clearRound` took it already). A sim that never marked its start (none does
 * without a map populated) puts nothing back.
 */
import type { SimContext } from "./context";
import { sweepOwners } from "./damage/owned-tiles";
import { changeTile, resetTile, tileChange } from "./damage/tiles";
import type { TileChange } from "./damage/types";
import { leaveSeat } from "./seats/seats";
import { clonePlain } from "./snapshot";
import { gone, type Entity } from "./world/entity";
import { kindOf } from "./world/kind-registry";
import { startOf } from "./world/start";

/** The map back as its match began (see the header). How many things it set back, put back or took away. */
export function restoreMap(ctx: SimContext): number {
  const start = startOf(ctx.world);
  if (!start) return 0;
  // The tiles of owners that went with the round are the map's again now, not as the tick ends.
  sweepOwners(ctx);
  let n = 0;
  const standing = new Set<number>();
  // (A copy: what goes is taken out of the list.)
  for (const e of [...ctx.state.entities]) {
    if (gone(e) || kindOf(e).roundScoped) continue;
    const was = start.pieces.get(e.id);
    if (!was || was.kind !== e.kind) {
      unseat(ctx, e);
      ctx.world.remove(e, "round");
      n++;
      continue;
    }
    standing.add(e.id);
    if (setBack(ctx, e, was)) n++;
  }
  for (const was of start.pieces.values()) {
    if (standing.has(was.id)) continue;
    ctx.world.putBack(clonePlain(was));
    n++;
  }
  n += restoreTiles(ctx, start.tiles);
  if (!sameList(ctx.state.lamps, start.lamps)) {
    ctx.state.lamps = start.lamps.slice();
    n++;
  }
  return n;
}

/** Whoever sits in `e` (its seats: soldier ids) gets out: it is going. */
function unseat(ctx: SimContext, e: Entity): void {
  const seats = (e as { seats?: readonly number[] }).seats;
  if (!seats) return;
  for (const id of [...seats]) {
    const s = id >= 0 ? ctx.world.soldier(id) : undefined;
    if (s) leaveSeat(ctx, s, "gone");
  }
}

/** Piece `e` as it was (`was`): by its kind's own way, or field for field. Whether anything changed. */
function setBack(ctx: SimContext, e: Entity, was: Readonly<Entity>): boolean {
  const kind = kindOf(e);
  if (kind.restore) return kind.restore(ctx, e, was);
  if (JSON.stringify(e) === JSON.stringify(was)) return false;
  const rec = e as unknown as Record<string, unknown>;
  const then = was as unknown as Readonly<Record<string, unknown>>;
  for (const k of Object.keys(rec)) if (!Object.hasOwn(then, k)) delete rec[k];
  for (const k in then) rec[k] = clonePlain(then[k]);
  ctx.world.moved(e);
  return true;
}

/** Every tile the round changed (and nobody owns) is the start's again, in tile order. How many. */
function restoreTiles(ctx: SimContext, start: ReadonlyMap<number, Readonly<TileChange>>): number {
  const at = new Set<number>(start.keys());
  for (const t of ctx.state.tiles) at.add(t.i);
  for (const o of ctx.state.owned) at.delete(o.i);
  const w = ctx.map.w;
  let n = 0;
  for (const i of [...at].sort((a, b) => a - b)) {
    const now = tileChange(ctx, i);
    const was = start.get(i);
    if (now && was ? sameTile(now, was) : now === was) continue;
    const tx = i % w;
    const ty = Math.floor(i / w);
    if (was) {
      if (was.floor === undefined && now?.floor !== undefined) resetTile(ctx, tx, ty);
      changeTile(ctx, tx, ty, was);
    } else resetTile(ctx, tx, ty);
    n++;
  }
  return n;
}

const sameTile = (a: Readonly<TileChange>, b: Readonly<TileChange>): boolean =>
  a.hp === b.hp && a.solid === b.solid && a.height === b.height && a.wall === b.wall && a.flags === b.flags && a.floor === b.floor;

const sameList = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
