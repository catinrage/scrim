/**
 * What goes into a soldier's inventory from the world, and back (PLAN §4;
 * docs/design/foundation.md §3.5 "Rules"). G tosses the item in hand forward
 * (sim/drop-hand.ts: anything a soldier carries) and raises the next best; E picks up
 * the nearest item on the floor or a rack within reach (PICKUP_RADIUS, and
 * not behind a wall, however close) into its category, letting go of what a
 * full category held (a swap: it lies where the one taken lay), and raises
 * it; `give` (a sandbox action: the give-weapon picker, `Sim.give`) puts a
 * fresh item in the same way. Walking over a loose weapon whose category has
 * room picks it up without E, as in CS (`autoPickup`). A rack's gun comes
 * fresh and empties the rack for RACK_RESPAWN seconds. The items lying
 * about — loose ones tumbling, racks refilling — are sim/drops.ts; which
 * one E reaches is the world's rule for everything E acts on
 * (sim/world/interact.ts), `pickUp` what it does to an item.
 */
import * as smath from "../core/smath";
import { CATEGORIES, ITEMS } from "./content";
import { isPrediction, type SimContext } from "./context";
import { PICKUP, RACK_RESPAWN, spawnDrop, type PickupEntity, type RackEntity } from "./drops";
import { held, inCategory, mayDrop, newItem, pickOf, stow, unstow, type Carrying, type CountedItem, type ItemInstance } from "./items/inventory";
import { tilesClear } from "./los";
import { cancelReload } from "./items/reload";
import { restrainOnUse } from "./items/restrain";
import { equip } from "./items/switching";
import type { ItemId } from "./items/types";
import type { Soldier } from "./state";
import { mayCarry } from "./teams/actors";
import { LAYER } from "./world/entity";
import { interact } from "./world/interact";
import type { Known } from "./known";
import { noteWear } from "./armour/wear";
import { askPickup } from "./hooks/items";

/** Throw speeds (m/s): a swap just lets go (G tosses: sim/drop-hand.ts; a death flings: sim/death.ts DEATH_FLING). */
const SWAP = { speed: 1.2, up: 0.8 } as const;
/** A swap's weapon put down where the one taken lay. */
const STILL = { speed: 0, up: 0 } as const;
/** A loose weapon can be picked up once it is this low (m). */
export const PICKUP_MAX_Z = 0.5;
/** Walking over a weapon — its centre this near the soldier's (m) — picks it up when its category has room. */
export const AUTO_PICKUP_RADIUS = 0.5;
/** Seconds before a soldier takes the weapon it let go of back up (G would be undone at its feet, a swap by E undone). */
export const OWN_DROP_WAIT = 1.5;

/** Did soldier `id` let go of `d` less than OWN_DROP_WAIT s ago? (How long it has lain is its to know: whoever let go of it.) */
export const justDropped = (d: Pick<Known<PickupEntity>, "owner" | "age" | "rack">, id: number): boolean => d.rack < 0 && d.owner === id && d.age !== undefined && d.age < OWN_DROP_WAIT;

/**
 * E: an enemy in reach that a restraint carried can be put on comes first (cuffs on a stunned thief:
 * sim/items/restrain.ts); else act on the nearest thing in reach (sim/world/interact.ts) — pick up an item
 * (`pickUp`), work a door, a switch, a safe.
 */
export function tryPickup(ctx: SimContext, s: Soldier): void {
  // A prediction's E does nothing (sim/predict.ts): cuffs on someone, a gun off a rack, a door — the server's to say.
  if (isPrediction(ctx)) return;
  if (restrainOnUse(ctx, s)) return;
  interact(ctx, s);
}

/**
 * Pick item `d` up into its category — a full one lets go of what it held — and raise it (the pickup kind's E,
 * sim/drops.ts PICKUP): a gun or a blade. What is worn goes on (switched off: its key switches it), and a belt's kind
 * onto its belt, as CS takes a grenade up: neither comes into a hand that holds something.
 */
export function pickUp(ctx: SimContext, s: Soldier, d: PickupEntity): void {
  if (!hooksLet(ctx, s, d, false)) return;
  const from = held(s);
  const it = takeUp(ctx, s, d);
  const category = CATEGORIES.get(ITEMS.get(it.def).category);
  if (category.worn || (category.cycles && from !== null)) return;
  cancelReload(ctx, s);
  equip(ctx, s, it, from);
}

/**
 * How many more of `it`'s kind `s` has room for on its stack: a belt's kind already carried up to its definition's
 * `stack` (Infinity: anything else — a category with room, or one E swaps from).
 */
export function stackRoom(s: Carrying<CountedItem>, it: Pick<ItemInstance, "def">): number {
  const def = ITEMS.get(it.def);
  if (!CATEGORIES.get(def.category).cycles) return Infinity;
  const same = s.items.find((x) => x.def === it.def);
  return same ? Math.max(0, def.stack - same.count) : Infinity;
}

/** Take `d` off the floor or its rack (`pickup`) into its category: what that let go of lies where a loose `d` lay. */
function takeUp(ctx: SimContext, s: Soldier, d: PickupEntity): ItemInstance {
  // A stack that does not all fit on the one carried: what fits is taken, the rest lies where it lay.
  const room = stackRoom(s, d.item);
  if (room < d.item.count) {
    d.item.count -= room;
    ctx.emit("pickup", { soldierId: s.id, dropId: d.id, weapon: d.item.def });
    return receive(ctx, s, { ...d.item, uid: ctx.state.nextItemUid++, count: room });
  }
  ctx.world.remove(d, "picked-up");
  const racked = d.rack >= 0;
  if (racked) {
    const rack = ctx.world.get(d.rack) as RackEntity | undefined;
    if (rack) {
      rack.pickup = -1;
      rack.timer = RACK_RESPAWN;
    }
  }
  ctx.emit("pickup", { soldierId: s.id, dropId: d.id, weapon: d.item.def, ...(racked ? { fromRack: true } : {}) });
  return receive(ctx, s, d.item, racked ? undefined : d);
}

const nearIds: number[] = [];

/** May `s` take `d` up — its hooks' say (sim/hooks/items.ts), and what is in it as they leave it? */
function hooksLet(ctx: SimContext, s: Soldier, d: PickupEntity, auto: boolean): boolean {
  if (ctx.hooks.pickup.size === 0) return true;
  const base = { soldierId: s.id, entityId: d.id, item: d.item.def, mag: d.item.mag, reserve: d.item.reserve, auto };
  const p = askPickup(ctx, ctx.hooks.pickup, base);
  if (!p) return false;
  d.item.mag = Math.round(p.mag);
  d.item.reserve = Math.round(p.reserve);
  return true;
}

/**
 * Walking over a weapon picks it up, as in CS (every tick of a living soldier's hands, sim/items/hands.ts): the
 * nearest loose one within AUTO_PICKUP_RADIUS, down on the floor, nothing solid between, that its category has room
 * for — a gun's or a blade's (a belt's kinds and worn equipment keep E's rule), and not one the soldier let go of in
 * the last OWN_DROP_WAIT s. A rack's gun waits for E. It goes into its slot; the hands take it up only when they hold
 * nothing or a blade, and are not busy. With the category full, E swaps them (the HUD: "Replace …", `letGoFor`).
 */
export function autoPickup(ctx: SimContext, s: Soldier): void {
  if (isPrediction(ctx)) return;
  let best: PickupEntity | null = null;
  let bestD = AUTO_PICKUP_RADIUS;
  for (const id of ctx.world.near(s.x, s.y, AUTO_PICKUP_RADIUS, LAYER.Interact, nearIds)) {
    const e = ctx.world.get(id);
    if (e?.kind !== PICKUP.id) continue;
    const d = e as PickupEntity;
    if (d.rack >= 0 || d.z > PICKUP_MAX_Z || justDropped(d, s.id) || !roomFor(s, d.item.def) || !mayCarry(s, d.item.def)) continue;
    const dist = smath.hypot(d.x - s.x, d.y - s.y);
    if (dist > bestD || !tilesClear(ctx.map, s.x, s.y, d.x, d.y)) continue;
    best = d;
    bestD = dist;
  }
  if (!best || !hooksLet(ctx, s, best, true)) return;
  const from = held(s);
  const raise = s.busy === null && (!from || ITEMS.get(from.def).category === "melee");
  const it = takeUp(ctx, s, best);
  if (!raise) return;
  cancelReload(ctx, s);
  equip(ctx, s, it, from);
}

/** Has `s` room for `id` in its category — a gun's or a blade's, not a belt's nor worn — without letting go of anything? */
function roomFor(s: Soldier, id: ItemId): boolean {
  const category = CATEGORIES.get(ITEMS.get(id).category);
  return !category.cycles && !category.worn && inCategory(s, category.index).length < category.capacity;
}

/**
 * What taking `id` would make `s` let go of (null: nothing — its category has room, or it stacks onto a belt's kind
 * carried): what worn equipment in its slot, else the one last held in a full category. The swap's, and the HUD's
 * "Replace … with …".
 */
export function letGoFor<I extends CountedItem>(s: Carrying<I> & { readonly picks: readonly number[] }, id: ItemId): I | null {
  const def = ITEMS.get(id);
  const category = CATEGORIES.get(def.category);
  if (category.cycles && s.items.some((x) => x.def === id)) return null;
  const there = inCategory(s, category.index);
  // Worn equipment takes the place of what is worn in its slot (one gas mask on a face).
  const slot = def.worn?.slot;
  const sameSlot = slot === undefined ? undefined : there.find((x) => ITEMS.get(x.def).worn?.slot === slot);
  if (sameSlot) return sameSlot;
  return there.length >= category.capacity ? (pickOf(s, category.index, { infiniteAmmo: true }) ?? there[0]!) : null;
}

/**
 * Give soldier `s` a fresh `id` (a sandbox action: `Sim.give`), as a pickup
 * would put it in: a belt's kind already carried takes one more onto its
 * stack (up to the item's `stack`; nothing is raised); anything else goes
 * into its category — a full one lets go of what it held — and is raised.
 * Emits `give`. Returns what is now carried of it.
 */
export function give(ctx: SimContext, s: Soldier, id: ItemId): ItemInstance {
  ctx.emit("give", { soldierId: s.id, item: id });
  const stack = topUp(s, id);
  if (stack) return stack;
  // Worn equipment is carried, never raised: it goes on with Command.equip (sim/items/toggle.ts).
  if (CATEGORIES.get(ITEMS.get(id).category).worn) return receive(ctx, s, newItem(ctx.state, id));
  const from = held(s);
  cancelReload(ctx, s);
  const it = receive(ctx, s, newItem(ctx.state, id));
  equip(ctx, s, it, from);
  return it;
}

/**
 * Soldier `s` takes the fresh instance `it` — bought (sim/strike/buy.ts) — into its category as a pickup would put it
 * there: a full category lets go of what it held (a gun tossed aside at its feet). It is raised when `raise`, and
 * whenever what the hands held had to go for it. No event of its own: a `drop` and a `switch` as they happen. Returns
 * what is now carried of it.
 */
export function takeItem(ctx: SimContext, s: Soldier, it: ItemInstance, raise: boolean): ItemInstance {
  const from = held(s);
  const got = receive(ctx, s, it);
  // Equipment is carried, never raised (a defuse kit): it goes on with Command.equip, as `give` leaves it.
  if (CATEGORIES.get(ITEMS.get(it.def).category).worn) return got;
  if (!raise && held(s) !== null) return got;
  cancelReload(ctx, s);
  equip(ctx, s, got, from);
  return got;
}

/** One more of `id` onto a belt's stack of it, when it is a belt's kind already carried (null: it is not). */
function topUp(s: Soldier, id: ItemId, count = 1): ItemInstance | null {
  const def = ITEMS.get(id);
  if (!CATEGORIES.get(def.category).cycles) return null;
  const same = s.items.find((x) => x.def === id);
  if (!same) return null;
  same.count = Math.min(def.stack, same.count + count);
  return same;
}

/**
 * Put `it` in its category and say what is now carried of it: onto a belt's
 * stack of the same kind, or in its own right — a category already holding
 * as many kinds as it can lets go of the one last held in it first (`letGoFor`:
 * put down at `at`, where the one taken lay, or tossed aside, if it can be
 * dropped, a gun; gone if not).
 */
function receive(ctx: SimContext, s: Soldier, it: ItemInstance, at?: { x: number; y: number; z: number }): ItemInstance {
  const stack = topUp(s, it.def, it.count);
  if (stack) return stack;
  const out = letGoFor(s, it.def);
  if (out) {
    unstow(s, out.uid);
    noteWear(ctx, s, out, false);
    if (mayDrop(ITEMS.get(out.def))) spawnDrop(ctx, s, out, s.aim, at ? STILL : SWAP, at && { x: at.x, y: at.y, z: at.z });
  }
  stow(s, it);
  // (A piece of body armour is on from here: sim/armour/.)
  noteWear(ctx, s, it, true);
  return it;
}
