/**
 * What a player knows of the world it cannot see just now (docs/plan principle 6; M7 "things that change out of
 * sight"): a door opened, a lamp switched, a tile built or broken, a gun dropped, where the player could not perceive
 * it, does not reach its screen until it could. A server keeps one `Knowledge` a player — what that player's replica
 * holds of the world's lasting things — and each tick moves it on by what the player perceives:
 *
 * - **tiles** (`state.tiles`): each changed tile as the player last saw its place (`learnTiles`);
 * - **lamps** (`state.lamps`): each lamp as it last saw it burn or not (`learnLamps`);
 * - **things**: the entities that stand or lie still (sim/interest/kinds.ts `keeps`: doors, racks, safes, wrecks,
 *   guns on the floor …), each as it was last seen — still there for the player after it is gone, until the player
 *   sees the place again (`learnThings`).
 *
 * It starts as the world is when it is made (`createKnowledge`): the map as placed is public — where its racks, doors
 * and guns are is the map's own data. A server makes one as the match starts and hands each player who joins a copy
 * (`copyKnowledge`): a late joiner knows the map, not what has happened on it since.
 *
 * **What a player learns of a place it walks into** is the place as it is — its tiles, its lamps, what stands and
 * lies there, the dead where they fell (a soldier lying dead is in the state like a living one) — and nothing of how
 * it came to be so: the events that made it are gone, and are not sent late. A tile learnt late is announced by a
 * `tile` event marked `late` (the client rebuilds the wall; no dust, no sound).
 *
 * Bodies are not kept here: a soldier's place is known only while it is perceived (it fades from the client as the
 * fog of war fades it today).
 *
 * Not sim state: nothing here is hashed, saved or read by the sim. `learn…` write the knowledge handed in and nothing
 * else.
 */
import type { SimRead } from "../context";
import type { TileChange } from "../damage/types";
import { GROUPS, projectEntity } from "../field-groups";
import { mapLamps } from "../lamps/lamps";
import { hearsAt } from "../perception/hearing";
import { viewReaches, type PlayerView } from "../perception/player";
import { clonePlain } from "../snapshot";
import { friendly } from "../teams/teams";
import type { Entity } from "../world/entity";
import { kindOf } from "../world/kinds";
import { entitySeen, interestOf, type Looking } from "./kinds";
import { lampSeen, tileSeen } from "./tiles";

/** Where a player's ear is (m), and the share of every reach it hears at (deafened: less). */
export interface Ear {
  readonly x: number;
  readonly y: number;
  readonly share: number;
}

export interface Knowledge {
  /** The tile changes as the player last saw each place, sorted by index (`state.tiles`' shape). */
  tiles: TileChange[];
  /** Each of the map's lamps as the player last saw it (`state.lamps`' shape). */
  lamps: number[];
  /** What stands and lies about as the player last saw each, by entity id: the copies its replica holds. */
  readonly things: Map<number, Entity>;
  /** The tiles learnt in the last `learnTiles` (their indices): what a `tile` event tells the client of. */
  readonly news: number[];
  /** The soldiers the player's replica held after the last state made for it (their ids), and the entities (each id's kind). */
  soldiers: Set<number>;
  entities: Map<number, string>;
}

const ONLOOKER = GROUPS.public | GROUPS.presence;
const SIDE = ONLOOKER | GROUPS.team;
const OWN = SIDE | GROUPS.owner;

/**
 * The knowledge of a player who knows the world as it is now and nothing of what comes: every lasting thing as an
 * onlooker sees it, every tile and lamp as it is (see the file's comment).
 */
export function createKnowledge(ctx: SimRead): Knowledge {
  const things = new Map<number, Entity>();
  for (const e of ctx.state.entities) {
    const rule = interestOf(e.kind);
    if (!rule.keeps?.(e)) continue;
    const rec = projectEntity(e, ONLOOKER);
    if (rec) things.set(e.id, rec as Entity);
  }
  return { tiles: ctx.state.tiles.map((c) => ({ ...c })), lamps: ctx.state.lamps.slice(), things, news: [], soldiers: new Set(), entities: new Map() };
}

/** A copy of `k` that shares nothing with it: a joining player's own. */
export function copyKnowledge(k: Readonly<Knowledge>): Knowledge {
  const things = new Map<number, Entity>();
  for (const [id, e] of k.things) things.set(id, clonePlain(e));
  return { tiles: k.tiles.map((c) => ({ ...c })), lamps: k.lamps.slice(), things, news: [], soldiers: new Set(k.soldiers), entities: new Map(k.entities) };
}

const sameTile = (a: Readonly<TileChange>, b: Readonly<TileChange>): boolean => a.hp === b.hp && a.solid === b.solid && a.height === b.height && a.wall === b.wall && a.flags === b.flags;

/** Do the two lists hold the same changes? */
function sameTiles(a: readonly TileChange[], b: readonly TileChange[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i]!.i !== b[i]!.i || !sameTile(a[i]!, b[i]!)) return false;
  return true;
}

/**
 * The tiles: each changed tile whose place the player sees now becomes what it is (`k.news`: their indices); the rest
 * stay as the player last saw them — or as the map was made, where it never saw them changed.
 */
export function learnTiles(ctx: SimRead, view: Readonly<PlayerView>, k: Knowledge): void {
  k.news.length = 0;
  const truth = ctx.state.tiles;
  const known = k.tiles;
  if (sameTiles(truth, known)) return;
  const w = ctx.map.w;
  const sees = (i: number): boolean => tileSeen(ctx, view, i % w, Math.floor(i / w));
  const next: TileChange[] = [];
  let a = 0;
  let b = 0;
  while (a < truth.length || b < known.length) {
    const t = truth[a];
    const had = known[b];
    const ti = t ? t.i : Number.POSITIVE_INFINITY;
    const ki = had ? had.i : Number.POSITIVE_INFINITY;
    if (ti === ki) {
      if (sameTile(t!, had!) || !sees(ti)) next.push(had!);
      else {
        next.push({ ...t! });
        k.news.push(ti);
      }
      a++;
      b++;
    } else if (ti < ki) {
      // Changed, and the player has never seen it so.
      if (sees(ti)) {
        next.push({ ...t! });
        k.news.push(ti);
      }
      a++;
    } else {
      // Remembered changed, and it is as the map made it again.
      if (sees(ki)) k.news.push(ki);
      else next.push(had!);
      b++;
    }
  }
  k.tiles = next;
}

/** The lamps: each one whose state the player sees now becomes what it is; the rest stay as it last saw them. */
export function learnLamps(ctx: SimRead, view: Readonly<PlayerView>, k: Knowledge): void {
  const truth = ctx.state.lamps;
  if (k.lamps.length !== truth.length) k.lamps = truth.slice();
  let lamps: ReturnType<typeof mapLamps> | null = null;
  for (let i = 0; i < truth.length; i++) {
    if (k.lamps[i] === truth[i]) continue;
    lamps ??= mapLamps(ctx.map);
    const l = lamps[i];
    if (!l || lampSeen(ctx, view, l)) k.lamps[i] = truth[i]!;
  }
}

/** Are two plain values the same, field for field (records of one kind: their keys are the same)? */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!same(a[i], b[i])) return false;
    return true;
  }
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  let n = 0;
  for (const key in x) {
    if (!same(x[key], y[key])) return false;
    n++;
  }
  for (const _ in y) n--;
  return n === 0;
}

/** The groups a view gets of entity `e`: an onlooker's; its side's for a friend's; its owner's for its own, or what it sits in; all but the server's for a spectator. */
function groupsOf(at: Looking, e: Readonly<Entity>, friend: boolean): number {
  const v = at.view;
  if (v.id < 0) return OWN;
  if (e.owner === v.id || (e as { seats?: readonly number[] }).seats?.includes(v.id)) return OWN;
  return friend ? SIDE : ONLOOKER;
}

/** Entity `e` as the view may know it now: the copy for its replica. */
function copyOf(at: Looking, e: Readonly<Entity>, friend: boolean): Entity | null {
  const rec = projectEntity(e, groupsOf(at, e, friend)) as Record<string, unknown> | null;
  if (rec && !friend) interestOf(e.kind).shape?.(at.view, e, rec);
  return rec as Entity | null;
}

/** How far round a thing's middle the cheap half of "is it seen" looks (m): as far as its kind says it reaches, and a little. */
const padOf = (e: Readonly<Entity>): number => kindOf(e).extent(e) + 1;

/**
 * The world's things as the player's replica holds them this tick, into `out` (cleared first), in id order: its own
 * and its friends'; what it sees or hears now, as it is; what it kept, as it last saw it — still, though it is gone,
 * until it sees the place. `ear`: where it hears from (null: nowhere).
 */
export function learnThings(at: Looking, ear: Readonly<Ear> | null, k: Knowledge, out: Entity[]): void {
  const { ctx, view } = at;
  const st = ctx.state;
  const things = k.things;
  out.length = 0;
  for (const e of st.entities) {
    const rule = interestOf(e.kind);
    if (rule.may && !rule.may(at, e)) {
      things.delete(e.id);
      continue;
    }
    const keeps = rule.keeps?.(e) === true;
    const friend = e.team >= 0 && view.id >= 0 && friendly(st, view, { id: e.owner, team: e.team });
    let rec: Entity | null = null;
    if (view.all || friend || e.owner === view.id) rec = copyOf(at, e, friend);
    else {
      const had = things.get(e.id);
      if (viewReaches(ctx, view, e.x, e.y, padOf(e))) {
        // Kept and unchanged: there is nothing to learn, whether it is in sight or not.
        const now = keeps && had ? copyOf(at, e, false) : null;
        if (now && same(now, had)) rec = had!;
        else if (entitySeen(at, e)) rec = now ?? copyOf(at, e, false);
      }
      if (!rec && ear && heard(ctx, ear, e)) rec = copyOf(at, e, false);
      if (!rec) {
        // Out of sight and hearing: as it was last seen, if it was.
        if (had) out.push(had);
        continue;
      }
    }
    if (!rec) continue;
    out.push(rec);
    if (keeps) things.set(e.id, rec);
    else things.delete(e.id);
  }
  // What it kept that is no more: there for it still, until it sees the place.
  let ghosts = false;
  for (const [id, rec] of things) {
    if (ctx.world.get(id)) continue;
    if (viewReaches(ctx, view, rec.x, rec.y, padOf(rec)) && entitySeen(at, rec)) things.delete(id);
    else {
      out.push(rec);
      ghosts = true;
    }
  }
  if (ghosts) out.sort((a, b) => a.id - b.id);
}

/** The ear hears the sound entity `e` makes all along (its kind's `hum`), by the hearing rule. */
function heard(ctx: SimRead, ear: Readonly<Ear>, e: Readonly<Entity>): boolean {
  const reach = interestOf(e.kind).hum?.(ctx, e) ?? 0;
  return reach > 0 && hearsAt(ctx, ear.x, ear.y, { x: e.x, y: e.y, reach }, ear.share) > 0;
}
