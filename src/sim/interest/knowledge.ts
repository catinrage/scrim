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
 * fog of war fades it today). The dead are part of the place: one lying dead is in the state like a living one, and
 * a body whose soldier has stood up again elsewhere is told of when the place is seen (sim/interest/remains.ts).
 *
 * Not sim state: nothing here is hashed, saved or read by the sim. `learn…` write the knowledge handed in and nothing
 * else.
 */
import type { SimWhole } from "../context";
import type { TileChange } from "../damage/types";
import { entityUnchanged, GROUPS, projectEntity, sameValue } from "../field-groups";
import { mapLamps } from "../lamps/lamps";
import { nobodys, viewReaches, viewSeesBody, type PlayerView } from "../perception/player";
import { eyeHeight } from "../stance";
import { veilReach } from "../veil";
import { clonePlain } from "../snapshot";
import { friendly } from "../teams/teams";
import type { Entity } from "../world/entity";
import { kindOf } from "../world/kind-registry";
import { hums, type Ear } from "./ear";
import { entitySeen, interestOf, type Looking } from "./kinds";
import { briefsOf, newPass, thingCopy, type Brief, type Pass } from "./pass";
import type { Fall } from "./remains";
import { lampSeen, tileSeen } from "./tiles";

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
  /** The bodies left behind in the match, and which of them its client holds (sim/interest/remains.ts). */
  readonly remains: Fall[];
  // appended (M8b hardening: sim/interest/bodies.ts LATELY)
  /** When the player's own eyes last saw each soldier (its tick), and in which of its lives (its deaths then). */
  readonly eyed: Map<number, { tick: number; life: number }>;
}

const ONLOOKER = GROUPS.public | GROUPS.presence;
const SIDE = ONLOOKER | GROUPS.team;
const OWN = SIDE | GROUPS.owner;

/**
 * The knowledge of a player who knows the world as it is now and nothing of what comes: every lasting thing as an
 * onlooker sees it, every tile and lamp as it is (see the file's comment).
 */
export function createKnowledge(ctx: SimWhole): Knowledge {
  const things = new Map<number, Entity>();
  for (const e of ctx.state.entities) {
    const rule = interestOf(e.kind);
    if (!rule.keeps?.(e)) continue;
    const rec = projectEntity(e, ONLOOKER);
    if (rec) things.set(e.id, rec as Entity);
  }
  return { tiles: ctx.state.tiles.map((c) => ({ ...c })), lamps: ctx.state.lamps.slice(), things, news: [], soldiers: new Set(), entities: new Map(), remains: [], eyed: new Map() };
}

/**
 * The world was reset for a round (sim/round-reset.ts `roundReset`): it is as the match began, and everyone knows that
 * — the tiles, the lamps and the lasting things are what they are now, wherever the player stands, and no body of the
 * round before lies anywhere. What the player's replica holds (its soldiers, its entities) is its own still. Returns
 * the tiles it knows otherwise now (their indices): what its client is to be told of (`news`, once the tick's own are
 * learnt: sim/interest/frame.ts).
 */
export function knowWorldAnew(ctx: SimWhole, k: Knowledge): number[] {
  const fresh = createKnowledge(ctx);
  const was = new Map(k.tiles.map((c) => [c.i, c] as const));
  const changed: number[] = [];
  for (const c of fresh.tiles) {
    const had = was.get(c.i);
    if (!had || !sameTile(had, c)) changed.push(c.i);
    was.delete(c.i);
  }
  changed.push(...was.keys());
  k.tiles = fresh.tiles;
  k.lamps = fresh.lamps;
  k.things.clear();
  for (const [id, e] of fresh.things) k.things.set(id, e);
  k.remains.length = 0;
  return changed.sort((a, b) => a - b);
}

/** A copy of `k` that shares nothing with it: a joining player's own. */
export function copyKnowledge(k: Readonly<Knowledge>): Knowledge {
  const things = new Map<number, Entity>();
  for (const [id, e] of k.things) things.set(id, clonePlain(e));
  return { tiles: k.tiles.map((c) => ({ ...c })), lamps: k.lamps.slice(), things, news: [], soldiers: new Set(k.soldiers), entities: new Map(k.entities), remains: k.remains.map((b) => ({ ...b })), eyed: new Map() };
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
export function learnTiles(ctx: SimWhole, view: Readonly<PlayerView>, k: Knowledge): void {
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
export function learnLamps(ctx: SimWhole, view: Readonly<PlayerView>, k: Knowledge): void {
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

/** The groups a view gets of entity `e`: an onlooker's; its side's for a friend's; its owner's for its own, or what it sits in; all but the server's for a spectator. */
function groupsOf(at: Looking, e: Readonly<Entity>, friend: boolean): number {
  const v = at.view;
  if (nobodys(v)) return OWN;
  // (Its own, or what it sits in — a soldier's; one who watches with a side is none, and nobody's thing is not its own.)
  if (v.id >= 0 && (e.owner === v.id || (e as { seats?: readonly number[] }).seats?.includes(v.id))) return OWN;
  return friend ? SIDE : ONLOOKER;
}

/**
 * Thing `b` as the view may know it now: the pass's copy for its groups (shared by every player that is sent the
 * same) — or, of a kind that shapes its copy for another side (a mine's `seen`), one of the view's own.
 */
function copyOf(at: Looking, pass: Pass, b: Brief, friend: boolean): Entity | null {
  const groups = groupsOf(at, b.e, friend);
  const refs = b.rule.bodyRefs;
  const hidden = refs?.filter(key => {
    const id = (b.e as unknown as Record<string, unknown>)[key];
    if (typeof id !== "number" || id === at.view.id || id === at.view.follows) return false;
    const body = at.ctx.state.soldiers.find(s => s.id === id);
    return !body || !viewSeesBody(at.ctx, at.view, body.x, body.y, eyeHeight(body), body.lit, veilReach(body));
  });
  if ((friend || !b.rule.shape) && !hidden?.length) return thingCopy(pass, b, groups);
  const rec = projectEntity(b.e, groups) as Record<string, unknown> | null;
  if (rec) {
    if (!friend) b.rule.shape?.(at.view, b.e, rec);
    for (const key of hidden ?? []) delete rec[key];
  }
  return rec as Entity | null;
}

/**
 * The copy `had` of kept thing `b` (another side's) is still what the player would be sent of it: the copy to hold
 * from now — the pass's own, where `had` was a copy of the player's own (a joiner's: the next tick it is the same
 * object, and nothing is compared) —, else null.
 */
function same(at: Looking, pass: Pass, b: Brief, had: Entity): Entity | null {
  // (A kind that shapes its copy for another side is made afresh and compared whole.)
  if (b.rule.shape || b.rule.bodyRefs) return sameValue(copyOf(at, pass, b, false), had) ? had : null;
  const groups = groupsOf(at, b.e, false);
  const rec = thingCopy(pass, b, groups);
  if (rec === had) return had;
  return rec && entityUnchanged(b.e, had, groups) ? rec : null;
}

/** How far round a thing's middle the cheap half of "is it seen" looks (m): as far as its kind says it reaches and a little, or as far as it throws light. */
const padOf = (ctx: SimWhole, e: Readonly<Entity>): number => Math.max(kindOf(e).extent(e) + 1, interestOf(e.kind).light?.(ctx, e) ?? 0);

/** The side an entity is of (reused: `learnThings` asks it of every thing every tick). */
const side = { id: -1, team: -1 };

/**
 * The world's things as the player's replica holds them this tick, into `out` (cleared first), in id order: its own
 * and its friends'; what it sees or hears now, as it is; what it kept, as it last saw it — still, though it is gone,
 * until it sees the place. `ear`: where it hears from (null: nowhere). `pass`: what is made once for every player
 * of this pass (sim/interest/pass.ts) — the copies are its own, shared: a thing that has not changed is the copy the
 * player holds already.
 */
export function learnThings(at: Looking, ear: Readonly<Ear> | null, k: Knowledge, out: Entity[], pass: Pass = newPass()): void {
  const { ctx, view } = at;
  const st = ctx.state;
  const things = k.things;
  const sided = !nobodys(view);
  out.length = 0;
  for (const b of briefsOf(pass, ctx)) {
    const e = b.e;
    const rule = b.rule;
    if (rule.may && !rule.may(at, e)) {
      things.delete(e.id);
      continue;
    }
    let friend = false;
    if (e.team >= 0 && sided) {
      side.id = e.owner;
      side.team = e.team;
      friend = friendly(st, view, side);
    }
    // (What it remembers of a thing that is kept no more — a parked car driven off — stays until it sees the place.)
    const had = things.get(e.id);
    let rec: Entity | null = null;
    if (view.all || friend || e.owner === view.id) {
      // Its own, its side's, or everything: as it is.
      rec = copyOf(at, pass, b, friend);
    } else {
      if (viewReaches(ctx, view, e.x, e.y, b.pad)) {
        // Kept and unchanged: there is nothing to learn, whether it is in sight or not.
        if (b.keeps && had && (rec = same(at, pass, b, had))) {
          out.push(rec);
          if (rec !== had) things.set(e.id, rec);
          continue;
        }
        if (entitySeen(at, e)) rec = copyOf(at, pass, b, false);
      }
      if (!rec && rule.everywhere?.(at, e)) rec = copyOf(at, pass, b, false);
      if (!rec && ear && b.hum > 0 && hums(ear, e.x, e.y, b.hum)) rec = copyOf(at, pass, b, false);
      if (!rec) {
        // Out of sight and hearing: as it was last seen, if it was.
        if (had) out.push(had);
        continue;
      }
    }
    if (!rec) continue;
    out.push(rec);
    if (b.keeps) things.set(e.id, rec);
    else things.delete(e.id);
  }
  // What it kept that is no more: there for it still, until it sees the place.
  if (things.size === 0) return;
  let ghosts = false;
  for (const [id, rec] of things) {
    if (ctx.world.get(id)) continue;
    if (interestOf(rec.kind).keepGone === false || (viewReaches(ctx, view, rec.x, rec.y, padOf(ctx, rec)) && entitySeen(at, rec))) things.delete(id);
    else {
      out.push(rec);
      ghosts = true;
    }
  }
  if (ghosts) out.sort((a, b) => a.id - b.id);
}
