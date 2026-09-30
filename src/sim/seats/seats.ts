/**
 * Manning and leaving (docs/design/foundation.md §3.8; docs/tracks/emplacements.md): a soldier takes a seat of an
 * entity whose kind has a crew (`EntityKindDef.crew`: an emplacement's definition, later a vehicle's) — E near it
 * (its kind's InteractDef, sim/world/interact.ts) or `Command.seat` —, and leaves it with E again, by dying or by
 * leaving the game. Seated, its command drives the seat (sim/seats/control.ts); its own item waits in hand, and comes
 * back up (drawn) when it leaves.
 *
 * Taking a seat stops what the soldier's own hands were doing (a reload, the scope, a burst, a charge); leaving lets
 * go of the seat's mounts (a burst, a charge, a box change half done). Each is a `seat` event.
 */
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import { held, heldDef } from "../items/inventory";
import { cancelReload, stopReload } from "../items/reload";
import { equip } from "../items/switching";
import { releaseTrigger } from "../items/trigger";
import { ownHands, type Hands } from "../items/wielder";
import { setScope } from "../loadout";
import type { Soldier } from "../state";
import type { Entity } from "../world/entity";
import { roomAt } from "../world/blockers";
import { tilesClear } from "../los";
import { kindOf } from "../world/kinds";
import { inFrame, seatSpot } from "./mount";
import type { CrewDef, CrewedEntity, SeatDef } from "./types";

/** The seats and mounts of `e`'s kind (null: nobody sits in it). */
export function crewOf(e: Entity): CrewDef | null {
  return kindOf(e).crew?.(e) ?? null;
}

/** The entity `s` sits in, and its crew (null: it sits in nothing, or what it sat in is gone). */
export function seatedIn(ctx: SimContext, s: Readonly<Soldier>): { e: CrewedEntity; crew: CrewDef } | null {
  if (s.seat < 0) return null;
  const e = ctx.world.get(s.seat);
  const crew = e ? crewOf(e) : null;
  return e && crew ? { e: e as CrewedEntity, crew } : null;
}

/** The first empty seat of `e` (-1: all taken). */
export const freeSeat = (e: Readonly<CrewedEntity>): number => e.seats.indexOf(-1);

/** `s` may take a seat now: alive, sitting in nothing, its hands free (no channel under way, no grenade's pin out). */
export const canSit = (s: Readonly<Soldier>): boolean => s.alive && s.seat < 0 && s.busy === null && s.grenadeHold === 0;

const spot = { x: 0, y: 0 };

/**
 * Stand `s` where seat `index` of `e` puts it (the seat follows its gun), moving with it (at rest on an emplacement);
 * its feet at the seat's height, hidden when the seat is inside a hull.
 */
export function placeInSeat(s: Soldier, e: CrewedEntity, crew: CrewDef, index: number): void {
  const seat = crew.seats[index]!;
  seatSpot(e, crew.mounts, seat, spot);
  s.x = spot.x;
  s.y = spot.y;
  s.vx = e.vx;
  s.vy = e.vy;
  s.lift = seat.at.z;
  s.hidden = seat.inside === true;
}

/**
 * `s` takes seat `index` of `e` (false: it may not, or the seat is taken): its own hands let go of what they were doing,
 * it stands at the seat, facing where the seat's gun points.
 */
export function takeSeat(ctx: SimContext, s: Soldier, e: CrewedEntity, index: number): boolean {
  const crew = crewOf(e);
  if (!crew || !canSit(s) || e.seats[index] !== -1) return false;
  cancelReload(ctx, s);
  setScope(ctx, s, 0);
  if (s.burstLeft > 0 || s.charge > 0) releaseTrigger(ctx, ownHands(s), heldDef(s));
  s.triggerArmed = false;
  e.seats[index] = s.id;
  s.seat = e.id;
  s.seatIndex = index;
  placeInSeat(s, e, crew, index);
  const first = crew.seats[index]!.mounts[0];
  // Facing where its gun points, or along the hull.
  s.aim = first !== undefined ? e.mounts[first]!.yaw : e.angle;
  ctx.world.touch(s);
  ctx.emit("seat", { soldierId: s.id, entityId: e.id, seat: index, taken: true, reason: "took", x: s.x, y: s.y });
  return true;
}

/** Mount `index` of `e` as a pair of hands named after `soldierId` (for the events of a trigger let go, a reload stopped). */
const mountHands = (e: CrewedEntity, index: number, soldierId: number): Hands => ({ hands: e.mounts[index]!, id: soldierId, mountId: e.id });

const out = { x: 0, y: 0 };

/**
 * Where `s` steps out of seat `index` of `e` (a vehicle's door, `SeatDef.exit`), into `out`: its own seat's exit if
 * there is room for it there and a clear line along the floor to it, else another seat's (the nearest first), else
 * a side's middle, the front or the back. False when there is no room anywhere (boxed in: it stays in).
 */
export function exitSpot(ctx: SimContext, e: CrewedEntity, crew: CrewDef, index: number, at: { x: number; y: number }): boolean {
  const own = crew.seats[index]?.exit;
  if (own && exitClear(ctx, e, own, at)) return true;
  // The other doors, nearest to this one first.
  const others = crew.seats.filter((q, i) => i !== index && q.exit).map((q) => q.exit!);
  if (own) others.sort((a, b) => Math.hypot(a.x - own.x, a.y - own.y) - Math.hypot(b.x - own.x, b.y - own.y));
  for (const x of others) if (exitClear(ctx, e, x, at)) return true;
  return false;
}

/** Room for a soldier at exit `p` of `e` (its frame), and a clear line along the floor from the hull's centre to it. */
function exitClear(ctx: SimContext, e: CrewedEntity, p: SeatDef["exit"] & object, at: { x: number; y: number }): boolean {
  inFrame(e.x, e.y, e.angle, p, at);
  return roomAt(ctx, at.x, at.y) && tilesClear(ctx.map, e.x, e.y, at.x, at.y);
}

/**
 * `s` gets out of its seat — `reason` "left" (E: its own item comes back up), "moved" (to another seat of it), "died",
 * "gone": the seat empties and its mounts let go (a burst, a charge, a reload under way). Nothing if it sits in nothing.
 * Out of a seat with an exit (a vehicle's), it steps out there (sim/seats/seats.ts `exitSpot`); leaving by choice with
 * no room to step out, it stays in (false). A body falls out by its door when there is room.
 */
export function leaveSeat(ctx: SimContext, s: Soldier, reason: "left" | "moved" | "died" | "gone"): boolean {
  if (s.seat < 0) return false;
  const seated = seatedIn(ctx, s);
  const entityId = s.seat;
  const index = s.seatIndex;
  if (seated && reason !== "moved" && seated.crew.seats[index]?.exit) {
    const room = exitSpot(ctx, seated.e, seated.crew, index, out);
    if (!room && reason === "left") return false;
    if (room) {
      s.x = out.x;
      s.y = out.y;
    }
  }
  if (seated) {
    const { e, crew } = seated;
    for (const m of crew.seats[index]?.mounts ?? []) {
      const def = ITEMS.get(e.mounts[m]!.item.def);
      const hands = mountHands(e, m, s.id);
      releaseTrigger(ctx, hands, def);
      stopReload(ctx, hands, def);
      e.mounts[m]!.triggerArmed = false;
    }
    if (e.seats[index] === s.id) e.seats[index] = -1;
  }
  s.seat = -1;
  s.seatIndex = -1;
  s.lift = 0;
  s.hidden = false;
  if (reason !== "moved") ctx.world.touch(s);
  ctx.emit("seat", { soldierId: s.id, entityId, seat: index, taken: false, reason, x: s.x, y: s.y });
  // Out of the seat on its feet: its own item comes back up (drawn afresh).
  const own = held(s);
  if (reason === "left" && own && s.alive) equip(ctx, s, own, null);
  return true;
}

/** `s` moves to seat `index` of what it sits in (`Command.seat`), if that seat is empty. */
export function moveSeat(ctx: SimContext, s: Soldier, index: number): void {
  const seated = seatedIn(ctx, s);
  if (!seated || index === s.seatIndex || seated.e.seats[index] !== -1) return;
  const e = seated.e;
  leaveSeat(ctx, s, "moved");
  takeSeat(ctx, s, e, index);
}

/**
 * Seat `index` of `e` is held by nobody who could hold it (its soldier died, left the game, or sits elsewhere): it
 * empties. What the entity's own step asks each tick, so a seat never stays taken by a ghost.
 */
export function seatHeld(ctx: SimContext, e: CrewedEntity, index: number): boolean {
  const id = e.seats[index]!;
  if (id < 0) return false;
  const s = ctx.world.soldier(id);
  if (s && s.alive && s.seat === e.id && s.seatIndex === index) return true;
  e.seats[index] = -1;
  return false;
}

/** Whether an item is mounted only (a nest's gun, a mortar's tube): nobody carries it, the give picker leaves it out. */
export const isMounted = (item: string): boolean => ITEMS.find(item)?.tags.includes("mounted") ?? false;

/** What a seated soldier's HUD shows in hand: the first mount of its seat (null: it sits in nothing, or the seat has none). */
export function seatWeapon(ctx: SimContext, s: Readonly<Soldier>): { e: CrewedEntity; index: number } | null {
  const seated = seatedIn(ctx, s);
  const first = seated?.crew.seats[s.seatIndex]?.mounts[0];
  return seated && first !== undefined ? { e: seated.e, index: first } : null;
}
