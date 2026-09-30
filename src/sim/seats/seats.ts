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
import { kindOf } from "../world/kinds";
import { seatSpot } from "./mount";
import type { CrewDef, CrewedEntity } from "./types";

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

/** Stand `s` where seat `index` of `e` puts it (the seat follows its gun), at rest; at a remote seat, where it is. */
export function placeInSeat(s: Soldier, e: CrewedEntity, crew: CrewDef, index: number): void {
  const seat = crew.seats[index]!;
  if (seat.remote) {
    s.vx = 0;
    s.vy = 0;
    return;
  }
  seatSpot(e, crew.mounts, seat, spot);
  s.x = spot.x;
  s.y = spot.y;
  s.vx = 0;
  s.vy = 0;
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
  if (first !== undefined) s.aim = e.mounts[first]!.yaw;
  ctx.emit("seat", { soldierId: s.id, entityId: e.id, seat: index, taken: true, reason: "took", x: s.x, y: s.y });
  return true;
}

/** Mount `index` of `e` as a pair of hands named after `soldierId` (for the events of a trigger let go, a reload stopped). */
const mountHands = (e: CrewedEntity, index: number, soldierId: number): Hands => ({ hands: e.mounts[index]!, id: soldierId, mountId: e.id });

/**
 * `s` gets out of its seat — `reason` "left" (E: its own item comes back up), "moved" (to another seat of it), "died",
 * "gone", "lost" (a remote seat's link cut: the drone shot down, out of range, its battery flat — its own item comes back
 * up): the seat empties and its mounts let go (a burst, a charge, a reload under way). Nothing if it sits in nothing.
 */
export function leaveSeat(ctx: SimContext, s: Soldier, reason: "left" | "moved" | "died" | "gone" | "lost"): void {
  if (s.seat < 0) return;
  const seated = seatedIn(ctx, s);
  const entityId = s.seat;
  const index = s.seatIndex;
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
  ctx.emit("seat", { soldierId: s.id, entityId, seat: index, taken: false, reason, x: s.x, y: s.y });
  // Out of the seat on its feet: its own item comes back up (drawn afresh).
  const own = held(s);
  if ((reason === "left" || reason === "lost") && own && s.alive) equip(ctx, s, own, null);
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
