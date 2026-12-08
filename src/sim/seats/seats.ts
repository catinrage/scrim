import { control } from "../hooks/control";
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
import * as smath from "../../core/smath";
import { BUTTON, hasButton } from "../command";
import { ITEMS } from "../content";
import type { SimContext, SimRead } from "../context";
import { cancelChannel } from "../items/channel";
import { bestItem, held, heldDef, itemOf, NO_ITEM } from "../items/inventory";
import { cancelReload, stopReload } from "../items/reload";
import { equip } from "../items/switching";
import { releaseTrigger } from "../items/trigger";
import { ownHands, type Hands } from "../items/wielder";
import { setScope } from "../loadout";
import type { Soldier } from "../state";
import type { Entity } from "../world/entity";
import { roomAt } from "../world/blockers";
import { tilesClear } from "../los";
import { kindOf } from "../world/kind-registry";
import { inFrame, seatSpot } from "./mount";
import { readyHands } from "./hands-seat";
import type { CrewDef, CrewedEntity, SeatDef } from "./types";
import type { Known, KnownSoldier } from "../known";

/** The seats and mounts of `e`'s kind (null: nobody sits in it). */
export function crewOf(e: Entity): CrewDef | null {
  return kindOf(e).crew?.(e) ?? null;
}

/** The entity `s` sits in, and its crew (null: it sits in nothing, or what it sat in is gone). */
export function seatedIn(ctx: SimRead, s: Readonly<KnownSoldier>): { e: CrewedEntity; crew: CrewDef } | null {
  if (s.seat < 0) return null;
  const e = ctx.world.get(s.seat);
  const crew = e ? crewOf(e) : null;
  return e && crew ? { e: e as CrewedEntity, crew } : null;
}

/**
 * Whether `s`'s hands are its own: on its feet, or at a "hands" seat (a quad's pillion: sim/seats/hands-seat.ts) —
 * not a seat's whose command works a gun, a wheel or a drone.
 */
export function ownHandsFree(ctx: SimRead, s: Readonly<Pick<KnownSoldier, "seat" | "seatIndex">>): boolean {
  if (s.seat < 0) return true;
  const e = ctx.world.get(s.seat);
  return (e ? crewOf(e) : null)?.seats[s.seatIndex]?.control === "hands";
}

/** The first empty seat of `e` (-1: all taken). */
export const freeSeat = (e: Readonly<Known<CrewedEntity>>): number => e.seats.indexOf(-1);

/** `s` may take a seat now: alive, hands lowered, sitting in nothing (whatever it holds is put away as it sits). */
export const canSit = (s: Readonly<KnownSoldier>): boolean => s.alive && !s.handsUp && s.seat < 0;

const spot = { x: 0, y: 0 };

/**
 * Stand `s` where seat `index` of `e` puts it (the seat follows its gun), moving with it (at rest on an emplacement);
 * its feet at the seat's height, hidden when the seat is inside a hull. At a remote seat (the drone's pilot), where it
 * is.
 */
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
  s.vx = e.vx;
  s.vy = e.vy;
  s.lift = seat.at.z;
  s.hidden = seat.inside === true;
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
export function takeSeat(ctx: SimContext, s: Soldier, e: CrewedEntity, index: number, approved = false): boolean {
  const crew = crewOf(e);
  if (!crew || !canSit(s) || e.seats[index] !== -1) return false;
  if (!approved && ctx.hooks.seatChange.size && !control(ctx, "seatChange", { soldierId: s.id, entityId: e.id, from: -1, to: index })) return false;
  // (At a "hands" seat — a quad's pillion — what it holds stays up: sim/seats/hands-seat.ts.)
  if (crew.seats[index]?.control === "hands") readyHands(ctx, s);
  else putAwayHands(ctx, s);
  e.seats[index] = s.id;
  s.seat = e.id;
  s.seatIndex = index;
  placeInSeat(s, e, crew, index);
  const seat = crew.seats[index]!;
  const mounts = seat.mounts;
  const down = hasButton(s.buttons, BUTTON.Fire);
  for (const m of mounts) e.mounts[m]!.latched = down;
  const first = mounts[0];
  // Facing where its gun points, or along the hull (at a remote seat, as it was; at a "hands" seat, where it aims).
  if (first !== undefined) s.aim = e.mounts[first]!.yaw;
  else if (!seat.remote && seat.control !== "hands") s.aim = e.angle;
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
  if (own) others.sort((a, b) => smath.hypot(a.x - own.x, a.y - own.y) - smath.hypot(b.x - own.x, b.y - own.y));
  for (const x of others) if (exitClear(ctx, e, x, at)) return true;
  return false;
}

/** Room for a soldier at exit `p` of `e` (its frame), and a clear line along the floor from the hull's centre to it. */
function exitClear(ctx: SimContext, e: CrewedEntity, p: SeatDef["exit"] & object, at: { x: number; y: number }): boolean {
  inFrame(e.x, e.y, e.angle, p, at);
  return roomAt(ctx, at.x, at.y) && tilesClear(ctx.map, e.x, e.y, at.x, at.y);
}

/**
 * `s` gets out of its seat — `reason` "left" (E: its own item comes back up, drawn afresh; the best it carries if that
 * is gone), "moved" (to another seat of it: put away again), "died" (back in hand, for the death to let go of as ever),
 * "gone", "lost" (a remote seat's link cut — the drone shot down, out of range, its battery flat —: as "left"): the seat
 * empties and its mounts let go (a burst, a charge, a reload under way). Nothing if it sits in nothing. Out of a seat
 * with an exit (a vehicle's), it steps out there (`exitSpot`); leaving by choice with no room to step out, it stays in
 * (false). A body falls out by its door when there is room.
 */
export function leaveSeat(ctx: SimContext, s: Soldier, reason: "left" | "moved" | "died" | "gone" | "lost"): boolean {
  if (s.seat < 0) return false;
  const seated = seatedIn(ctx, s);
  if (reason === "left" && ctx.hooks.seatChange.size && !control(ctx, "seatChange", { soldierId: s.id, entityId: s.seat, from: s.seatIndex, to: -1 })) return false;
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
  // What it put away is back in its hand (quietly: a death lets go of it as ever, another seat puts it away again) …
  const own = itemOf(s, s.putAway);
  s.putAway = NO_ITEM;
  if (own) s.hand = own.uid;
  // (Its hands were its own all along — a "hands" seat's —: what they hold stays up as it was.)
  if ((reason !== "left" && reason !== "lost") || !s.alive || (!own && s.hand !== NO_ITEM)) return true;
  // … and out of the seat on its feet, it comes up, drawn afresh (Q still goes back to what it did).
  const up = own ?? bestItem(s, ctx.state.rules);
  if (up) equip(ctx, s, up, own);
  return true;
}

/** `s` moves to seat `index` of what it sits in (`Command.seat`), if that seat is empty. */
export function moveSeat(ctx: SimContext, s: Soldier, index: number): void {
  const seated = seatedIn(ctx, s);
  if (!seated || index === s.seatIndex || seated.e.seats[index] !== -1) return;
  const e = seated.e;
  if (ctx.hooks.seatChange.size && !control(ctx, "seatChange", { soldierId: s.id, entityId: e.id, from: s.seatIndex, to: index })) return;
  const stowed = s.putAway !== NO_ITEM;
  leaveSeat(ctx, s, "moved");
  if (!takeSeat(ctx, s, e, index, true) || !stowed || seated.crew.seats[index]?.control !== "hands") return;
  // From a seat that put its hands away to one where they are its own: what it held comes up, drawn afresh.
  const up = held(s);
  if (up) equip(ctx, s, up, up);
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
export function seatWeapon(ctx: SimRead, s: Readonly<KnownSoldier>): { e: CrewedEntity; index: number } | null {
  const seated = seatedIn(ctx, s);
  const first = seated?.crew.seats[s.seatIndex]?.mounts[0];
  return seated && first !== undefined ? { e: seated.e, index: first } : null;
}
