/**
 * Manning and leaving (docs/design/foundation.md §3.8; docs/tracks/emplacements.md): a soldier takes a seat of an
 * entity whose kind has a crew (`EntityKindDef.crew`: an emplacement's definition, later a vehicle's) — E near it
 * (its kind's InteractDef, sim/world/interact.ts) or `Command.seat` —, and leaves it with E again, by dying or by
 * leaving the game. Seated, its command drives the seat (sim/seats/control.ts).
 *
 * Taking a seat puts away what the soldier's own hands held (`Soldier.putAway`; its hand is empty while it sits): a
 * channel, a reload, the scope, a burst, a charge stop, and a pulled pin goes back in — nothing live is ever let go
 * of, nothing is thrown from a seat. Leaving lets go of the seat's mounts (a burst, a charge, a box change half done)
 * and brings the item back up (drawn afresh). Each is a `seat` event.
 */
import { BUTTON, hasButton } from "../command";
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import { cancelChannel } from "../items/channel";
import { bestItem, heldDef, itemOf, NO_ITEM } from "../items/inventory";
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

/** `s` may take a seat now: alive and sitting in nothing (whatever its hands hold is put away as it sits). */
export const canSit = (s: Readonly<Soldier>): boolean => s.alive && s.seat < 0;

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
 * `s`'s own hands put away what they hold, for a seat: a channel, a reload, the scope, a burst or a charge stop, a
 * pulled pin goes back in (as a switch puts it back), and the item leaves its hand (`putAway`: what comes back up).
 */
function putAwayHands(ctx: SimContext, s: Soldier): void {
  cancelChannel(ctx, s);
  cancelReload(ctx, s);
  setScope(ctx, s, 0);
  if (s.burstLeft > 0 || s.charge > 0) releaseTrigger(ctx, ownHands(s), heldDef(s));
  s.triggerArmed = false;
  s.grenadeHold = 0;
  s.actionTimer = 0;
  s.drawTimer = 0;
  stowHand(s);
}

/** Whatever is in `s`'s hand goes out of it, to come back up as it leaves its seat (an item raised while it sits too). */
export function stowHand(s: Soldier): void {
  if (s.hand === NO_ITEM) return;
  s.putAway = s.hand;
  s.hand = NO_ITEM;
}

/**
 * `s` takes seat `index` of `e` (false: it may not, or the seat is taken): its own hands put away what they held, it
 * stands at the seat, facing where the seat's gun points. A trigger it still holds down (a pin it was holding out)
 * fires nothing from the seat's mounts until it lets go (`MountState.latched`).
 */
export function takeSeat(ctx: SimContext, s: Soldier, e: CrewedEntity, index: number): boolean {
  const crew = crewOf(e);
  if (!crew || !canSit(s) || e.seats[index] !== -1) return false;
  putAwayHands(ctx, s);
  e.seats[index] = s.id;
  s.seat = e.id;
  s.seatIndex = index;
  placeInSeat(s, e, crew, index);
  const mounts = crew.seats[index]!.mounts;
  const down = hasButton(s.buttons, BUTTON.Fire);
  for (const m of mounts) e.mounts[m]!.latched = down;
  const first = mounts[0];
  if (first !== undefined) s.aim = e.mounts[first]!.yaw;
  ctx.emit("seat", { soldierId: s.id, entityId: e.id, seat: index, taken: true, reason: "took", x: s.x, y: s.y });
  return true;
}

/** Mount `index` of `e` as a pair of hands named after `soldierId` (for the events of a trigger let go, a reload stopped). */
const mountHands = (e: CrewedEntity, index: number, soldierId: number): Hands => ({ hands: e.mounts[index]!, id: soldierId, mountId: e.id });

/**
 * `s` gets out of its seat — `reason` "left" (E: its own item comes back up, drawn afresh; the best it carries if that
 * is gone), "moved" (to another seat of it: put away again), "died" (back in hand, for the death to let go of as ever),
 * "gone", "lost" (a remote seat's link cut — the drone shot down, out of range, its battery flat —: as "left"): the seat
 * empties and its mounts let go (a burst, a charge, a reload under way). Nothing if it sits in nothing.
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
  // What it put away is back in its hand (quietly: a death lets go of it as ever, another seat puts it away again) …
  const own = itemOf(s, s.putAway);
  s.putAway = NO_ITEM;
  if (own) s.hand = own.uid;
  if ((reason !== "left" && reason !== "lost") || !s.alive) return;
  // … and out of the seat on its feet, it comes up, drawn afresh (Q still goes back to what it did).
  const up = own ?? bestItem(s, ctx.state.rules);
  if (up) equip(ctx, s, up, own);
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
